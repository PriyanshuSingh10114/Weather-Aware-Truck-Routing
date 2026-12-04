"""End-to-end route analysis orchestration service."""

from __future__ import annotations

import time
import uuid
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Any

from django.conf import settings
from django.core.cache import cache

from routing.constants import RISK_COLORS, SAFETY_DISCLAIMER
from routing.engine.aggregation import (
    CheckpointRiskInput,
    RouteRiskSummary,
    aggregate_route_risk,
)
from routing.engine.recommendation import (
    RecommendationResult,
    RouteCandidateForRanking,
    recommend_route,
)
from routing.services.checkpoint_service import (
    CheckpointGenerationResult,
    GeneratedCheckpoint,
    generate_route_checkpoints,
)
from routing.services.geo_utils import (
    haversine_meters,
    interpolate_geodesic,
    simplify_polyline_rdp,
)
from routing.services.route_service import RouteService
from routing.services.weather_service import MatchedCheckpointWeather, WeatherService


@dataclass(frozen=True, slots=True)
class CachedAnalysisContext:
    """Lightweight route geometry context persisted in cache for independent corridor loading."""

    analysis_id: str
    route_polylines: tuple[tuple[tuple[float, float], ...], ...]
    load_weight_lb: float
    forecast_reference_time_utc: datetime
    created_at_utc: datetime


def _slice_polyline_for_checkpoints(
    coords_lat_lng: tuple[tuple[float, float], ...],
    checkpoints: tuple[GeneratedCheckpoint, ...],
    total_distance_miles: float,
) -> list[list[list[float]]]:
    """Slice route geometry into GeoJSON [lng, lat] segments matching consecutive checkpoints."""
    if len(checkpoints) < 2 or len(coords_lat_lng) < 2:
        return []

    # Build cumulative distance in miles along raw merged coordinates scaled to total_distance_miles
    raw_cum_m = [0.0]
    for i in range(len(coords_lat_lng) - 1):
        raw_cum_m.append(
            raw_cum_m[-1]
            + haversine_meters(
                coords_lat_lng[i][0],
                coords_lat_lng[i][1],
                coords_lat_lng[i + 1][0],
                coords_lat_lng[i + 1][1],
            )
        )
    total_raw_m = raw_cum_m[-1] or 1.0
    scale_to_miles = total_distance_miles / total_raw_m
    cum_miles = [d * scale_to_miles for d in raw_cum_m]

    segments_lng_lat: list[list[list[float]]] = []
    vertex_idx = 0
    n_verts = len(coords_lat_lng)

    for seg_i in range(len(checkpoints) - 1):
        cp_start = checkpoints[seg_i]
        cp_end = checkpoints[seg_i + 1]
        start_mi = cp_start.distance_miles
        end_mi = cp_end.distance_miles

        seg_pts: list[list[float]] = [[round(cp_start.longitude, 6), round(cp_start.latitude, 6)]]

        while vertex_idx < n_verts and cum_miles[vertex_idx] <= start_mi + 1e-6:
            vertex_idx += 1

        scan = vertex_idx
        while scan < n_verts and cum_miles[scan] < end_mi - 1e-6:
            v_lat, v_lng = coords_lat_lng[scan]
            seg_pts.append([round(v_lng, 6), round(v_lat, 6)])
            scan += 1
        vertex_idx = scan

        # Guard if end point wasn't appended cleanly
        end_pt = [round(cp_end.longitude, 6), round(cp_end.latitude, 6)]
        if seg_pts[-1] != end_pt:
            seg_pts.append(end_pt)

        # Downsample very dense single segments if needed
        if len(seg_pts) > 250:
            step = max(1, len(seg_pts) // 250)
            reduced = seg_pts[::step]
            if reduced[-1] != seg_pts[-1]:
                reduced.append(seg_pts[-1])
            seg_pts = reduced

        if len(seg_pts) < 2:
            mid_lat, mid_lng = interpolate_geodesic(
                cp_start.latitude, cp_start.longitude, cp_end.latitude, cp_end.longitude, 0.5
            )
            seg_pts.insert(1, [round(mid_lng, 6), round(mid_lat, 6)])

        segments_lng_lat.append(seg_pts)

    return segments_lng_lat


def analysis_cache_key(analysis_id: str) -> str:
    return f"analysis:ctx:v1:{analysis_id}"


class RouteAnalysisService:
    """Coordinates truck routing, checkpoint weather scoring, aggregation, and recommendation."""

    def __init__(
        self,
        *,
        route_service: RouteService | None = None,
        weather_service: WeatherService | None = None,
    ) -> None:
        self._route_service = route_service or RouteService()
        self._weather_service = weather_service or WeatherService()
        self._analysis_ttl = int(getattr(settings, "ANALYSIS_CACHE_TTL_SECONDS", 1800))

    def analyze_trip(
        self,
        *,
        origin: dict[str, Any],
        destination: dict[str, Any],
        departure_at: datetime,
        load_weight_lb: float,
        checkpoint_interval_miles: int,
    ) -> dict[str, Any]:
        started = time.perf_counter()
        dep_utc = departure_at.astimezone(UTC)

        prepared_routes, route_warnings = self._route_service.get_routes(
            origin_lat=float(origin["latitude"]),
            origin_lng=float(origin["longitude"]),
            destination_lat=float(destination["latitude"]),
            destination_lng=float(destination["longitude"]),
            departure_at_utc=dep_utc,
        )

        # Step 1: Generate checkpoints along each route
        cp_results: dict[str, CheckpointGenerationResult] = {}
        all_coords: list[tuple[float, float]] = []
        for route in prepared_routes:
            cp_res = generate_route_checkpoints(
                route.normalized_route,
                route_id=route.id,
                interval_miles=checkpoint_interval_miles,
                departure_at_utc=dep_utc,
            )
            cp_results[route.id] = cp_res
            for cp in cp_res.checkpoints:
                all_coords.append((cp.latitude, cp.longitude))

        # Step 2: Determine forecast horizon days needed to cover max ETA
        max_eta_utc = max(
            (cp.eta_utc for res in cp_results.values() for cp in res.checkpoints),
            default=dep_utc,
        )
        now_utc = datetime.now(UTC)
        days_ahead = max(3, int(((max_eta_utc - now_utc).total_seconds() / 86400.0) + 2))
        forecast_days = min(16, days_ahead)

        # Step 3: Batch-fetch deduplicated forecasts across all route checkpoints
        forecasts = self._weather_service.get_forecasts_for_coordinates(
            all_coords,
            forecast_days=forecast_days,
        )

        # Step 4: Score checkpoints, aggregate summaries, and slice map segments
        evaluated_routes: list[dict[str, Any]] = []
        ranking_inputs: list[RouteCandidateForRanking] = []
        forecast_ref_times: list[datetime] = []
        overall_warnings = list(route_warnings)

        for route in prepared_routes:
            cp_res = cp_results[route.id]
            checkpoint_payloads: list[dict[str, Any]] = []
            agg_inputs: list[CheckpointRiskInput] = []

            for cp in cp_res.checkpoints:
                fc = forecasts.get((cp.latitude, cp.longitude))
                if fc is not None:
                    forecast_ref_times.append(fc.reference_time_utc)

                matched: MatchedCheckpointWeather
                matched, assessment = self._weather_service.evaluate_checkpoint(
                    fc,
                    eta_utc=cp.eta_utc,
                    load_weight_lb=load_weight_lb,
                )

                final_slug = (
                    assessment.final_risk.slug if assessment.final_risk is not None else "unknown"
                )
                final_label = (
                    assessment.final_risk.label if assessment.final_risk is not None else "Unknown"
                )

                agg_inputs.append(
                    CheckpointRiskInput(
                        id=cp.id,
                        index=cp.index,
                        latitude=cp.latitude,
                        longitude=cp.longitude,
                        distance_miles=cp.distance_miles,
                        eta_utc=cp.eta_utc,
                        final_risk=assessment.final_risk,
                    )
                )

                checkpoint_payloads.append(
                    {
                        "id": cp.id,
                        "index": cp.index,
                        "latitude": cp.latitude,
                        "longitude": cp.longitude,
                        "distance_miles": round(cp.distance_miles, 2),
                        "elapsed_seconds": round(cp.elapsed_seconds, 1),
                        "eta_utc": cp.eta_utc.isoformat(),
                        "weather": {
                            "wind_speed_mph": (
                                round(matched.wind_speed_mph, 2)
                                if matched.wind_speed_mph is not None
                                else None
                            ),
                            "rain_in_per_hr": (
                                round(matched.rain_in_per_hr, 3)
                                if matched.rain_in_per_hr is not None
                                else None
                            ),
                            "snow_in_per_hr": (
                                round(matched.snow_in_per_hr, 3)
                                if matched.snow_in_per_hr is not None
                                else None
                            ),
                            "wind_gust_mph": (
                                round(matched.wind_gust_mph, 2)
                                if matched.wind_gust_mph is not None
                                else None
                            ),
                            "temperature_f": (
                                round(matched.temperature_f, 1)
                                if matched.temperature_f is not None
                                else None
                            ),
                            "weather_code": matched.weather_code,
                            "wind_forecast_time_utc": (
                                matched.wind_forecast_time_utc.isoformat()
                                if matched.wind_forecast_time_utc
                                else None
                            ),
                            "precip_forecast_time_utc": (
                                matched.precip_forecast_time_utc.isoformat()
                                if matched.precip_forecast_time_utc
                                else None
                            ),
                            "available": matched.forecast_available,
                        },
                        "risk": {
                            "wind": assessment.wind_risk.slug if assessment.wind_risk is not None else "unknown",
                            "load_adjusted_wind": (
                                assessment.load_adjusted_wind_risk.slug
                                if assessment.load_adjusted_wind_risk is not None
                                else "unknown"
                            ),
                            "rain": assessment.rain_risk.slug if assessment.rain_risk is not None else "unknown",
                            "snow": assessment.snow_risk.slug if assessment.snow_risk is not None else "unknown",
                            "final": final_slug,
                            "final_label": final_label,
                            "score": int(assessment.final_risk) if assessment.final_risk is not None else None,
                            "color": RISK_COLORS[final_slug],
                            "load_escalated": assessment.load_escalated,
                            "is_unknown": assessment.is_unknown,
                            "explanation": assessment.explanation,
                        },
                    }
                )

            summary: RouteRiskSummary = aggregate_route_risk(
                agg_inputs,
                total_distance_miles=cp_res.total_distance_miles,
            )

            seg_geometries = _slice_polyline_for_checkpoints(
                route.merged_coordinates,
                cp_res.checkpoints,
                cp_res.total_distance_miles,
            )
            segment_payloads: list[dict[str, Any]] = []
            for seg, geom in zip(summary.segments, seg_geometries, strict=True):
                segment_payloads.append(
                    {
                        "start_checkpoint_id": seg.start_checkpoint_id,
                        "end_checkpoint_id": seg.end_checkpoint_id,
                        "start_distance_miles": round(seg.start_distance_miles, 2),
                        "end_distance_miles": round(seg.end_distance_miles, 2),
                        "distance_miles": round(seg.distance_miles, 2),
                        "risk": seg.risk_slug,
                        "risk_label": seg.risk_label,
                        "color": seg.color,
                        "coordinates": geom,  # GeoJSON [lng, lat]
                    }
                )

            simplified_coords = simplify_polyline_rdp(list(route.merged_coordinates), max_points=1200)
            geojson_coords = [[round(lng, 6), round(lat, 6)] for lat, lng in simplified_coords]
            dest_eta_utc = cp_res.checkpoints[-1].eta_utc

            if not summary.is_complete_coverage:
                overall_warnings.append(
                    f"{route.name} has partial weather forecast coverage "
                    f"({summary.coverage_percent:.0f}% of route miles verified) and is excluded "
                    "from verified safe recommendations."
                )

            ranking_inputs.append(
                RouteCandidateForRanking(
                    id=route.id,
                    name=route.name,
                    duration_seconds=cp_res.total_duration_seconds,
                    distance_miles=cp_res.total_distance_miles,
                    summary=summary,
                )
            )

            evaluated_routes.append(
                {
                    "id": route.id,
                    "name": route.name,
                    "color": route.color,
                    "strategy": route.normalized_route.strategy,
                    "notices": list(route.normalized_route.notices),
                    "distance_miles": round(cp_res.total_distance_miles, 2),
                    "geometry_distance_miles": round(cp_res.geometry_distance_miles, 2),
                    "duration_seconds": round(cp_res.total_duration_seconds, 1),
                    "destination_eta_utc": dest_eta_utc.isoformat(),
                    "eta_method": cp_res.eta_method,
                    "geometry": {
                        "type": "LineString",
                        "coordinates": geojson_coords,
                    },
                    "risk_segments": segment_payloads,
                    "checkpoints": checkpoint_payloads,
                    "summary": {
                        "low_miles": round(summary.low_miles, 2),
                        "moderate_miles": round(summary.moderate_miles, 2),
                        "high_miles": round(summary.high_miles, 2),
                        "severe_miles": round(summary.severe_miles, 2),
                        "no_travel_miles": round(summary.no_travel_miles, 2),
                        "unknown_miles": round(summary.unknown_miles, 2),
                        "total_distance_miles": round(summary.total_distance_miles, 2),
                        "known_distance_miles": round(summary.known_distance_miles, 2),
                        "average_risk": (
                            round(summary.average_risk, 4)
                            if summary.average_risk is not None
                            else None
                        ),
                        "average_risk_is_partial": summary.average_risk_is_partial,
                        "max_checkpoint_risk": (
                            summary.max_checkpoint_risk.slug
                            if summary.max_checkpoint_risk is not None
                            else "unknown"
                        ),
                        "max_checkpoint_risk_label": (
                            summary.max_checkpoint_risk.label
                            if summary.max_checkpoint_risk is not None
                            else "Unknown"
                        ),
                        "has_no_travel": summary.has_no_travel,
                        "total_checkpoints": summary.total_checkpoints,
                        "known_checkpoints": summary.known_checkpoints,
                        "coverage_percent": round(summary.coverage_percent, 1),
                        "is_complete_coverage": summary.is_complete_coverage,
                    },
                }
            )

        rec: RecommendationResult = recommend_route(ranking_inputs)
        fastest_route = next(
            (r for r in evaluated_routes if r["id"] == rec.fastest_route_id),
            None,
        )
        fastest_duration = fastest_route["duration_seconds"] if fastest_route else 0.0

        for r in evaluated_routes:
            r["is_recommended"] = r["id"] == rec.recommended_route_id
            r["is_fastest"] = r["id"] == rec.fastest_route_id
            r["duration_delta_vs_fastest_seconds"] = round(
                r["duration_seconds"] - fastest_duration, 1
            )
            if r["summary"]["has_no_travel"]:
                r["status_badge"] = "No Travel"
            elif r["is_recommended"]:
                r["status_badge"] = "Recommended"
            elif r["is_fastest"]:
                r["status_badge"] = "Fastest"
            elif not r["summary"]["is_complete_coverage"]:
                r["status_badge"] = "Incomplete Forecast"
            else:
                r["status_badge"] = "Alternative"

        # Sort routes cleanly: recommended first (if any), then fastest/route order
        evaluated_routes.sort(
            key=lambda r: (
                0 if r["is_recommended"] else 1,
                1 if r["summary"]["has_no_travel"] else 0,
                r["duration_seconds"],
            )
        )

        analysis_id = str(uuid.uuid4())
        ref_time = (
            min(forecast_ref_times)
            if forecast_ref_times
            else now_utc.replace(minute=0, second=0, microsecond=0)
        )

        # Persist lightweight context for independent /weather/corridor/ loading
        ctx = CachedAnalysisContext(
            analysis_id=analysis_id,
            route_polylines=tuple(r.merged_coordinates for r in prepared_routes),
            load_weight_lb=load_weight_lb,
            forecast_reference_time_utc=ref_time,
            created_at_utc=now_utc,
        )
        cache.set(analysis_cache_key(analysis_id), ctx, timeout=self._analysis_ttl)

        complete_routes_count = sum(
            1 for r in evaluated_routes if r["summary"]["is_complete_coverage"]
        )
        elapsed_ms = round((time.perf_counter() - started) * 1000.0, 1)

        return {
            "analysis_id": analysis_id,
            "origin": {
                "label": origin["label"],
                "latitude": float(origin["latitude"]),
                "longitude": float(origin["longitude"]),
                "timezone": origin.get("timezone"),
            },
            "destination": {
                "label": destination["label"],
                "latitude": float(destination["latitude"]),
                "longitude": float(destination["longitude"]),
                "timezone": destination.get("timezone"),
            },
            "departure_at_input": departure_at.isoformat(),
            "departure_at_utc": dep_utc.isoformat(),
            "load_weight_lb": load_weight_lb,
            "checkpoint_interval_miles": checkpoint_interval_miles,
            "routes_requested": 3,
            "routes_returned": len(evaluated_routes),
            "routes": evaluated_routes,
            "recommendation": {
                "recommended_route_id": rec.recommended_route_id,
                "fastest_route_id": rec.fastest_route_id,
                "status": rec.status,
                "explanation": rec.explanation,
                "advisory_action": rec.advisory_action,
                "ranked_route_ids": list(rec.ranked_route_ids),
            },
            "forecast_coverage": {
                "routes_with_complete_coverage": complete_routes_count,
                "total_routes": len(evaluated_routes),
                "all_complete": complete_routes_count == len(evaluated_routes),
            },
            "warnings": list(dict.fromkeys(overall_warnings)),
            "forecast_reference_time_utc": ref_time.isoformat(),
            "data_freshness": {
                "generated_at_utc": now_utc.isoformat(),
                "analysis_latency_ms": elapsed_ms,
                "weather_cache_ttl_seconds": int(
                    getattr(settings, "WEATHER_CACHE_TTL_SECONDS", 900)
                ),
            },
            "attribution": {
                "routing": self._route_service.provider_name,
                "weather": self._weather_service.provider_name,
                "truck_configuration_note": (
                    f"{self._route_service.provider_name} commercial truck routing applied. "
                    "Entered load weight represents cargo weight for weather wind-load risk "
                    "escalation and does not certify legal gross vehicle weight or bridge permit compliance."
                ),
            },
            "disclaimer": SAFETY_DISCLAIMER,
        }
