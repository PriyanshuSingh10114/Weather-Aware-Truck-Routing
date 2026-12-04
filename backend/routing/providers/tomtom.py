"""TomTom Search API v2 (Fuzzy Search) and Routing API v1 (Truck Mode) provider implementations."""

from __future__ import annotations

import logging
from datetime import UTC, datetime
from typing import Any
from urllib.parse import quote
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

import httpx
from django.conf import settings
from django.core.cache import cache

from routing.exceptions import (
    NoRoutesFoundError,
    ProviderAuthError,
    ProviderConfigError,
    ProviderRateLimitError,
    ProviderTimeoutError,
    RouteShieldError,
    RoutingProviderError,
)
from routing.providers.base import (
    GeocodingCandidate,
    GeocodingProvider,
    NormalizedRoute,
    RouteSection,
    RouteSpan,
    RoutingProvider,
)

logger = logging.getLogger(__name__)

TOMTOM_SEARCH_URL = "https://api.tomtom.com/search/2/search/{query}.json"
TOMTOM_ROUTING_URL = "https://api.tomtom.com/routing/1/calculateRoute/{locations}/json"


def _get_tomtom_api_key() -> str:
    api_key = getattr(settings, "TOMTOM_API_KEY", "").strip()
    if not api_key:
        raise ProviderConfigError(
            "TOMTOM_API_KEY is not configured on the backend server."
        )
    return api_key


def _map_tomtom_http_error(response: httpx.Response, *, service: str) -> None:
    status_code = response.status_code
    if status_code in (401, 403):
        raise ProviderAuthError(
            f"TomTom {service} authentication failed. Verify TOMTOM_API_KEY permissions."
        )
    if status_code == 429:
        raise ProviderRateLimitError(
            f"TomTom {service} rate limit reached. Please retry in a moment."
        )
    if status_code == 400:
        detail = ""
        try:
            payload = response.json()
            err = payload.get("detailedError") or payload.get("errorText") or payload
            detail = str(err)
        except ValueError:
            detail = ""
        if service == "Routing" and (
            "route" in detail.lower()
            or "no route" in detail.lower()
            or "waypoint" in detail.lower()
        ):
            raise NoRoutesFoundError(
                "No truck-compatible route could be calculated for the selected points."
            )
        raise RoutingProviderError(
            f"TomTom {service} rejected the request parameters.",
            http_status=400,
            retryable=False,
        )
    if status_code >= 500:
        raise RoutingProviderError(
            f"TomTom {service} service returned an upstream error ({status_code})."
        )
    raise RoutingProviderError(
        f"TomTom {service} returned an unexpected response ({status_code}).",
        retryable=False,
    )


def _format_utc_offset(iana_id: str | None) -> str | None:
    if not iana_id:
        return None
    try:
        tz = ZoneInfo(iana_id)
        offset = datetime.now(tz).utcoffset()
        if offset is None:
            return None
        total_minutes = int(offset.total_seconds() // 60)
        sign = "+" if total_minutes >= 0 else "-"
        abs_m = abs(total_minutes)
        return f"{sign}{abs_m // 60:02d}:{abs_m % 60:02d}"
    except (ZoneInfoNotFoundError, ValueError):
        return None


def _resolve_timezones_from_open_meteo(
    coords: list[tuple[float, float]],
) -> dict[tuple[float, float], str]:
    """Lightweight cached timezone lookup via Open-Meteo when TomTom omits timeZone."""
    if not coords:
        return {}
    base_url = getattr(settings, "WEATHER_API_BASE_URL", "https://api.open-meteo.com")
    timeout = min(4.0, float(getattr(settings, "REQUEST_TIMEOUT_SECONDS", 12.0)))

    resolved: dict[tuple[float, float], str] = {}
    missing: list[tuple[float, float]] = []
    for lat, lng in coords:
        key = f"tz:openmeteo:v1:{lat:.2f}:{lng:.2f}"
        cached = cache.get(key)
        if isinstance(cached, str) and cached:
            resolved[(lat, lng)] = cached
        else:
            missing.append((lat, lng))

    if not missing:
        return resolved

    try:
        with httpx.Client(timeout=timeout) as client:
            resp = client.get(
                f"{base_url}/v1/forecast",
                params={
                    "latitude": ",".join(f"{lat:.3f}" for lat, _ in missing),
                    "longitude": ",".join(f"{lng:.3f}" for _, lng in missing),
                    "timezone": "auto",
                    "forecast_days": 1,
                    "hourly": "temperature_2m",
                },
            )
        if resp.status_code != 200:
            return resolved
        payload = resp.json()
        items = payload if isinstance(payload, list) else [payload]
        for (lat, lng), item in zip(missing, items, strict=False):
            if isinstance(item, dict):
                tz_name = item.get("timezone")
                if isinstance(tz_name, str) and tz_name and tz_name != "GMT":
                    resolved[(lat, lng)] = tz_name
                    cache.set(f"tz:openmeteo:v1:{lat:.2f}:{lng:.2f}", tz_name, timeout=86400)
    except Exception:
        logger.debug("Optional timezone enrichment skipped due to upstream error.")

    return resolved


def _parse_tomtom_search_items(results: list[dict[str, Any]]) -> list[GeocodingCandidate]:
    candidates: list[GeocodingCandidate] = []
    seen_ids: set[str] = set()
    for item in results:
        position = item.get("position")
        if not isinstance(position, dict):
            continue
        lat = position.get("lat")
        lng = position.get("lon")
        if lat is None or lng is None:
            continue

        item_id = str(item.get("id") or f"{float(lat):.5f},{float(lng):.5f}")
        if item_id in seen_ids:
            continue
        seen_ids.add(item_id)

        address = item.get("address") if isinstance(item.get("address"), dict) else {}
        poi = item.get("poi") if isinstance(item.get("poi"), dict) else {}
        freeform = str(address.get("freeformAddress") or "").strip()
        poi_name = str(poi.get("name") or "").strip()

        if poi_name and freeform and poi_name.lower() not in freeform.lower():
            label = f"{poi_name}, {freeform}"
        else:
            label = freeform or poi_name

        if not label:
            continue

        country_code = address.get("countryCodeISO3") or address.get("countryCode")
        if country_code and str(country_code) not in label:
            label = f"{label}, {country_code}"

        tz_obj = item.get("timeZone") if isinstance(item.get("timeZone"), dict) else {}
        iana_id = tz_obj.get("ianaId")
        candidates.append(
            GeocodingCandidate(
                id=item_id,
                label=label,
                latitude=float(lat),
                longitude=float(lng),
                timezone=iana_id,
                utc_offset=_format_utc_offset(iana_id),
                country_code=str(country_code) if country_code else None,
                state_code=address.get("countrySubdivision"),
                city=address.get("municipality"),
            )
        )
    return candidates


class TomTomGeocodingProvider(GeocodingProvider):
    """TomTom Search API v2 Fuzzy Search client."""

    provider_name = "TomTom Search v2"

    def __init__(self, client: httpx.Client | None = None) -> None:
        self._timeout = float(getattr(settings, "REQUEST_TIMEOUT_SECONDS", 12.0))
        self._client = client

    def suggest(self, query: str, *, limit: int = 6) -> list[GeocodingCandidate]:
        api_key = _get_tomtom_api_key()
        cleaned = query.strip()
        if len(cleaned) < 2:
            return []

        encoded_query = quote(cleaned, safe="")
        url = TOMTOM_SEARCH_URL.format(query=encoded_query)
        params = {
            "key": api_key,
            "countrySet": "US,CA,MX",
            "limit": min(max(limit, 1), 10),
            "typeahead": "true",
            "language": "en-US",
            "timeZone": "iana",
        }

        close_after = False
        client = self._client
        if client is None:
            client = httpx.Client(timeout=self._timeout)
            close_after = True

        try:
            response = client.get(url, params=params)
        except httpx.TimeoutException as exc:
            raise ProviderTimeoutError(
                "Geocoding request timed out. Please try again."
            ) from exc
        except httpx.RequestError as exc:
            logger.warning("TomTom geocoding network error: %s", type(exc).__name__)
            raise RoutingProviderError("Unable to reach geocoding provider.") from exc
        finally:
            if close_after:
                client.close()

        if response.status_code >= 400:
            _map_tomtom_http_error(response, service="Geocoding")

        try:
            payload = response.json()
        except ValueError as exc:
            raise RoutingProviderError("Invalid JSON from geocoding provider.") from exc

        if not isinstance(payload, dict):
            raise RoutingProviderError("Unexpected payload structure from geocoding provider.")

        candidates = _parse_tomtom_search_items(payload.get("results") or [])[:limit]

        # Enrich missing IANA timezones only when running live (not with injected mock client)
        if self._client is None:
            missing_coords = [
                (c.latitude, c.longitude) for c in candidates if not c.timezone
            ]
            if missing_coords:
                tz_map = _resolve_timezones_from_open_meteo(missing_coords)
                enriched: list[GeocodingCandidate] = []
                for c in candidates:
                    tz_name = c.timezone or tz_map.get((c.latitude, c.longitude))
                    enriched.append(
                        GeocodingCandidate(
                            id=c.id,
                            label=c.label,
                            latitude=c.latitude,
                            longitude=c.longitude,
                            timezone=tz_name,
                            utc_offset=c.utc_offset or _format_utc_offset(tz_name),
                            country_code=c.country_code,
                            state_code=c.state_code,
                            city=c.city,
                        )
                    )
                candidates = enriched

        return candidates


def _build_spans_from_instructions(
    instructions: list[dict[str, Any]],
    *,
    num_coords: int,
    total_length_meters: float,
    total_duration_seconds: float,
) -> tuple[RouteSpan, ...]:
    """Convert cumulative TomTom guidance instructions into incremental RouteSpans."""
    if not instructions or num_coords < 2:
        return ()

    valid_pts: list[tuple[int, float, float]] = []
    for inst in instructions:
        if not isinstance(inst, dict):
            continue
        p_idx = inst.get("pointIndex")
        t_sec = inst.get("travelTimeInSeconds")
        r_off = inst.get("routeOffsetInMeters")
        if p_idx is None or t_sec is None:
            continue
        idx_int = max(0, min(num_coords - 1, int(p_idx)))
        t_float = max(0.0, float(t_sec))
        d_float = max(0.0, float(r_off)) if r_off is not None else 0.0
        valid_pts.append((idx_int, d_float, t_float))

    if len(valid_pts) < 2:
        return ()

    valid_pts.sort(key=lambda item: (item[0], item[2]))
    spans: list[RouteSpan] = []

    # Anchor start at vertex 0 if first instruction occurs later
    if valid_pts[0][0] > 0:
        spans.append(
            RouteSpan(
                offset=0,
                length_meters=valid_pts[0][1],
                duration_seconds=valid_pts[0][2],
            )
        )

    for i in range(len(valid_pts) - 1):
        idx_a, dist_a, time_a = valid_pts[i]
        idx_b, dist_b, time_b = valid_pts[i + 1]
        if idx_b <= idx_a:
            continue
        spans.append(
            RouteSpan(
                offset=idx_a,
                length_meters=max(0.0, dist_b - dist_a),
                duration_seconds=max(0.0, time_b - time_a),
            )
        )

    # Close tail from final instruction to end of route
    last_idx, last_dist, last_time = valid_pts[-1]
    if last_idx < num_coords - 1:
        spans.append(
            RouteSpan(
                offset=last_idx,
                length_meters=max(0.0, total_length_meters - last_dist),
                duration_seconds=max(0.0, total_duration_seconds - last_time),
            )
        )

    return tuple(spans)


def _normalize_tomtom_route(
    route_data: dict[str, Any],
    *,
    strategy: str,
    route_index: int,
) -> NormalizedRoute | None:
    raw_legs = route_data.get("legs") or []
    summary = route_data.get("summary") or {}
    guidance = route_data.get("guidance") if isinstance(route_data.get("guidance"), dict) else {}
    instructions = guidance.get("instructions") or []

    sections: list[RouteSection] = []
    total_length = float(summary.get("lengthInMeters") or 0.0)
    total_duration = float(summary.get("travelTimeInSeconds") or 0.0)

    # Extract coordinates from each leg (or root points fallback)
    if raw_legs:
        leg_start_global_idx = 0
        for leg_idx, leg in enumerate(raw_legs):
            raw_pts = leg.get("points") or []
            coords = tuple(
                (float(pt["latitude"]), float(pt["longitude"]))
                for pt in raw_pts
                if isinstance(pt, dict)
                and pt.get("latitude") is not None
                and pt.get("longitude") is not None
            )
            if len(coords) < 2:
                continue

            leg_summary = leg.get("summary") or {}
            leg_len = float(leg_summary.get("lengthInMeters") or total_length or 0.0)
            leg_dur = float(leg_summary.get("travelTimeInSeconds") or total_duration or 0.0)

            spans: tuple[RouteSpan, ...] = ()
            if len(raw_legs) == 1 and instructions:
                spans = _build_spans_from_instructions(
                    instructions,
                    num_coords=len(coords),
                    total_length_meters=leg_len,
                    total_duration_seconds=leg_dur,
                )
            elif instructions:
                # Filter instructions belonging to this leg's point index window
                leg_end_global_idx = leg_start_global_idx + len(coords) - 1
                local_insts = []
                for inst in instructions:
                    p_idx = inst.get("pointIndex")
                    if p_idx is not None and leg_start_global_idx <= int(p_idx) <= leg_end_global_idx:
                        cloned = dict(inst)
                        cloned["pointIndex"] = int(p_idx) - leg_start_global_idx
                        local_insts.append(cloned)
                spans = _build_spans_from_instructions(
                    local_insts,
                    num_coords=len(coords),
                    total_length_meters=leg_len,
                    total_duration_seconds=leg_dur,
                )
            leg_start_global_idx += len(coords)

            sections.append(
                RouteSection(
                    index=leg_idx,
                    coordinates=coords,
                    length_meters=leg_len,
                    duration_seconds=leg_dur,
                    spans=spans,
                    notices=(),
                )
            )
    else:
        raw_pts = route_data.get("points") or []
        coords = tuple(
            (float(pt["latitude"]), float(pt["longitude"]))
            for pt in raw_pts
            if isinstance(pt, dict)
            and pt.get("latitude") is not None
            and pt.get("longitude") is not None
        )
        if len(coords) >= 2:
            spans = _build_spans_from_instructions(
                instructions,
                num_coords=len(coords),
                total_length_meters=total_length,
                total_duration_seconds=total_duration,
            )
            sections.append(
                RouteSection(
                    index=0,
                    coordinates=coords,
                    length_meters=total_length,
                    duration_seconds=total_duration,
                    spans=spans,
                    notices=(),
                )
            )

    if not sections:
        return None

    if total_length <= 0.0:
        total_length = sum(s.length_meters for s in sections)
    if total_duration <= 0.0:
        total_duration = sum(s.duration_seconds for s in sections)

    return NormalizedRoute(
        provider_route_id=f"tomtom-{strategy}-{route_index}",
        strategy=strategy,
        sections=tuple(sections),
        total_length_meters=total_length,
        total_duration_seconds=total_duration,
        notices=(),
    )


class TomTomRoutingProvider(RoutingProvider):
    """TomTom Routing API v1 client configured for commercial truck routing."""

    provider_name = "TomTom Truck Routing v1"

    def __init__(self, client: httpx.Client | None = None) -> None:
        self._timeout = float(getattr(settings, "REQUEST_TIMEOUT_SECONDS", 12.0))
        self._client = client

    def _fetch_routes_call(
        self,
        *,
        origin_lat: float,
        origin_lng: float,
        destination_lat: float,
        destination_lng: float,
        departure_at_utc: datetime,
        max_alternatives: int,
        avoid: str | None = None,
    ) -> list[dict[str, Any]]:
        api_key = _get_tomtom_api_key()
        dep_utc = departure_at_utc.astimezone(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")
        locations = f"{origin_lat:.6f},{origin_lng:.6f}:{destination_lat:.6f},{destination_lng:.6f}"
        url = TOMTOM_ROUTING_URL.format(locations=locations)

        params: dict[str, Any] = {
            "key": api_key,
            "travelMode": "truck",
            "departAt": dep_utc,
            "maxAlternatives": max_alternatives,
            "routeType": "fastest",
            "traffic": "true",
            "instructionsType": "coded",
            "computeTravelTimeFor": "all",
        }
        if avoid:
            params["avoid"] = avoid

        close_after = False
        client = self._client
        if client is None:
            client = httpx.Client(timeout=self._timeout)
            close_after = True

        try:
            response = client.get(url, params=params)
        except httpx.TimeoutException as exc:
            raise ProviderTimeoutError(
                "Routing provider timed out while calculating truck routes."
            ) from exc
        except httpx.RequestError as exc:
            logger.warning("TomTom routing network error: %s", type(exc).__name__)
            raise RoutingProviderError("Unable to reach routing provider.") from exc
        finally:
            if close_after:
                client.close()

        if response.status_code >= 400:
            _map_tomtom_http_error(response, service="Routing")

        try:
            payload = response.json()
        except ValueError as exc:
            raise RoutingProviderError("Invalid JSON from routing provider.") from exc

        routes = payload.get("routes")
        if not isinstance(routes, list):
            return []
        return routes

    def fetch_truck_routes(
        self,
        *,
        origin_lat: float,
        origin_lng: float,
        destination_lat: float,
        destination_lng: float,
        departure_at_utc: datetime,
        max_routes: int = 3,
    ) -> list[NormalizedRoute]:
        requested_alternatives = max(0, max_routes - 1)
        primary_raw = self._fetch_routes_call(
            origin_lat=origin_lat,
            origin_lng=origin_lng,
            destination_lat=destination_lat,
            destination_lng=destination_lng,
            departure_at_utc=departure_at_utc,
            max_alternatives=requested_alternatives,
        )

        normalized: list[NormalizedRoute] = []
        for idx, raw_route in enumerate(primary_raw):
            strategy = "primary" if idx == 0 else f"alternative_{idx}"
            parsed = _normalize_tomtom_route(raw_route, strategy=strategy, route_index=idx)
            if parsed is not None:
                normalized.append(parsed)

        if not normalized:
            raise NoRoutesFoundError(
                "No truck-compatible routes were found between the selected origin and destination."
            )

        # If fewer than max_routes returned, try one genuine alternative strategy (avoid toll roads)
        if len(normalized) < max_routes:
            try:
                toll_free_raw = self._fetch_routes_call(
                    origin_lat=origin_lat,
                    origin_lng=origin_lng,
                    destination_lat=destination_lat,
                    destination_lng=destination_lng,
                    departure_at_utc=departure_at_utc,
                    max_alternatives=1,
                    avoid="tollRoads",
                )
                for idx, raw_route in enumerate(toll_free_raw):
                    parsed = _normalize_tomtom_route(
                        raw_route,
                        strategy=f"avoid_toll_{idx + 1}",
                        route_index=len(normalized) + idx,
                    )
                    if parsed is not None:
                        normalized.append(parsed)
            except RouteShieldError:
                logger.info("Secondary TomTom toll-avoidance lookup did not yield additional routes.")

        return normalized
