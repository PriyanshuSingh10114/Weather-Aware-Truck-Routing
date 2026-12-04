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
from routing.providers.here import HereGeocodingProvider, HereRoutingProvider
from routing.providers.open_meteo import OpenMeteoWeatherProvider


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


def test_wsgi_and_asgi_applications_importable() -> None:
    from config.asgi import application as asgi_app
    from config.wsgi import application as wsgi_app

    assert callable(asgi_app)
    assert callable(wsgi_app)


def test_health_and_geocode_api_endpoints(settings) -> None:
    settings.HERE_API_KEY = "test-key"
    client = APIClient()

    health_resp = client.get("/api/v1/health/")
    assert health_resp.status_code == 200
    assert health_resp.json()["providers"]["routing_configured"] is True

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
