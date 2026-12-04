"""Route fetching, geometry normalization, and deduplication service."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime

from django.conf import settings

from routing.constants import (
    MAX_ALTERNATIVE_ROUTES,
    METERS_PER_MILE,
    ROUTE_COLORS,
    ROUTE_LABELS,
)
from routing.exceptions import RouteDistanceExceededError
from routing.providers.base import NormalizedRoute, RoutingProvider
from routing.providers.factory import get_routing_provider
from routing.services.geo_utils import (
    deduplicate_consecutive_coords,
    haversine_meters,
    sample_polyline_equidistant,
)


@dataclass(frozen=True, slots=True)
class PreparedRoute:
    """Deduplicated truck route with stable UI identity."""

    id: str
    name: str
    color: str
    normalized_route: NormalizedRoute
    merged_coordinates: tuple[tuple[float, float], ...]  # (lat, lng)
    distance_miles: float
    duration_seconds: float


def _are_routes_equivalent(
    route_a: NormalizedRoute,
    coords_a: list[tuple[float, float]],
    route_b: NormalizedRoute,
    coords_b: list[tuple[float, float]],
) -> bool:
    """Determine if two provider routes represent essentially the same road corridor."""
    len_a = max(1.0, route_a.total_length_meters)
    len_b = max(1.0, route_b.total_length_meters)
    if abs(len_a - len_b) / max(len_a, len_b) > 0.03:
        return False

    samples_a = sample_polyline_equidistant(coords_a, num_samples=20)
    samples_b = sample_polyline_equidistant(coords_b, num_samples=20)
    if len(samples_a) != len(samples_b) or not samples_a:
        return False

    distances = [
        haversine_meters(pa[0], pa[1], pb[0], pb[1])
        for pa, pb in zip(samples_a, samples_b, strict=True)
    ]
    avg_dist = sum(distances) / len(distances)
    max_dist = max(distances)
    return avg_dist < 180.0 and max_dist < 600.0


def _merge_section_coordinates(route: NormalizedRoute) -> list[tuple[float, float]]:
    merged: list[tuple[float, float]] = []
    for section in route.sections:
        merged.extend(section.coordinates)
    return deduplicate_consecutive_coords(merged)


class RouteService:
    """Orchestrates truck route discovery, deduplication, and distance guardrails."""

    def __init__(self, provider: RoutingProvider | None = None) -> None:
        self._provider = provider or get_routing_provider()
        self._max_distance_miles = float(getattr(settings, "MAX_ROUTE_DISTANCE_MILES", 3500.0))

    @property
    def provider_name(self) -> str:
        return self._provider.provider_name

    def get_routes(
        self,
        *,
        origin_lat: float,
        origin_lng: float,
        destination_lat: float,
        destination_lng: float,
        departure_at_utc: datetime,
        max_routes: int = MAX_ALTERNATIVE_ROUTES,
    ) -> tuple[list[PreparedRoute], list[str]]:
        """Fetch, deduplicate, and return up to `max_routes` truck routes plus advisories."""
        raw_routes = self._provider.fetch_truck_routes(
            origin_lat=origin_lat,
            origin_lng=origin_lng,
            destination_lat=destination_lat,
            destination_lng=destination_lng,
            departure_at_utc=departure_at_utc,
            max_routes=max_routes,
        )

        unique_candidates: list[tuple[NormalizedRoute, list[tuple[float, float]]]] = []
        for candidate in raw_routes:
            coords = _merge_section_coordinates(candidate)
            if len(coords) < 2:
                continue
            if any(
                _are_routes_equivalent(existing_route, existing_coords, candidate, coords)
                for existing_route, existing_coords in unique_candidates
            ):
                continue
            unique_candidates.append((candidate, coords))
            if len(unique_candidates) >= max_routes:
                break

        prepared: list[PreparedRoute] = []
        warnings: list[str] = []

        for idx, (norm_route, coords) in enumerate(unique_candidates):
            dist_miles = norm_route.total_length_meters / METERS_PER_MILE
            if dist_miles <= 0:
                continue
            if dist_miles > self._max_distance_miles:
                raise RouteDistanceExceededError(
                    f"Route distance ({dist_miles:,.0f} mi) exceeds the maximum supported "
                    f"limit of {self._max_distance_miles:,.0f} miles."
                )

            label = ROUTE_LABELS[idx] if idx < len(ROUTE_LABELS) else f"Route {idx + 1}"
            color = ROUTE_COLORS[idx] if idx < len(ROUTE_COLORS) else "#475569"
            route_id = f"route-{chr(97 + idx)}"
            prepared.append(
                PreparedRoute(
                    id=route_id,
                    name=label,
                    color=color,
                    normalized_route=norm_route,
                    merged_coordinates=tuple(coords),
                    distance_miles=dist_miles,
                    duration_seconds=norm_route.total_duration_seconds,
                )
            )

        if 0 < len(prepared) < max_routes:
            warnings.append(
                f"Routing provider returned {len(prepared)} distinct truck-compatible "
                f"route{'s' if len(prepared) != 1 else ''} for this corridor "
                f"(up to {max_routes} requested). No synthetic alternatives were generated."
            )

        return prepared, warnings
