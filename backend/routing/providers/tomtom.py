"""TomTom Search API v2 (Fuzzy Search) and Routing API v1 (Truck Mode) provider implementations."""

from __future__ import annotations

import logging
import math
import time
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
            if isinstance(payload, dict):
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


def _request_tomtom_json(
    *,
    url: str,
    params: dict[str, Any],
    service: str,
    timeout: float,
    client: httpx.Client | None,
    max_attempts: int = 2,
) -> dict[str, Any]:
    """Execute GET against TomTom API with connection pooling and bounded retries on transient errors."""
    close_after = False
    active_client = client
    if active_client is None:
        active_client = httpx.Client(
            timeout=timeout,
            limits=httpx.Limits(max_connections=8, max_keepalive_connections=4),
        )
        close_after = True

    response: httpx.Response | None = None
    try:
        for attempt in range(max_attempts):
            try:
                response = active_client.get(url, params=params)
            except httpx.TimeoutException as exc:
                if attempt < max_attempts - 1:
                    time.sleep(0.25 * (attempt + 1))
                    continue
                raise ProviderTimeoutError(
                    f"TomTom {service} request timed out. Please try again."
                ) from exc
            except httpx.RequestError as exc:
                if attempt < max_attempts - 1:
                    time.sleep(0.25 * (attempt + 1))
                    continue
                logger.warning("TomTom %s network error: %s", service, type(exc).__name__)
                raise RoutingProviderError(
                    f"Unable to reach TomTom {service} provider."
                ) from exc

            if response.status_code >= 500 and attempt < max_attempts - 1:
                time.sleep(0.25 * (attempt + 1))
                continue
            break
    finally:
        if close_after:
            active_client.close()

    if response is None:
        raise RoutingProviderError(f"TomTom {service} request failed.")

    if response.status_code >= 400:
        _map_tomtom_http_error(response, service=service)

    try:
        payload = response.json()
    except ValueError as exc:
        raise RoutingProviderError(
            f"Invalid JSON received from TomTom {service} provider."
        ) from exc

    if not isinstance(payload, dict):
        raise RoutingProviderError(
            f"Unexpected payload structure from TomTom {service} provider."
        )
    return payload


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


def _safe_float(value: Any) -> float | None:
    if value is None or isinstance(value, bool):
        return None
    try:
        num = float(value)
    except (TypeError, ValueError):
        return None
    if not math.isfinite(num):
        return None
    return num


def _parse_tomtom_search_items(results: Any) -> list[GeocodingCandidate]:
    if not isinstance(results, list):
        return []
    candidates: list[GeocodingCandidate] = []
    seen_ids: set[str] = set()
    for item in results:
        if not isinstance(item, dict):
            continue
        position = item.get("position")
        if not isinstance(position, dict):
            continue
        lat = _safe_float(position.get("lat"))
        lng = _safe_float(position.get("lon"))
        if lat is None or lng is None or not (-90.0 <= lat <= 90.0 and -180.0 <= lng <= 180.0):
            continue

        item_id = str(item.get("id") or f"{lat:.5f},{lng:.5f}")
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
        raw_iana = tz_obj.get("ianaId")
        iana_id = str(raw_iana) if isinstance(raw_iana, str) and raw_iana.strip() else None
        candidates.append(
            GeocodingCandidate(
                id=item_id,
                label=label,
                latitude=lat,
                longitude=lng,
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

        payload = _request_tomtom_json(
            url=url,
            params=params,
            service="Geocoding",
            timeout=self._timeout,
            client=self._client,
            max_attempts=2,
        )

        candidates = _parse_tomtom_search_items(payload.get("results"))[:limit]

        # Enrich missing IANA timezones only when running live (not with injected mock client)
        if self._client is None and candidates:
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
    instructions: list[Any],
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
        t_sec = _safe_float(inst.get("travelTimeInSeconds"))
        r_off = _safe_float(inst.get("routeOffsetInMeters"))
        if p_idx is None or isinstance(p_idx, bool) or t_sec is None or t_sec < 0:
            continue
        try:
            idx_int = max(0, min(num_coords - 1, int(p_idx)))
        except (TypeError, ValueError):
            continue
        d_float = max(0.0, r_off) if r_off is not None else 0.0
        valid_pts.append((idx_int, d_float, t_sec))

    if len(valid_pts) < 2:
        return ()

    valid_pts.sort(key=lambda item: (item[0], item[2]))
    spans: list[RouteSpan] = []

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


def _extract_coords(raw_pts: Any) -> tuple[tuple[float, float], ...]:
    if not isinstance(raw_pts, list):
        return ()
    coords: list[tuple[float, float]] = []
    for pt in raw_pts:
        if not isinstance(pt, dict):
            continue
        lat = _safe_float(pt.get("latitude"))
        lng = _safe_float(pt.get("longitude"))
        if lat is None or lng is None:
            continue
        if not (-90.0 <= lat <= 90.0 and -180.0 <= lng <= 180.0):
            continue
        coords.append((lat, lng))
    return tuple(coords)


def _normalize_tomtom_route(
    route_data: Any,
    *,
    strategy: str,
    route_index: int,
) -> NormalizedRoute | None:
    if not isinstance(route_data, dict):
        return None
    raw_legs = route_data.get("legs")
    summary = route_data.get("summary") if isinstance(route_data.get("summary"), dict) else {}
    guidance = route_data.get("guidance") if isinstance(route_data.get("guidance"), dict) else {}
    raw_instructions = guidance.get("instructions")
    instructions = raw_instructions if isinstance(raw_instructions, list) else []

    sections: list[RouteSection] = []
    total_length = max(0.0, _safe_float(summary.get("lengthInMeters")) or 0.0)
    total_duration = max(0.0, _safe_float(summary.get("travelTimeInSeconds")) or 0.0)

    if isinstance(raw_legs, list) and raw_legs:
        leg_start_global_idx = 0
        for leg_idx, leg in enumerate(raw_legs):
            if not isinstance(leg, dict):
                continue
            coords = _extract_coords(leg.get("points"))
            if len(coords) < 2:
                continue

            leg_summary = leg.get("summary") if isinstance(leg.get("summary"), dict) else {}
            leg_len = max(0.0, _safe_float(leg_summary.get("lengthInMeters")) or total_length or 0.0)
            leg_dur = max(0.0, _safe_float(leg_summary.get("travelTimeInSeconds")) or total_duration or 0.0)

            spans: tuple[RouteSpan, ...] = ()
            if len(raw_legs) == 1 and instructions:
                spans = _build_spans_from_instructions(
                    instructions,
                    num_coords=len(coords),
                    total_length_meters=leg_len,
                    total_duration_seconds=leg_dur,
                )
            elif instructions:
                leg_end_global_idx = leg_start_global_idx + len(coords) - 1
                local_insts = []
                for inst in instructions:
                    if not isinstance(inst, dict):
                        continue
                    p_idx = inst.get("pointIndex")
                    if p_idx is None or isinstance(p_idx, bool):
                        continue
                    try:
                        p_int = int(p_idx)
                    except (TypeError, ValueError):
                        continue
                    if leg_start_global_idx <= p_int <= leg_end_global_idx:
                        cloned = dict(inst)
                        cloned["pointIndex"] = p_int - leg_start_global_idx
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
        coords = _extract_coords(route_data.get("points"))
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

    if total_length <= 0.0 or total_duration <= 0.0:
        return None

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
        route_type: str = "fastest",
        avoid: str | None = None,
    ) -> list[Any]:
        api_key = _get_tomtom_api_key()
        dep_utc = departure_at_utc.astimezone(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")
        locations = f"{origin_lat:.6f},{origin_lng:.6f}:{destination_lat:.6f},{destination_lng:.6f}"
        url = TOMTOM_ROUTING_URL.format(locations=locations)

        params: dict[str, Any] = {
            "key": api_key,
            "travelMode": "truck",
            "departAt": dep_utc,
            "maxAlternatives": max_alternatives,
            "routeType": route_type,
            "traffic": "true",
            "instructionsType": "coded",
            "computeTravelTimeFor": "all",
        }
        if avoid:
            params["avoid"] = avoid

        payload = _request_tomtom_json(
            url=url,
            params=params,
            service="Routing",
            timeout=self._timeout,
            client=self._client,
            max_attempts=2,
        )

        routes = payload.get("routes")
        if not isinstance(routes, list):
            raise RoutingProviderError(
                "TomTom Routing response is missing the expected 'routes' array."
            )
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
            route_type="fastest",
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

        # Genuine alternative strategy 1: avoid toll roads if fewer than max_routes returned
        if len(normalized) < max_routes:
            try:
                toll_free_raw = self._fetch_routes_call(
                    origin_lat=origin_lat,
                    origin_lng=origin_lng,
                    destination_lat=destination_lat,
                    destination_lng=destination_lng,
                    departure_at_utc=departure_at_utc,
                    max_alternatives=1,
                    route_type="fastest",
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

        # Genuine alternative strategy 2: eco truck profile if still fewer than max_routes
        if len(normalized) < max_routes:
            try:
                eco_raw = self._fetch_routes_call(
                    origin_lat=origin_lat,
                    origin_lng=origin_lng,
                    destination_lat=destination_lat,
                    destination_lng=destination_lng,
                    departure_at_utc=departure_at_utc,
                    max_alternatives=0,
                    route_type="eco",
                )
                for idx, raw_route in enumerate(eco_raw):
                    parsed = _normalize_tomtom_route(
                        raw_route,
                        strategy=f"eco_{idx + 1}",
                        route_index=len(normalized) + idx,
                    )
                    if parsed is not None:
                        normalized.append(parsed)
            except RouteShieldError:
                logger.info("Tertiary TomTom eco route lookup did not yield additional routes.")

        return normalized
