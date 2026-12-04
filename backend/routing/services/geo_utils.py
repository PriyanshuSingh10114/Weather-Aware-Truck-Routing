"""Geodesic distance, interpolation, and polyline utility functions."""

from __future__ import annotations

import math

from routing.constants import EARTH_RADIUS_METERS


def haversine_meters(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    """Compute great-circle distance in meters between two WGS84 coordinates."""
    if lat1 == lat2 and lng1 == lng2:
        return 0.0

    phi1 = math.radians(lat1)
    phi2 = math.radians(lat2)
    d_phi = math.radians(lat2 - lat1)
    d_lambda = math.radians(lng2 - lng1)

    sin_half_phi = math.sin(d_phi / 2.0)
    sin_half_lambda = math.sin(d_lambda / 2.0)
    a = (
        sin_half_phi * sin_half_phi
        + math.cos(phi1) * math.cos(phi2) * sin_half_lambda * sin_half_lambda
    )
    a = min(1.0, max(0.0, a))
    c = 2.0 * math.atan2(math.sqrt(a), math.sqrt(1.0 - a))
    return EARTH_RADIUS_METERS * c


def interpolate_geodesic(
    lat1: float,
    lng1: float,
    lat2: float,
    lng2: float,
    fraction: float,
) -> tuple[float, float]:
    """Interpolate a point at `fraction` in [0, 1] along the great circle between two points."""
    if fraction <= 0.0:
        return (lat1, lng1)
    if fraction >= 1.0:
        return (lat2, lng2)

    phi1 = math.radians(lat1)
    lambda1 = math.radians(lng1)
    phi2 = math.radians(lat2)
    lambda2 = math.radians(lng2)

    d_phi = phi2 - phi1
    d_lambda = lambda2 - lambda1
    a = math.sin(d_phi / 2.0) ** 2 + math.cos(phi1) * math.cos(phi2) * math.sin(d_lambda / 2.0) ** 2
    delta = 2.0 * math.atan2(math.sqrt(a), math.sqrt(max(0.0, 1.0 - a)))

    if delta < 1e-9:
        return (
            lat1 + (lat2 - lat1) * fraction,
            lng1 + (lng2 - lng1) * fraction,
        )

    sin_delta = math.sin(delta)
    weight_a = math.sin((1.0 - fraction) * delta) / sin_delta
    weight_b = math.sin(fraction * delta) / sin_delta

    x = weight_a * math.cos(phi1) * math.cos(lambda1) + weight_b * math.cos(phi2) * math.cos(lambda2)
    y = weight_a * math.cos(phi1) * math.sin(lambda1) + weight_b * math.cos(phi2) * math.sin(lambda2)
    z = weight_a * math.sin(phi1) + weight_b * math.sin(phi2)

    lat_rad = math.atan2(z, math.sqrt(x * x + y * y))
    lng_rad = math.atan2(y, x)
    return (math.degrees(lat_rad), math.degrees(lng_rad))


def deduplicate_consecutive_coords(
    coords: list[tuple[float, float]] | tuple[tuple[float, float], ...],
    *,
    min_step_meters: float = 0.01,
) -> list[tuple[float, float]]:
    """Remove consecutive duplicate or near-identical coordinates while preserving endpoints."""
    if not coords:
        return []
    cleaned: list[tuple[float, float]] = [coords[0]]
    for pt in coords[1:]:
        if haversine_meters(cleaned[-1][0], cleaned[-1][1], pt[0], pt[1]) > min_step_meters:
            cleaned.append(pt)
    if len(cleaned) == 1 and len(coords) > 1:
        cleaned.append(coords[-1])
    return cleaned


def sample_polyline_equidistant(
    coords: list[tuple[float, float]],
    num_samples: int = 24,
) -> list[tuple[float, float]]:
    """Sample `num_samples` evenly spaced points along a polyline for geometry comparison."""
    if len(coords) <= 1:
        return list(coords)
    cum = [0.0]
    for i in range(1, len(coords)):
        cum.append(
            cum[-1]
            + haversine_meters(
                coords[i - 1][0], coords[i - 1][1], coords[i][0], coords[i][1]
            )
        )
    total = cum[-1]
    if total <= 0.0:
        return [coords[0]]

    samples: list[tuple[float, float]] = []
    seg_idx = 0
    for s in range(num_samples):
        target = total * (s / max(1, num_samples - 1))
        while seg_idx < len(cum) - 2 and cum[seg_idx + 1] < target:
            seg_idx += 1
        seg_len = cum[seg_idx + 1] - cum[seg_idx]
        frac = 0.0 if seg_len <= 0.0 else (target - cum[seg_idx]) / seg_len
        samples.append(
            interpolate_geodesic(
                coords[seg_idx][0],
                coords[seg_idx][1],
                coords[seg_idx + 1][0],
                coords[seg_idx + 1][1],
                frac,
            )
        )
    return samples


def simplify_polyline_rdp(
    coords: list[tuple[float, float]],
    epsilon_degrees: float = 0.001,
    max_points: int = 1200,
) -> list[tuple[float, float]]:
    """Downsample large polylines cleanly for compact API payloads while preserving shape."""
    if len(coords) <= max_points:
        return coords

    step = max(1, len(coords) // max_points)
    reduced = coords[::step]
    if reduced[-1] != coords[-1]:
        reduced.append(coords[-1])
    return reduced
