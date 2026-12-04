"""HERE Geocoding & Search API v1 and Routing API v8 provider implementations."""

from __future__ import annotations

import logging
from datetime import UTC, datetime
from typing import Any

import flexpolyline
import httpx
from django.conf import settings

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

HERE_AUTOSUGGEST_URL = "https://autosuggest.search.hereapi.com/v1/autosuggest"
HERE_GEOCODE_URL = "https://geocode.search.hereapi.com/v1/geocode"
HERE_ROUTING_URL = "https://router.hereapi.com/v8/routes"


def _get_api_key() -> str:
    api_key = getattr(settings, "HERE_API_KEY", "").strip()
    if not api_key:
        raise ProviderConfigError(
            "HERE_API_KEY is not configured on the backend server."
        )
    return api_key


def _map_here_http_error(response: httpx.Response, *, service: str) -> None:
    status_code = response.status_code
    if status_code in (401, 403):
        raise ProviderAuthError(
            f"HERE {service} authentication failed. Verify HERE_API_KEY permissions."
        )
    if status_code == 429:
        raise ProviderRateLimitError(
            f"HERE {service} rate limit reached. Please retry in a moment."
        )
    if status_code == 400:
        detail = ""
        try:
            payload = response.json()
            detail = str(payload.get("title") or payload.get("cause") or "")
        except ValueError:
            detail = ""
        if service == "Routing" and ("route" in detail.lower() or "waypoint" in detail.lower()):
            raise NoRoutesFoundError(
                "No truck-compatible route could be calculated for the selected points."
            )
        raise RoutingProviderError(
            f"HERE {service} rejected the request parameters.",
            http_status=400,
            retryable=False,
        )
    if status_code >= 500:
        raise RoutingProviderError(
            f"HERE {service} service returned an upstream error ({status_code})."
        )
    raise RoutingProviderError(
        f"HERE {service} returned an unexpected response ({status_code}).",
        retryable=False,
    )


def _parse_here_items(items: list[dict[str, Any]]) -> list[GeocodingCandidate]:
    candidates: list[GeocodingCandidate] = []
    seen_ids: set[str] = set()
    for item in items:
        position = item.get("position")
        if not isinstance(position, dict):
            continue
        lat = position.get("lat")
        lng = position.get("lng")
        if lat is None or lng is None:
            continue
        item_id = str(item.get("id") or f"{lat:.5f},{lng:.5f}")
        if item_id in seen_ids:
            continue
        seen_ids.add(item_id)

        address = item.get("address") if isinstance(item.get("address"), dict) else {}
        label = str(address.get("label") or item.get("title") or "").strip()
        if not label:
            continue

        tz_info = item.get("timeZone") if isinstance(item.get("timeZone"), dict) else {}
        candidates.append(
            GeocodingCandidate(
                id=item_id,
                label=label,
                latitude=float(lat),
                longitude=float(lng),
                timezone=tz_info.get("name"),
                utc_offset=tz_info.get("utcOffset"),
                country_code=address.get("countryCode"),
                state_code=address.get("stateCode"),
                city=address.get("city"),
            )
        )
    return candidates


class HereGeocodingProvider(GeocodingProvider):
    """HERE Geocoding & Search API v1 client."""

    provider_name = "HERE Geocoding & Search"

    def __init__(self, client: httpx.Client | None = None) -> None:
        self._timeout = float(getattr(settings, "REQUEST_TIMEOUT_SECONDS", 12.0))
        self._client = client

    def _request_json(self, url: str, params: dict[str, Any]) -> dict[str, Any]:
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
            logger.warning("HERE geocoding network error: %s", type(exc).__name__)
            raise RoutingProviderError(
                "Unable to reach geocoding provider."
            ) from exc
        finally:
            if close_after:
                client.close()

        if response.status_code >= 400:
            _map_here_http_error(response, service="Geocoding")

        try:
            data = response.json()
        except ValueError as exc:
            raise RoutingProviderError("Invalid JSON from geocoding provider.") from exc

        if not isinstance(data, dict):
            raise RoutingProviderError("Unexpected payload structure from geocoding provider.")
        return data

    def suggest(self, query: str, *, limit: int = 6) -> list[GeocodingCandidate]:
        api_key = _get_api_key()
        cleaned = query.strip()
        if len(cleaned) < 2:
            return []

        params = {
            "q": cleaned,
            "at": "39.8283,-98.5795",
            "in": "countryCode:USA,CAN,MEX",
            "limit": min(max(limit, 1), 10),
            "show": "tz",
            "lang": "en-US",
            "apiKey": api_key,
        }
        payload = self._request_json(HERE_AUTOSUGGEST_URL, params)
        candidates = _parse_here_items(payload.get("items") or [])

        if not candidates:
            geocode_params = {
                "q": cleaned,
                "in": "countryCode:USA,CAN,MEX",
                "limit": min(max(limit, 1), 10),
                "show": "tz",
                "lang": "en-US",
                "apiKey": api_key,
            }
            geocode_payload = self._request_json(HERE_GEOCODE_URL, geocode_params)
            candidates = _parse_here_items(geocode_payload.get("items") or [])

        return candidates[:limit]


def _normalize_here_route(route_data: dict[str, Any], *, strategy: str) -> NormalizedRoute | None:
    raw_sections = route_data.get("sections") or []
    if not raw_sections:
        return None

    sections: list[RouteSection] = []
    total_length = 0.0
    total_duration = 0.0
    route_notices: list[str] = []

    for idx, section in enumerate(raw_sections):
        encoded_polyline = section.get("polyline")
        if not encoded_polyline:
            continue
        decoded = flexpolyline.decode(encoded_polyline)
        coords = tuple((float(pt[0]), float(pt[1])) for pt in decoded if len(pt) >= 2)
        if len(coords) < 2:
            continue

        summary = section.get("summary") or {}
        sec_length = float(summary.get("length") or 0.0)
        sec_duration = float(summary.get("duration") or 0.0)
        total_length += sec_length
        total_duration += sec_duration

        spans: list[RouteSpan] = []
        for raw_span in section.get("spans") or []:
            spans.append(
                RouteSpan(
                    offset=int(raw_span.get("offset", 0)),
                    length_meters=float(raw_span.get("length") or 0.0),
                    duration_seconds=float(raw_span.get("duration") or 0.0),
                    truck_attributes=tuple(
                        str(attr) for attr in (raw_span.get("truckAttributes") or [])
                    ),
                )
            )

        sec_notices = tuple(
            str(n.get("title") or n.get("code") or "")
            for n in (section.get("notices") or [])
            if isinstance(n, dict) and (n.get("title") or n.get("code"))
        )
        route_notices.extend(sec_notices)

        sections.append(
            RouteSection(
                index=idx,
                coordinates=coords,
                length_meters=sec_length,
                duration_seconds=sec_duration,
                spans=tuple(spans),
                notices=sec_notices,
            )
        )

    if not sections:
        return None

    return NormalizedRoute(
        provider_route_id=str(route_data.get("id") or f"here-{strategy}"),
        strategy=strategy,
        sections=tuple(sections),
        total_length_meters=total_length,
        total_duration_seconds=total_duration,
        notices=tuple(dict.fromkeys(route_notices)),
    )


class HereRoutingProvider(RoutingProvider):
    """HERE Routing API v8 client using commercial truck transport mode."""

    provider_name = "HERE Routing v8"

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
        alternatives: int,
        avoid_features: str | None = None,
    ) -> list[dict[str, Any]]:
        api_key = _get_api_key()
        dep_utc = departure_at_utc.astimezone(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")
        params: dict[str, Any] = {
            "origin": f"{origin_lat:.6f},{origin_lng:.6f}",
            "destination": f"{destination_lat:.6f},{destination_lng:.6f}",
            "transportMode": "truck",
            "departureTime": dep_utc,
            "alternatives": alternatives,
            "return": "polyline,summary,notices",
            "spans": "duration,length,truckAttributes",
            "apiKey": api_key,
        }
        if avoid_features:
            params["avoid[features]"] = avoid_features

        close_after = False
        client = self._client
        if client is None:
            client = httpx.Client(timeout=self._timeout)
            close_after = True

        try:
            response = client.get(HERE_ROUTING_URL, params=params)
        except httpx.TimeoutException as exc:
            raise ProviderTimeoutError(
                "Routing provider timed out while calculating truck routes."
            ) from exc
        except httpx.RequestError as exc:
            logger.warning("HERE routing network error: %s", type(exc).__name__)
            raise RoutingProviderError("Unable to reach routing provider.") from exc
        finally:
            if close_after:
                client.close()

        if response.status_code >= 400:
            _map_here_http_error(response, service="Routing")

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
            alternatives=requested_alternatives,
        )

        normalized: list[NormalizedRoute] = []
        for idx, raw_route in enumerate(primary_raw):
            strategy = "primary" if idx == 0 else f"alternative_{idx}"
            parsed = _normalize_here_route(raw_route, strategy=strategy)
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
                    alternatives=1,
                    avoid_features="tollRoad",
                )
                for idx, raw_route in enumerate(toll_free_raw):
                    parsed = _normalize_here_route(
                        raw_route,
                        strategy=f"avoid_toll_{idx + 1}",
                    )
                    if parsed is not None:
                        normalized.append(parsed)
            except RouteShieldError:
                # Secondary strategy is best-effort; preserve primary routes already found.
                logger.info("Secondary toll-avoidance route lookup did not yield additional routes.")

        return normalized
