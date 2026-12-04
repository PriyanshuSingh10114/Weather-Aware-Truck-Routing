"""Versioned REST API views for RouteShield."""

from __future__ import annotations

import hashlib
from datetime import UTC, datetime

from django.conf import settings
from django.core.cache import cache
from rest_framework import status
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView

from routing.constants import FORECAST_HORIZON_HOURS, SAFETY_DISCLAIMER
from routing.exceptions import AnalysisNotFoundError, InvalidRequestError
from routing.providers.factory import get_routing_provider_status
from routing.services.analysis_service import (
    CachedAnalysisContext,
    RouteAnalysisService,
    analysis_cache_key,
)
from routing.services.corridor_service import CorridorForecastResult, CorridorService
from routing.services.geocoding import GeocodingService


class HealthCheckView(APIView):
    """Public health check endpoint exposing service readiness without secrets."""

    throttle_classes = []

    def get(self, request: Request) -> Response:
        provider_status = get_routing_provider_status()
        return Response(
            {
                "status": "ok",
                "service": "routeshield-backend",
                "version": "1.0.0",
                "providers": {
                    "active_provider": provider_status["active_provider"],
                    "routing_provider": provider_status["routing_provider"],
                    "geocoding_provider": provider_status["geocoding_provider"],
                    "routing_configured": provider_status["routing_configured"],
                    "weather_provider": "Open-Meteo Forecast API",
                    "weather_base_url": settings.WEATHER_API_BASE_URL,
                },
                "timestamp_utc": datetime.now(UTC).isoformat(),
            },
            status=status.HTTP_200_OK,
        )


class GeocodeSuggestView(APIView):
    """Address autocomplete and geocoding endpoint."""

    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "geocode"

    def get(self, request: Request) -> Response:
        query = str(request.query_params.get("q") or "").strip()
        if len(query) < 2:
            raise InvalidRequestError(
                "Query parameter 'q' must be at least 2 characters.",
                details={"field": "q"},
            )
        if len(query) > 200:
            raise InvalidRequestError(
                "Query parameter 'q' must not exceed 200 characters.",
                details={"field": "q"},
            )

        limit_raw = request.query_params.get("limit", "6")
        try:
            limit = max(1, min(10, int(limit_raw)))
        except ValueError as exc:
            raise InvalidRequestError("Query parameter 'limit' must be an integer.") from exc

        service = GeocodingService()
        candidates = service.search(query, limit=limit, allow_empty=True)

        return Response(
            {
                "query": query,
                "results": [
                    {
                        "id": c.id,
                        "label": c.label,
                        "latitude": c.latitude,
                        "longitude": c.longitude,
                        "timezone": c.timezone,
                        "utc_offset": c.utc_offset,
                        "country_code": c.country_code,
                        "state_code": c.state_code,
                        "city": c.city,
                    }
                    for c in candidates
                ],
                "attribution": service.provider_name,
            },
            status=status.HTTP_200_OK,
        )


class RouteAnalyzeView(APIView):
    """Analyze truck routes, checkpoint ETAs, weather risk, and deterministic recommendation."""

    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "analyze"

    def post(self, request: Request) -> Response:
        from routing.serializers import RouteAnalyzeRequestSerializer

        serializer = RouteAnalyzeRequestSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        validated = serializer.validated_data

        service = RouteAnalysisService()
        payload = service.analyze_trip(
            origin=validated["origin"],
            destination=validated["destination"],
            departure_at=validated["departure_at"],
            load_weight_lb=validated["load_weight_lb"],
            checkpoint_interval_miles=validated["checkpoint_interval_miles"],
        )
        return Response(payload, status=status.HTTP_200_OK)


class CorridorWeatherView(APIView):
    """Fetch 0-48h corridor grid weather risks independently of core route analysis."""

    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "analyze"

    def post(self, request: Request) -> Response:
        from routing.serializers import CorridorForecastRequestSerializer

        serializer = CorridorForecastRequestSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        validated = serializer.validated_data

        analysis_id = validated.get("analysis_id")
        ref_time: datetime | None = None

        if analysis_id is not None:
            ctx = cache.get(analysis_cache_key(str(analysis_id)))
            if not isinstance(ctx, CachedAnalysisContext):
                raise AnalysisNotFoundError()
            route_polylines = list(ctx.route_polylines)
            load_weight_lb = float(validated.get("load_weight_lb") or ctx.load_weight_lb)
            ref_time = ctx.forecast_reference_time_utc
            corridor_cache_id = f"{analysis_id}:{load_weight_lb:.1f}"
        else:
            # Convert GeoJSON [lng, lat] inputs to internal (lat, lng)
            route_polylines = [
                tuple((float(pt[1]), float(pt[0])) for pt in poly)
                for poly in validated["route_polylines"]
            ]
            load_weight_lb = float(validated["load_weight_lb"])
            poly_digest = hashlib.sha256(str(route_polylines).encode()).hexdigest()[:16]
            corridor_cache_id = f"custom:{poly_digest}:{load_weight_lb:.1f}"

        corridor_cache_key = f"corridor:v1:{corridor_cache_id}"
        cached_response = cache.get(corridor_cache_key)
        if isinstance(cached_response, dict):
            return Response(cached_response, status=status.HTTP_200_OK)

        corridor_service = CorridorService()
        result: CorridorForecastResult = corridor_service.build_corridor_forecast(
            route_polylines,
            load_weight_lb=load_weight_lb,
            reference_time_utc=ref_time,
        )

        payload = {
            "analysis_id": str(analysis_id) if analysis_id else None,
            "horizon_hours": FORECAST_HORIZON_HOURS,
            "forecast_reference_time_utc": result.reference_time_utc.isoformat(),
            "timestamps_utc": [ts.isoformat() for ts in result.timestamps_utc],
            "points": [[lng, lat] for lng, lat in result.points_lng_lat],
            "hourly_risks": [list(row) for row in result.hourly_risk_matrix],
            "coverage": {
                "corridor_half_width_miles": result.metadata.corridor_half_width_miles,
                "along_step_miles": result.metadata.along_step_miles,
                "point_count": result.metadata.point_count,
                "max_budget": result.metadata.max_budget,
                "available_points": result.metadata.available_points,
                "coverage_percent": result.metadata.coverage_percent,
            },
            "load_weight_lb": load_weight_lb,
            "attribution": result.provider_name,
            "disclaimer": SAFETY_DISCLAIMER,
        }

        cache_ttl = int(getattr(settings, "WEATHER_CACHE_TTL_SECONDS", 900))
        cache.set(corridor_cache_key, payload, timeout=cache_ttl)
        return Response(payload, status=status.HTTP_200_OK)
