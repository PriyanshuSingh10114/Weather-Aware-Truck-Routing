"""Integration tests for mocked providers and REST API endpoints."""

from __future__ import annotations

import json
from datetime import UTC, datetime, timedelta
from unittest.mock import patch

import flexpolyline
import httpx
import pytest
from django.core.cache import cache
from rest_framework.test import APIClient

from routing.providers.base import CoordinateForecast, GeocodingCandidate, HourlyWeatherPoint
from routing.providers.factory import get_routing_provider_status, resolve_provider_id
from routing.providers.here import HereGeocodingProvider, HereRoutingProvider
from routing.providers.open_meteo import OpenMeteoWeatherProvider
from routing.providers.tomtom import TomTomGeocodingProvider, TomTomRoutingProvider


@pytest.fixture(autouse=True)
def clear_django_cache() -> None:
    cache.clear()


def _future_departure() -> datetime:
    return (datetime.now(UTC) + timedelta(hours=2)).replace(minute=0, second=0, microsecond=0)


def _build_hourly_series(
    start_utc: datetime,
    *,
    hours: int = 72,
    wind_kmh: float = 20.0,
    rain_mm: float = 0.0,
    snow_cm: float = 0.0,
) -> dict:
    times = [(start_utc + timedelta(hours=h)).strftime("%Y-%m-%dT%H:%M") for h in range(hours)]
    return {
        "hourly_units": {
            "time": "iso8601",
            "wind_speed_10m": "km/h",
            "rain": "mm",
            "snowfall": "cm",
            "wind_gusts_10m": "km/h",
            "temperature_2m": "°C",
        },
        "hourly": {
            "time": times,
            "wind_speed_10m": [wind_kmh] * hours,
            "rain": [rain_mm] * hours,
            "snowfall": [snow_cm] * hours,
            "wind_gusts_10m": [wind_kmh * 1.25] * hours,
            "temperature_2m": [2.0] * hours,
            "weather_code": [3] * hours,
        },
    }


def test_open_meteo_unit_conversion_and_caching() -> None:
    base_utc = datetime.now(UTC).replace(minute=0, second=0, microsecond=0)
    call_count = 0

    def handler(request: httpx.Request) -> httpx.Response:
        nonlocal call_count
        call_count += 1
        # 50 km/h -> 31.06855 mph, 25.4 mm -> 1.0 in, 2.54 cm -> 1.0 in
        item = _build_hourly_series(base_utc, wind_kmh=50.0, rain_mm=25.4, snow_cm=2.54)
        return httpx.Response(200, json=[item])

    client = httpx.Client(transport=httpx.MockTransport(handler))
    provider = OpenMeteoWeatherProvider(client=client)

    res1 = provider.fetch_hourly_forecasts([(41.8781, -87.6298)], forecast_days=3)
    res2 = provider.fetch_hourly_forecasts([(41.8781, -87.6298)], forecast_days=3)

    assert call_count == 1  # Second call hit cache
    pt = res1[(41.8781, -87.6298)].hourly[0]
    assert abs((pt.wind_speed_mph or 0.0) - 31.06855) < 1e-3
    assert abs((pt.rain_in_per_hr or 0.0) - 1.0) < 1e-4
    assert abs((pt.snow_in_per_hr or 0.0) - 1.0) < 1e-4
    assert res2[(41.8781, -87.6298)].available is True


def test_here_geocoding_and_routing_providers_mocked(settings) -> None:
    settings.HERE_API_KEY = "test-key"

    poly_a = flexpolyline.encode([(41.8781, -87.6298), (41.95, -85.5), (42.3314, -83.0458)])
    poly_b = flexpolyline.encode([(41.8781, -87.6298), (41.60, -85.5), (42.3314, -83.0458)])

    def handler(request: httpx.Request) -> httpx.Response:
        if "autosuggest" in str(request.url):
            return httpx.Response(
                200,
                json={
                    "items": [
                        {
                            "id": "here:cm:1",
                            "title": "Chicago, IL, USA",
                            "address": {"label": "Chicago, IL, USA", "countryCode": "USA", "stateCode": "IL", "city": "Chicago"},
                            "position": {"lat": 41.8781, "lng": -87.6298},
                            "timeZone": {"name": "America/Chicago", "utcOffset": "-06:00"},
                        }
                    ]
                },
            )
        if "router.hereapi.com" in str(request.url):
            return httpx.Response(
                200,
                json={
                    "routes": [
                        {
                            "id": "r1",
                            "sections": [
                                {
                                    "polyline": poly_a,
                                    "summary": {"length": 450000, "duration": 16200},
                                    "spans": [{"offset": 0, "length": 450000, "duration": 16200}],
                                }
                            ],
                        },
                        {
                            "id": "r2",
                            "sections": [
                                {
                                    "polyline": poly_b,
                                    "summary": {"length": 470000, "duration": 17100},
                                }
                            ],
                        },
                    ]
                },
            )
        return httpx.Response(404)

    client = httpx.Client(transport=httpx.MockTransport(handler))
    geo = HereGeocodingProvider(client=client)
    candidates = geo.suggest("Chicago")
    assert len(candidates) == 1
    assert candidates[0].timezone == "America/Chicago"

    routing = HereRoutingProvider(client=client)
    routes = routing.fetch_truck_routes(
        origin_lat=41.8781,
        origin_lng=-87.6298,
        destination_lat=42.3314,
        destination_lng=-83.0458,
        departure_at_utc=_future_departure(),
    )
    assert len(routes) >= 2


def test_tomtom_geocoding_routing_and_factory_selection(settings) -> None:
    settings.ROUTING_PROVIDER = "auto"
    settings.TOMTOM_API_KEY = "tomtom-test-key"
    settings.HERE_API_KEY = ""

    assert resolve_provider_id() == "tomtom"
    status_info = get_routing_provider_status()
    assert status_info["active_provider"] == "tomtom"
    assert status_info["routing_configured"] is True

    def handler(request: httpx.Request) -> httpx.Response:
        url_str = str(request.url)
        if "api.tomtom.com/search/2/search" in url_str:
            return httpx.Response(
                200,
                json={
                    "results": [
                        {
                            "id": "tt:1",
                            "position": {"lat": 41.8781, "lon": -87.6298},
                            "address": {
                                "freeformAddress": "Chicago, IL",
                                "countryCodeISO3": "USA",
                                "countrySubdivision": "IL",
                                "municipality": "Chicago",
                            },
                            "timeZone": {"ianaId": "America/Chicago"},
                        }
                    ]
                },
            )
        if "api.tomtom.com/routing/1/calculateRoute" in url_str:
            is_avoid = "avoid=tollRoads" in url_str
            return httpx.Response(
                200,
                json={
                    "routes": [
                        {
                            "summary": {
                                "lengthInMeters": 465000 if is_avoid else 450000,
                                "travelTimeInSeconds": 17100 if is_avoid else 16200,
                            },
                            "legs": [
                                {
                                    "summary": {
                                        "lengthInMeters": 465000 if is_avoid else 450000,
                                        "travelTimeInSeconds": 17100 if is_avoid else 16200,
                                    },
                                    "points": [
                                        {"latitude": 41.8781, "longitude": -87.6298},
                                        {
                                            "latitude": 41.55 if is_avoid else 42.05,
                                            "longitude": -85.5,
                                        },
                                        {"latitude": 42.3314, "longitude": -83.0458},
                                    ],
                                }
                            ],
                            "guidance": {
                                "instructions": [
                                    {"pointIndex": 0, "routeOffsetInMeters": 0, "travelTimeInSeconds": 0},
                                    {
                                        "pointIndex": 1,
                                        "routeOffsetInMeters": 225000,
                                        "travelTimeInSeconds": 9000,
                                    },
                                    {
                                        "pointIndex": 2,
                                        "routeOffsetInMeters": 450000,
                                        "travelTimeInSeconds": 16200,
                                    },
                                ]
                            },
                        }
                    ]
                },
            )
        return httpx.Response(404)

    client = httpx.Client(transport=httpx.MockTransport(handler))
    tt_geo = TomTomGeocodingProvider(client=client)
    candidates = tt_geo.suggest("Chicago")
    assert len(candidates) == 1
    assert candidates[0].timezone == "America/Chicago"
    assert "Chicago, IL" in candidates[0].label

    tt_routing = TomTomRoutingProvider(client=client)
    routes = tt_routing.fetch_truck_routes(
        origin_lat=41.8781,
        origin_lng=-87.6298,
        destination_lat=42.3314,
        destination_lng=-83.0458,
        departure_at_utc=_future_departure(),
    )
    assert len(routes) >= 2
    assert len(routes[0].sections[0].spans) == 2
    assert routes[0].sections[0].spans[0].duration_seconds == 9000.0


def test_tomtom_auth_and_rate_limit_errors(settings) -> None:
    from routing.exceptions import (
        NoRoutesFoundError,
        ProviderAuthError,
        ProviderConfigError,
        ProviderRateLimitError,
        ProviderTimeoutError,
        RoutingProviderError,
    )
    from routing.services.route_service import RouteService

    settings.TOMTOM_API_KEY = ""
    with pytest.raises(ProviderConfigError):
        TomTomRoutingProvider().fetch_truck_routes(
            origin_lat=41.8781,
            origin_lng=-87.6298,
            destination_lat=42.3314,
            destination_lng=-83.0458,
            departure_at_utc=_future_departure(),
        )

    settings.TOMTOM_API_KEY = "bad-key"

    for status_code, exc_type in [(401, ProviderAuthError), (403, ProviderAuthError), (429, ProviderRateLimitError)]:
        client = httpx.Client(
            transport=httpx.MockTransport(lambda req, sc=status_code: httpx.Response(sc))
        )
        tt_routing = TomTomRoutingProvider(client=client)
        with pytest.raises(exc_type):
            tt_routing.fetch_truck_routes(
                origin_lat=41.8781,
                origin_lng=-87.6298,
                destination_lat=42.3314,
                destination_lng=-83.0458,
                departure_at_utc=_future_departure(),
            )

    # Timeout handling
    def timeout_handler(req: httpx.Request) -> httpx.Response:
        raise httpx.ReadTimeout("timed out", request=req)

    timeout_client = httpx.Client(transport=httpx.MockTransport(timeout_handler))
    with pytest.raises(ProviderTimeoutError):
        TomTomRoutingProvider(client=timeout_client).fetch_truck_routes(
            origin_lat=41.8781,
            origin_lng=-87.6298,
            destination_lat=42.3314,
            destination_lng=-83.0458,
            departure_at_utc=_future_departure(),
        )

    # Malformed non-JSON & missing routes array
    bad_json_client = httpx.Client(
        transport=httpx.MockTransport(lambda req: httpx.Response(200, text="<html>error</html>"))
    )
    with pytest.raises(RoutingProviderError):
        TomTomRoutingProvider(client=bad_json_client).fetch_truck_routes(
            origin_lat=41.8781,
            origin_lng=-87.6298,
            destination_lat=42.3314,
            destination_lng=-83.0458,
            departure_at_utc=_future_departure(),
        )

    missing_routes_client = httpx.Client(
        transport=httpx.MockTransport(lambda req: httpx.Response(200, json={"formatVersion": "0.0.12"}))
    )
    with pytest.raises(RoutingProviderError):
        TomTomRoutingProvider(client=missing_routes_client).fetch_truck_routes(
            origin_lat=41.8781,
            origin_lng=-87.6298,
            destination_lat=42.3314,
            destination_lng=-83.0458,
            departure_at_utc=_future_departure(),
        )

    # Empty / missing route fields -> NoRoutesFoundError
    empty_fields_client = httpx.Client(
        transport=httpx.MockTransport(
            lambda req: httpx.Response(
                200,
                json={"routes": [{"summary": None, "legs": [{"points": [{"latitude": "bad"}]}]}]},
            )
        )
    )
    with pytest.raises(NoRoutesFoundError):
        TomTomRoutingProvider(client=empty_fields_client).fetch_truck_routes(
            origin_lat=41.8781,
            origin_lng=-87.6298,
            destination_lat=42.3314,
            destination_lng=-83.0458,
            departure_at_utc=_future_departure(),
        )

    # Fewer than 3 routes & duplicate route deduplication in RouteService
    dup_route_payload = {
        "routes": [
            {
                "summary": {"lengthInMeters": 450000, "travelTimeInSeconds": 16200},
                "legs": [
                    {
                        "summary": {"lengthInMeters": 450000, "travelTimeInSeconds": 16200},
                        "points": [
                            {"latitude": 41.8781, "longitude": -87.6298},
                            {"latitude": 42.05, "longitude": -85.5},
                            {"latitude": 42.3314, "longitude": -83.0458},
                        ],
                    }
                ],
            },
            {
                "summary": {"lengthInMeters": 450100, "travelTimeInSeconds": 16220},
                "legs": [
                    {
                        "summary": {"lengthInMeters": 450100, "travelTimeInSeconds": 16220},
                        "points": [
                            {"latitude": 41.8781, "longitude": -87.6298},
                            {"latitude": 42.05, "longitude": -85.5},
                            {"latitude": 42.3314, "longitude": -83.0458},
                        ],
                    }
                ],
            },
        ]
    }
    dup_client = httpx.Client(
        transport=httpx.MockTransport(lambda req: httpx.Response(200, json=dup_route_payload))
    )
    prepared, warnings = RouteService(provider=TomTomRoutingProvider(client=dup_client)).get_routes(
        origin_lat=41.8781,
        origin_lng=-87.6298,
        destination_lat=42.3314,
        destination_lng=-83.0458,
        departure_at_utc=_future_departure(),
    )
    assert len(prepared) == 1
    assert len(warnings) == 1
    assert "1 distinct truck-compatible route" in warnings[0]


def test_wsgi_and_asgi_applications_importable() -> None:
    from config.asgi import application as asgi_app
    from config.wsgi import application as wsgi_app

    assert callable(asgi_app)
    assert callable(wsgi_app)


def test_health_and_geocode_api_endpoints(settings) -> None:
    settings.ROUTING_PROVIDER = "here"
    settings.HERE_API_KEY = "test-key"
    client = APIClient()

    health_resp = client.get("/api/v1/health/")
    assert health_resp.status_code == 200
    assert health_resp.json()["providers"]["routing_configured"] is True

    settings.ROUTING_PROVIDER = "tomtom"
    settings.TOMTOM_API_KEY = "tt-test-key"
    tt_health = client.get("/api/v1/health/")
    assert tt_health.status_code == 200
    assert tt_health.json()["providers"]["active_provider"] == "tomtom"
    assert tt_health.json()["providers"]["routing_configured"] is True

    bad_geo = client.get("/api/v1/geocode/?q=a")
    assert bad_geo.status_code == 400
    assert bad_geo.json()["error"]["code"] == "INVALID_REQUEST"

    with patch("routing.views.GeocodingService.search") as mock_search:
        mock_search.return_value = [
            GeocodingCandidate(
                id="id1",
                label="Chicago, IL, USA",
                latitude=41.8781,
                longitude=-87.6298,
                timezone="America/Chicago",
                utc_offset="-06:00",
            )
        ]
        geo_resp = client.get("/api/v1/geocode/?q=Chicago")
        assert geo_resp.status_code == 200
        assert geo_resp.json()["results"][0]["timezone"] == "America/Chicago"


def test_analyze_and_corridor_end_to_end_and_error_states(settings) -> None:
    settings.ROUTING_PROVIDER = "here"
    settings.HERE_API_KEY = "test-key"
    client = APIClient()
    dep = _future_departure()

    # Route A (faster, goes north through 42.30 where wind=60 mph -> No Travel)
    # Route B (slightly slower, goes south through 41.30 where wind=12 mph -> Low)
    poly_a = flexpolyline.encode([(41.8781, -87.6298), (42.30, -85.5), (42.3314, -83.0458)])
    poly_b = flexpolyline.encode([(41.8781, -87.6298), (41.30, -85.5), (42.3314, -83.0458)])

    def mock_here_routes(self, **kwargs):
        from routing.providers.here import _normalize_here_route

        return [
            _normalize_here_route(
                {
                    "id": "fast-north",
                    "sections": [
                        {
                            "polyline": poly_a,
                            "summary": {"length": 440000, "duration": 15000},
                        }
                    ],
                },
                strategy="primary",
            ),
            _normalize_here_route(
                {
                    "id": "safe-south",
                    "sections": [
                        {
                            "polyline": poly_b,
                            "summary": {"length": 470000, "duration": 16800},
                        }
                    ],
                },
                strategy="alternative_1",
            ),
        ]

    def mock_weather_fetch(self, coordinates, *, forecast_days=7):
        ref = datetime.now(UTC).replace(minute=0, second=0, microsecond=0)
        out = {}
        for lat, lng in coordinates:
            # Northern corridor gets severe/no-travel winds (60 mph), southern gets 12 mph
            wind_mph = 60.0 if lat > 42.05 and -86.5 < lng < -84.0 else 12.0
            hourly = tuple(
                HourlyWeatherPoint(
                    timestamp_utc=ref + timedelta(hours=h),
                    wind_speed_mph=wind_mph,
                    rain_in_per_hr=0.0,
                    snow_in_per_hr=0.0,
                    wind_gust_mph=wind_mph + 8.0,
                    temperature_f=34.0,
                    weather_code=3,
                )
                for h in range(72)
            )
            out[(lat, lng)] = CoordinateForecast(
                latitude=lat,
                longitude=lng,
                reference_time_utc=ref,
                hourly=hourly,
                available=True,
            )
        return out

    with (
        patch("routing.providers.here.HereRoutingProvider.fetch_truck_routes", mock_here_routes),
        patch("routing.providers.open_meteo.OpenMeteoWeatherProvider.fetch_hourly_forecasts", mock_weather_fetch),
    ):
        resp = client.post(
            "/api/v1/routes/analyze/",
            data=json.dumps(
                {
                    "origin": {"label": "Chicago, IL", "latitude": 41.8781, "longitude": -87.6298, "timezone": "America/Chicago"},
                    "destination": {"label": "Detroit, MI", "latitude": 42.3314, "longitude": -83.0458, "timezone": "America/Detroit"},
                    "departure_at": dep.isoformat(),
                    "load_weight_lb": 42000,
                    "checkpoint_interval_miles": 25,
                }
            ),
            content_type="application/json",
        )

        assert resp.status_code == 200
        body = resp.json()
        assert body["routes_returned"] == 2
        assert len(body["warnings"]) >= 1  # Fewer than 3 routes warning
        assert body["recommendation"]["recommended_route_id"] == "route-b"
        assert body["recommendation"]["fastest_route_id"] == "route-a"

        # Now test independent corridor heatmap fetch using analysis_id
        corridor_resp = client.post(
            "/api/v1/weather/corridor/",
            data=json.dumps({"analysis_id": body["analysis_id"]}),
            content_type="application/json",
        )
        assert corridor_resp.status_code == 200
        corridor_body = corridor_resp.json()
        assert len(corridor_body["timestamps_utc"]) == 49
        assert len(corridor_body["hourly_risks"]) == 49
        assert corridor_body["coverage"]["point_count"] == len(corridor_body["points"])
        assert corridor_body["coverage"]["point_count"] > 0

    # Expired / unknown analysis_id -> 404
    missing_corridor = client.post(
        "/api/v1/weather/corridor/",
        data=json.dumps({"analysis_id": "00000000-0000-0000-0000-000000000000"}),
        content_type="application/json",
    )
    assert missing_corridor.status_code == 404
    assert missing_corridor.json()["error"]["code"] == "ANALYSIS_NOT_FOUND"

    # Invalid input: identical origin and destination
    same_pts = client.post(
        "/api/v1/routes/analyze/",
        data=json.dumps(
            {
                "origin": {"label": "Chicago, IL", "latitude": 41.8781, "longitude": -87.6298},
                "destination": {"label": "Chicago, IL", "latitude": 41.8781, "longitude": -87.6298},
                "departure_at": dep.isoformat(),
                "load_weight_lb": 20000,
                "checkpoint_interval_miles": 25,
            }
        ),
        content_type="application/json",
    )
    assert same_pts.status_code == 400
    assert same_pts.json()["error"]["code"] == "VALIDATION_ERROR"


def test_provider_errors_mapped_cleanly(settings) -> None:
    from routing.exceptions import ProviderAuthError, ProviderRateLimitError, ProviderTimeoutError

    settings.ROUTING_PROVIDER = "here"
    settings.HERE_API_KEY = "test-key"
    client = APIClient()
    dep = _future_departure()
    payload = {
        "origin": {"label": "Chicago, IL", "latitude": 41.8781, "longitude": -87.6298},
        "destination": {"label": "Detroit, MI", "latitude": 42.3314, "longitude": -83.0458},
        "departure_at": dep.isoformat(),
        "load_weight_lb": 20000,
        "checkpoint_interval_miles": 25,
    }

    for exc_cls, expected_status, expected_code in [
        (ProviderTimeoutError, 504, "PROVIDER_TIMEOUT"),
        (ProviderAuthError, 502, "PROVIDER_AUTH_FAILED"),
        (ProviderRateLimitError, 429, "PROVIDER_RATE_LIMITED"),
    ]:
        with patch("routing.providers.here.HereRoutingProvider.fetch_truck_routes", side_effect=exc_cls()):
            resp = client.post("/api/v1/routes/analyze/", data=json.dumps(payload), content_type="application/json")
            assert resp.status_code == expected_status
            assert resp.json()["error"]["code"] == expected_code


def test_serializer_rejects_invalid_timezone_and_oversized_corridor_polylines() -> None:
    client = APIClient()
    dep = _future_departure()

    bad_tz_payload = {
        "origin": {
            "label": "New York, NY, USA",
            "latitude": 40.713,
            "longitude": -74.007,
            "timezone": "America/Not_A_Real_Zone",
        },
        "destination": {
            "label": "Boston, MA, USA",
            "latitude": 42.358,
            "longitude": -71.058,
            "timezone": "America/New_York",
        },
        "departure_at": dep.isoformat(),
        "load_weight_lb": 42000,
        "checkpoint_interval_miles": 25,
    }
    resp = client.post(
        "/api/v1/routes/analyze/",
        data=json.dumps(bad_tz_payload),
        content_type="application/json",
    )
    assert resp.status_code == 400
    assert resp.json()["error"]["code"] == "VALIDATION_ERROR"

    huge_poly = [[-87.6, 41.8] for _ in range(5001)]
    bad_corridor = client.post(
        "/api/v1/weather/corridor/",
        data=json.dumps({"route_polylines": [huge_poly], "load_weight_lb": 42000}),
        content_type="application/json",
    )
    assert bad_corridor.status_code == 400
    assert bad_corridor.json()["error"]["code"] == "VALIDATION_ERROR"
