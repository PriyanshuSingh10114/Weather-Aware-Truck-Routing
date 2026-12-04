"""DRF request validation serializers for RouteShield endpoints."""

from __future__ import annotations

import math
from datetime import UTC, datetime, timedelta
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from rest_framework import serializers

from routing.constants import (
    DEFAULT_CHECKPOINT_INTERVAL_MILES,
    MAX_LOAD_WEIGHT_LB,
    SUPPORTED_CHECKPOINT_INTERVALS_MILES,
)
from routing.services.geo_utils import haversine_meters


class LocationPointSerializer(serializers.Serializer):
    label = serializers.CharField(max_length=240, trim_whitespace=True)
    latitude = serializers.FloatField(min_value=-90.0, max_value=90.0)
    longitude = serializers.FloatField(min_value=-180.0, max_value=180.0)
    timezone = serializers.CharField(
        max_length=80,
        required=False,
        allow_null=True,
        allow_blank=True,
    )

    def validate_latitude(self, value: float) -> float:
        if not math.isfinite(value):
            raise serializers.ValidationError("Latitude must be a finite number.")
        return value

    def validate_longitude(self, value: float) -> float:
        if not math.isfinite(value):
            raise serializers.ValidationError("Longitude must be a finite number.")
        return value

    def validate_timezone(self, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        if not cleaned:
            return None
        try:
            ZoneInfo(cleaned)
        except (ZoneInfoNotFoundError, ValueError) as exc:
            raise serializers.ValidationError(f"Unsupported IANA timezone '{cleaned}'.") from exc
        return cleaned


class RouteAnalyzeRequestSerializer(serializers.Serializer):
    origin = LocationPointSerializer()
    destination = LocationPointSerializer()
    departure_at = serializers.DateTimeField()
    load_weight_lb = serializers.FloatField(min_value=0.01, max_value=MAX_LOAD_WEIGHT_LB)
    checkpoint_interval_miles = serializers.IntegerField(
        default=DEFAULT_CHECKPOINT_INTERVAL_MILES,
        required=False,
    )

    def validate_load_weight_lb(self, value: float) -> float:
        if not math.isfinite(value) or value <= 0.0:
            raise serializers.ValidationError("Load weight must be a positive finite number.")
        return value

    def validate_checkpoint_interval_miles(self, value: int) -> int:
        if value not in SUPPORTED_CHECKPOINT_INTERVALS_MILES:
            raise serializers.ValidationError(
                f"Checkpoint interval must be one of {SUPPORTED_CHECKPOINT_INTERVALS_MILES} miles."
            )
        return value

    def validate_departure_at(self, value: datetime) -> datetime:
        if value.tzinfo is None:
            raise serializers.ValidationError(
                "departure_at must include a timezone offset or 'Z' (ISO-8601)."
            )
        now_utc = datetime.now(UTC)
        dep_utc = value.astimezone(UTC)
        if dep_utc < now_utc - timedelta(hours=2):
            raise serializers.ValidationError(
                "Departure time cannot be more than 2 hours in the past."
            )
        if dep_utc > now_utc + timedelta(hours=144):
            raise serializers.ValidationError(
                "Departure time exceeds the 6-day (144-hour) hourly forecast horizon."
            )
        return value

    def validate(self, attrs: dict) -> dict:
        origin = attrs["origin"]
        destination = attrs["destination"]
        sep_meters = haversine_meters(
            origin["latitude"],
            origin["longitude"],
            destination["latitude"],
            destination["longitude"],
        )
        if sep_meters < 100.0:
            raise serializers.ValidationError(
                {
                    "destination": (
                        "Origin and destination must be at least 100 meters apart."
                    )
                }
            )
        return attrs


class CorridorForecastRequestSerializer(serializers.Serializer):
    analysis_id = serializers.UUIDField(required=False)
    load_weight_lb = serializers.FloatField(
        min_value=0.01,
        max_value=MAX_LOAD_WEIGHT_LB,
        required=False,
    )
    route_polylines = serializers.ListField(
        child=serializers.ListField(
            child=serializers.ListField(
                child=serializers.FloatField(),
                min_length=2,
                max_length=2,
            ),
            min_length=2,
            max_length=5000,
        ),
        min_length=1,
        max_length=3,
        required=False,
    )

    def validate_load_weight_lb(self, value: float) -> float:
        if not math.isfinite(value) or value <= 0.0:
            raise serializers.ValidationError("Load weight must be a positive finite number.")
        return value

    def validate(self, attrs: dict) -> dict:
        has_id = "analysis_id" in attrs
        has_polys = "route_polylines" in attrs
        if not has_id and not has_polys:
            raise serializers.ValidationError(
                "Provide either 'analysis_id' or explicit 'route_polylines' and 'load_weight_lb'."
            )
        if has_polys and "load_weight_lb" not in attrs:
            raise serializers.ValidationError(
                "'load_weight_lb' is required when supplying explicit 'route_polylines'."
            )
        if has_polys:
            for poly in attrs["route_polylines"]:
                for pt in poly:
                    lng, lat = pt[0], pt[1]
                    if not (math.isfinite(lng) and math.isfinite(lat)):
                        raise serializers.ValidationError("Polyline coordinates must be finite.")
                    if not (-180.0 <= lng <= 180.0 and -90.0 <= lat <= 90.0):
                        raise serializers.ValidationError("Polyline coordinates out of WGS84 bounds.")
        return attrs
