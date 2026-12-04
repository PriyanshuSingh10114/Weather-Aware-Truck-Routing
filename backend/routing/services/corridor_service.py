"""Corridor spatial grid sampling and 0-48 hour weather heatmap payload builder."""

from __future__ import annotations

import math
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta

from django.conf import settings

from routing.constants import (
    DEFAULT_CORRIDOR_HALF_WIDTH_MILES,
    FORECAST_HORIZON_HOURS,
    METERS_PER_MILE,
)
from routing.engine.risk_engine import evaluate_checkpoint_risk
from routing.providers.base import CoordinateForecast
from routing.services.geo_utils import haversine_meters, interpolate_geodesic
from routing.services.weather_service import WeatherService, match_hourly_weather


@dataclass(frozen=True, slots=True)
class CorridorGridMetadata:
    """Sampling metadata returned to the frontend for transparency."""

    corridor_half_width_miles: float
    along_step_miles: float
    point_count: int
    max_budget: int
    available_points: int
    coverage_percent: float


@dataclass(frozen=True, slots=True)
class CorridorForecastResult:
    """Compact 0-48h hourly risk matrix across sampled corridor coordinates."""

    reference_time_utc: datetime
    timestamps_utc: tuple[datetime, ...]
    points_lng_lat: tuple[tuple[float, float], ...]
    hourly_risk_matrix: tuple[tuple[int, ...], ...]  # shape: [49][point_count], -1 = unknown
    metadata: CorridorGridMetadata
    provider_name: str


def _offset_lat_lng(
    lat: float,
    lng: float,
    *,
    north_meters: float,
    east_meters: float,
) -> tuple[float, float]:
    d_lat = north_meters / 111320.0
    cos_lat = max(0.15, math.cos(math.radians(lat)))
    d_lng = east_meters / (111320.0 * cos_lat)
    clamped_lat = max(-85.0, min(85.0, lat + d_lat))
    clamped_lng = ((lng + d_lng + 180.0) % 360.0) - 180.0
    return (round(clamped_lat, 4), round(clamped_lng, 4))


def generate_corridor_grid(
    route_polylines: list[tuple[tuple[float, float], ...]],
    *,
    max_points: int | None = None,
    half_width_miles: float = DEFAULT_CORRIDOR_HALF_WIDTH_MILES,
) -> tuple[list[tuple[float, float]], CorridorGridMetadata]:
    """Generate a deduplicated lateral + longitudinal grid around combined route geometries."""
    budget = max_points or int(getattr(settings, "MAX_CORRIDOR_POINTS", 150))
    budget = max(12, min(budget, 250))

    # Estimate combined route length to choose an adaptive along-track step
    total_route_miles = 0.0
    for poly in route_polylines:
        for i in range(len(poly) - 1):
            total_route_miles += (
                haversine_meters(poly[i][0], poly[i][1], poly[i + 1][0], poly[i + 1][1])
                / METERS_PER_MILE
            )

    lateral_offsets_miles = (
        [-half_width_miles, -half_width_miles * 0.5, 0.0, half_width_miles * 0.5, half_width_miles]
        if total_route_miles <= 500
        else [-half_width_miles, 0.0, half_width_miles]
    )
    lanes = len(lateral_offsets_miles)
    target_along_steps = max(4, budget // max(1, lanes))
    along_step_miles = max(12.0, total_route_miles / max(1, target_along_steps))
    along_step_meters = along_step_miles * METERS_PER_MILE
    dedupe_cell_deg = max(0.06, (along_step_miles * 0.45) / 69.0)

    seen_cells: set[tuple[int, int]] = set()
    grid_points: list[tuple[float, float]] = []

    def _add_point(lat: float, lng: float) -> None:
        cell = (round(lat / dedupe_cell_deg), round(lng / dedupe_cell_deg))
        if cell in seen_cells:
            return
        seen_cells.add(cell)
        grid_points.append((round(lat, 4), round(lng, 4)))

    for poly in route_polylines:
        if len(poly) < 2:
            continue
        accum_m = 0.0
        next_sample_m = 0.0

        for i in range(len(poly) - 1):
            lat1, lng1 = poly[i]
            lat2, lng2 = poly[i + 1]
            seg_m = haversine_meters(lat1, lng1, lat2, lng2)
            if seg_m <= 1.0:
                continue

            # Bearing vector in local tangent meters
            d_north = (lat2 - lat1) * 111320.0
            d_east = (lng2 - lng1) * 111320.0 * max(0.15, math.cos(math.radians((lat1 + lat2) / 2.0)))
            norm = math.hypot(d_north, d_east) or 1.0
            # Left-normal unit vector: (-d_east, d_north) / norm
            perp_north = -d_east / norm
            perp_east = d_north / norm

            while next_sample_m <= accum_m + seg_m:
                frac = max(0.0, min(1.0, (next_sample_m - accum_m) / seg_m))
                c_lat, c_lng = interpolate_geodesic(lat1, lng1, lat2, lng2, frac)
                for offset_mi in lateral_offsets_miles:
                    offset_m = offset_mi * METERS_PER_MILE
                    p_lat, p_lng = _offset_lat_lng(
                        c_lat,
                        c_lng,
                        north_meters=perp_north * offset_m,
                        east_meters=perp_east * offset_m,
                    )
                    _add_point(p_lat, p_lng)
                next_sample_m += along_step_meters
            accum_m += seg_m

        # Always include end area
        end_lat, end_lng = poly[-1]
        for offset_mi in (-half_width_miles * 0.5, 0.0, half_width_miles * 0.5):
            p_lat, p_lng = _offset_lat_lng(
                end_lat,
                end_lng,
                north_meters=0.0,
                east_meters=offset_mi * METERS_PER_MILE,
            )
            _add_point(p_lat, p_lng)

    # Uniformly thin if overlapping multi-route corridors exceeded budget
    if len(grid_points) > budget:
        stride = len(grid_points) / budget
        grid_points = [grid_points[int(i * stride)] for i in range(budget)]

    metadata = CorridorGridMetadata(
        corridor_half_width_miles=half_width_miles,
        along_step_miles=round(along_step_miles, 1),
        point_count=len(grid_points),
        max_budget=budget,
        available_points=0,
        coverage_percent=0.0,
    )
    return grid_points, metadata


class CorridorService:
    """Fetches and scores 0-48h corridor weather forecasts for heatmap visualization."""

    def __init__(self, weather_service: WeatherService | None = None) -> None:
        self._weather_service = weather_service or WeatherService()

    def build_corridor_forecast(
        self,
        route_polylines: list[tuple[tuple[float, float], ...]],
        *,
        load_weight_lb: float,
        reference_time_utc: datetime | None = None,
    ) -> CorridorForecastResult:
        ref_utc = (
            reference_time_utc.astimezone(UTC).replace(minute=0, second=0, microsecond=0)
            if reference_time_utc is not None
            else datetime.now(UTC).replace(minute=0, second=0, microsecond=0)
        )
        grid_lat_lng, base_meta = generate_corridor_grid(route_polylines)
        forecasts: dict[tuple[float, float], CoordinateForecast] = (
            self._weather_service.get_forecasts_for_coordinates(
                grid_lat_lng,
                forecast_days=4,  # Covers 96h >= 48h window across all UTC hours
            )
        )

        timestamps = tuple(
            ref_utc + timedelta(hours=h) for h in range(FORECAST_HORIZON_HOURS + 1)
        )

        available_point_flags = [
            bool(forecasts.get(pt) and forecasts[pt].available) for pt in grid_lat_lng
        ]
        available_count = sum(1 for flag in available_point_flags if flag)
        coverage_pct = (
            (available_count / len(grid_lat_lng)) * 100.0 if grid_lat_lng else 0.0
        )

        matrix: list[tuple[int, ...]] = []
        for ts in timestamps:
            row: list[int] = []
            for pt in grid_lat_lng:
                fc = forecasts.get(pt)
                matched = match_hourly_weather(fc, ts)
                assessment = evaluate_checkpoint_risk(
                    wind_speed_mph=matched.wind_speed_mph,
                    rain_in_per_hr=matched.rain_in_per_hr,
                    snow_in_per_hr=matched.snow_in_per_hr,
                    load_weight_lb=load_weight_lb,
                )
                row.append(int(assessment.final_risk) if assessment.final_risk is not None else -1)
            matrix.append(tuple(row))

        points_lng_lat = tuple((lng, lat) for lat, lng in grid_lat_lng)
        meta = CorridorGridMetadata(
            corridor_half_width_miles=base_meta.corridor_half_width_miles,
            along_step_miles=base_meta.along_step_miles,
            point_count=len(points_lng_lat),
            max_budget=base_meta.max_budget,
            available_points=available_count,
            coverage_percent=round(coverage_pct, 1),
        )
        return CorridorForecastResult(
            reference_time_utc=ref_utc,
            timestamps_utc=timestamps,
            points_lng_lat=points_lng_lat,
            hourly_risk_matrix=tuple(matrix),
            metadata=meta,
            provider_name=self._weather_service.provider_name,
        )
