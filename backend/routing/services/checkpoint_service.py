"""Route polyline checkpoint generation and segment/proportional ETA calculation."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import UTC, datetime, timedelta

from django.conf import settings

from routing.constants import METERS_PER_MILE
from routing.exceptions import InvalidRequestError
from routing.providers.base import NormalizedRoute, RouteSection
from routing.services.geo_utils import (
    deduplicate_consecutive_coords,
    haversine_meters,
    interpolate_geodesic,
)


@dataclass(frozen=True, slots=True)
class GeneratedCheckpoint:
    """Checkpoint placed along actual route polyline with reconciled distance and ETA."""

    id: str
    index: int
    latitude: float
    longitude: float
    distance_miles: float
    elapsed_seconds: float
    eta_utc: datetime


@dataclass(frozen=True, slots=True)
class CheckpointGenerationResult:
    """Ordered checkpoints plus metadata describing distance reconciliation and ETA basis."""

    checkpoints: tuple[GeneratedCheckpoint, ...]
    total_distance_miles: float
    total_duration_seconds: float
    eta_method: str  # "segment_spans" | "distance_proportional"
    geometry_distance_miles: float


def _build_section_profile(
    section: RouteSection,
    *,
    section_start_distance_meters: float,
    section_start_duration_seconds: float,
) -> tuple[list[tuple[float, float]], list[float], list[float], bool]:
    """Compute cumulative reconciled distance (meters) and cumulative duration (seconds) per vertex."""
    raw_coords = list(section.coordinates)
    if len(raw_coords) < 2:
        return [], [], [], False

    # Preserve raw vertex indices so provider span offsets always map 1:1 even across duplicate vertices
    raw_edge_geodesic_meters: list[float] = [
        haversine_meters(
            raw_coords[i][0],
            raw_coords[i][1],
            raw_coords[i + 1][0],
            raw_coords[i + 1][1],
        )
        for i in range(len(raw_coords) - 1)
    ]
    total_geom_meters = sum(raw_edge_geodesic_meters)
    if total_geom_meters <= 0.0:
        return [], [], [], False

    target_length_meters = (
        section.length_meters if section.length_meters > 0.0 else total_geom_meters
    )
    distance_scale = target_length_meters / total_geom_meters

    raw_cum_distances: list[float] = [section_start_distance_meters]
    for d in raw_edge_geodesic_meters:
        raw_cum_distances.append(raw_cum_distances[-1] + d * distance_scale)
    raw_cum_distances[-1] = section_start_distance_meters + target_length_meters

    n_edges = len(raw_edge_geodesic_meters)
    target_duration = max(0.0, section.duration_seconds)
    used_spans = False
    raw_cum_durations: list[float] = [section_start_duration_seconds]

    valid_spans = [s for s in section.spans if s.duration_seconds >= 0 and s.offset >= 0]
    if valid_spans and target_duration > 0:
        sorted_spans = sorted(valid_spans, key=lambda s: s.offset)
        edge_durations = [0.0] * n_edges
        for span_idx, span in enumerate(sorted_spans):
            start_v = min(span.offset, n_edges)
            end_v = (
                min(sorted_spans[span_idx + 1].offset, n_edges)
                if span_idx + 1 < len(sorted_spans)
                else n_edges
            )
            if end_v <= start_v:
                continue
            span_geom = sum(raw_edge_geodesic_meters[start_v:end_v])
            if span_geom > 0:
                for e_idx in range(start_v, end_v):
                    edge_durations[e_idx] = span.duration_seconds * (
                        raw_edge_geodesic_meters[e_idx] / span_geom
                    )
            else:
                per_edge = span.duration_seconds / (end_v - start_v)
                for e_idx in range(start_v, end_v):
                    edge_durations[e_idx] = per_edge

        sum_span_dur = sum(edge_durations)
        if sum_span_dur > 0:
            dur_scale = target_duration / sum_span_dur
            for d in edge_durations:
                raw_cum_durations.append(raw_cum_durations[-1] + d * dur_scale)
            raw_cum_durations[-1] = section_start_duration_seconds + target_duration
            used_spans = True

    if not used_spans:
        raw_cum_durations = [section_start_duration_seconds]
        for d in raw_edge_geodesic_meters:
            frac = d / total_geom_meters
            raw_cum_durations.append(raw_cum_durations[-1] + target_duration * frac)
        raw_cum_durations[-1] = section_start_duration_seconds + target_duration

    # Prune zero-length consecutive duplicates while retaining exact cumulative distance & duration
    coords: list[tuple[float, float]] = [raw_coords[0]]
    cum_distances: list[float] = [raw_cum_distances[0]]
    cum_durations: list[float] = [raw_cum_durations[0]]
    for idx in range(1, len(raw_coords)):
        if raw_edge_geodesic_meters[idx - 1] > 0.01 or idx == len(raw_coords) - 1:
            if (
                idx == len(raw_coords) - 1
                and len(coords) > 0
                and haversine_meters(coords[-1][0], coords[-1][1], raw_coords[idx][0], raw_coords[idx][1]) <= 0.01
            ):
                # Keep end totals on last distinct vertex
                cum_distances[-1] = raw_cum_distances[idx]
                cum_durations[-1] = raw_cum_durations[idx]
            else:
                coords.append(raw_coords[idx])
                cum_distances.append(raw_cum_distances[idx])
                cum_durations.append(raw_cum_durations[idx])

    if len(coords) < 2:
        coords = deduplicate_consecutive_coords(raw_coords)
        if len(coords) < 2:
            return [], [], [], False
        return coords, [raw_cum_distances[0], raw_cum_distances[-1]], [raw_cum_durations[0], raw_cum_durations[-1]], used_spans

    return coords, cum_distances, cum_durations, used_spans


def generate_route_checkpoints(
    route: NormalizedRoute,
    *,
    route_id: str,
    interval_miles: int,
    departure_at_utc: datetime,
) -> CheckpointGenerationResult:
    """Sample ordered checkpoints at `interval_miles` along actual route geometry."""
    if interval_miles <= 0:
        raise InvalidRequestError("Checkpoint interval must be positive.")

    dep_utc = departure_at_utc.astimezone(UTC)

    all_coords: list[tuple[float, float]] = []
    all_cum_dist_meters: list[float] = []
    all_cum_dur_seconds: list[float] = []
    raw_geom_meters = 0.0
    any_spans_used = False
    all_spans_used = True

    running_dist_m = 0.0
    running_dur_s = 0.0

    for section in route.sections:
        coords, cum_d, cum_t, used_spans = _build_section_profile(
            section,
            section_start_distance_meters=running_dist_m,
            section_start_duration_seconds=running_dur_s,
        )
        if not coords:
            continue

        for i in range(len(coords) - 1):
            raw_geom_meters += haversine_meters(
                coords[i][0], coords[i][1], coords[i + 1][0], coords[i + 1][1]
            )

        if not all_coords:
            all_coords.extend(coords)
            all_cum_dist_meters.extend(cum_d)
            all_cum_dur_seconds.extend(cum_t)
        else:
            # Avoid duplicating section boundary vertex while preserving monotonic profiles
            all_coords.extend(coords[1:])
            all_cum_dist_meters.extend(cum_d[1:])
            all_cum_dur_seconds.extend(cum_t[1:])

        running_dist_m = cum_d[-1]
        running_dur_s = cum_t[-1]
        if used_spans:
            any_spans_used = True
        else:
            all_spans_used = False

    if len(all_coords) < 2:
        raise InvalidRequestError("Route geometry does not contain enough coordinates.")

    # Reconcile total route distance and duration to provider totals if non-zero
    total_dist_meters = (
        route.total_length_meters if route.total_length_meters > 0 else running_dist_m
    )
    if running_dist_m > 0 and abs(total_dist_meters - running_dist_m) > 1e-3:
        dist_fix = total_dist_meters / running_dist_m
        all_cum_dist_meters = [d * dist_fix for d in all_cum_dist_meters]
        all_cum_dist_meters[-1] = total_dist_meters

    total_dur_seconds = (
        route.total_duration_seconds if route.total_duration_seconds > 0 else running_dur_s
    )
    if running_dur_s > 0 and abs(total_dur_seconds - running_dur_s) > 1e-3:
        dur_fix = total_dur_seconds / running_dur_s
        all_cum_dur_seconds = [t * dur_fix for t in all_cum_dur_seconds]
        all_cum_dur_seconds[-1] = total_dur_seconds

    total_miles = total_dist_meters / METERS_PER_MILE
    interval_meters = interval_miles * METERS_PER_MILE
    max_checkpoints = int(getattr(settings, "MAX_CHECKPOINT_COUNT", 400))

    # Build target distances along route in meters: 0, interval, 2*interval, ..., total_dist_meters
    # Merge/snap if final interval point is within 0.02 miles (~32m) of destination
    snap_tolerance_meters = 0.02 * METERS_PER_MILE
    targets_meters: list[float] = [0.0]
    next_target = interval_meters
    while next_target < total_dist_meters - snap_tolerance_meters:
        targets_meters.append(next_target)
        next_target += interval_meters
    targets_meters.append(total_dist_meters)

    if len(targets_meters) > max_checkpoints:
        raise InvalidRequestError(
            f"Route generates {len(targets_meters)} checkpoints at {interval_miles}-mile "
            f"intervals, exceeding the limit of {max_checkpoints}. Choose a larger interval."
        )

    checkpoints: list[GeneratedCheckpoint] = []
    seg_idx = 0
    n_vertices = len(all_coords)

    for cp_idx, target_m in enumerate(targets_meters):
        if cp_idx == 0:
            lat, lng = all_coords[0]
            elapsed_s = 0.0
        elif cp_idx == len(targets_meters) - 1:
            lat, lng = all_coords[-1]
            elapsed_s = total_dur_seconds
        else:
            while seg_idx < n_vertices - 2 and all_cum_dist_meters[seg_idx + 1] < target_m:
                seg_idx += 1
            d0 = all_cum_dist_meters[seg_idx]
            d1 = all_cum_dist_meters[seg_idx + 1]
            seg_len = d1 - d0
            frac = 0.0 if seg_len <= 0.0 else min(1.0, max(0.0, (target_m - d0) / seg_len))
            lat, lng = interpolate_geodesic(
                all_coords[seg_idx][0],
                all_coords[seg_idx][1],
                all_coords[seg_idx + 1][0],
                all_coords[seg_idx + 1][1],
                frac,
            )
            t0 = all_cum_dur_seconds[seg_idx]
            t1 = all_cum_dur_seconds[seg_idx + 1]
            elapsed_s = t0 + (t1 - t0) * frac

        eta = dep_utc + timedelta(seconds=elapsed_s)
        checkpoints.append(
            GeneratedCheckpoint(
                id=f"{route_id}-cp-{cp_idx + 1}",
                index=cp_idx + 1,
                latitude=round(lat, 6),
                longitude=round(lng, 6),
                distance_miles=target_m / METERS_PER_MILE,
                elapsed_seconds=elapsed_s,
                eta_utc=eta,
            )
        )

    eta_method = (
        "segment_spans"
        if (any_spans_used and all_spans_used)
        else "distance_proportional"
    )
    return CheckpointGenerationResult(
        checkpoints=tuple(checkpoints),
        total_distance_miles=total_miles,
        total_duration_seconds=total_dur_seconds,
        eta_method=eta_method,
        geometry_distance_miles=raw_geom_meters / METERS_PER_MILE,
    )
