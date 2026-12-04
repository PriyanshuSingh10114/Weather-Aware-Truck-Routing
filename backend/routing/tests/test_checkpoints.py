"""Unit tests for route polyline checkpoint generation and ETA calculation."""

from datetime import UTC, datetime, timedelta, timezone

from routing.constants import METERS_PER_MILE
from routing.providers.base import NormalizedRoute, RouteSection, RouteSpan
from routing.services.checkpoint_service import generate_route_checkpoints
from routing.services.geo_utils import haversine_meters


def _make_straight_corridor_route(
    total_miles: float,
    total_duration_seconds: float,
    *,
    with_spans: bool = False,
    duplicate_mid_vertex: bool = False,
    multi_section: bool = False,
) -> NormalizedRoute:
    # Build points along ~41.8781 N heading east
    lat = 41.8781
    lng_start = -87.6298
    # Approximate deg longitude per mile at 41.88 deg N
    miles_per_deg_lng = (
        haversine_meters(lat, lng_start, lat, lng_start + 1.0) / METERS_PER_MILE
    )
    lng_end = lng_start + (total_miles / miles_per_deg_lng)
    mid_lng = (lng_start + lng_end) / 2.0

    total_m = total_miles * METERS_PER_MILE

    if multi_section:
        sec1 = RouteSection(
            index=0,
            coordinates=((lat, lng_start), (lat + 0.15, mid_lng)),
            length_meters=total_m * 0.4,
            duration_seconds=total_duration_seconds * 0.5,
        )
        sec2 = RouteSection(
            index=1,
            coordinates=((lat + 0.15, mid_lng), (lat, lng_end)),
            length_meters=total_m * 0.6,
            duration_seconds=total_duration_seconds * 0.5,
        )
        return NormalizedRoute(
            provider_route_id="multi-sec",
            strategy="primary",
            sections=(sec1, sec2),
            total_length_meters=total_m,
            total_duration_seconds=total_duration_seconds,
        )

    coords: list[tuple[float, float]] = [
        (lat, lng_start),
        (lat + 0.25, mid_lng),
    ]
    if duplicate_mid_vertex:
        coords.append((lat + 0.25, mid_lng))
    coords.append((lat, lng_end))

    spans: tuple[RouteSpan, ...] = ()
    if with_spans:
        # First half slower (70% of duration), second half faster (30% of duration)
        spans = (
            RouteSpan(offset=0, length_meters=total_m / 2.0, duration_seconds=total_duration_seconds * 0.7),
            RouteSpan(offset=1, length_meters=total_m / 2.0, duration_seconds=total_duration_seconds * 0.3),
        )

    section = RouteSection(
        index=0,
        coordinates=tuple(coords),
        length_meters=total_m,
        duration_seconds=total_duration_seconds,
        spans=spans,
    )
    return NormalizedRoute(
        provider_route_id="test-route",
        strategy="primary",
        sections=(section,),
        total_length_meters=total_m,
        total_duration_seconds=total_duration_seconds,
    )


def test_route_shorter_than_sampling_interval() -> None:
    dep = datetime(2026, 12, 5, 8, 0, tzinfo=timezone(timedelta(hours=-6)))
    route = _make_straight_corridor_route(total_miles=12.4, total_duration_seconds=1200.0)
    res = generate_route_checkpoints(
        route,
        route_id="route-a",
        interval_miles=25,
        departure_at_utc=dep,
    )
    assert len(res.checkpoints) == 2
    assert res.checkpoints[0].distance_miles == 0.0
    assert abs(res.checkpoints[-1].distance_miles - 12.4) < 1e-6
    assert res.checkpoints[0].eta_utc == dep.astimezone(UTC)
    assert res.checkpoints[-1].eta_utc == dep.astimezone(UTC) + timedelta(seconds=1200)


def test_exact_multiple_avoids_duplicate_destination() -> None:
    dep = datetime(2026, 12, 5, 14, 0, tzinfo=UTC)
    route = _make_straight_corridor_route(total_miles=75.0, total_duration_seconds=4500.0)
    res = generate_route_checkpoints(
        route,
        route_id="route-a",
        interval_miles=25,
        departure_at_utc=dep,
    )
    distances = [round(cp.distance_miles, 4) for cp in res.checkpoints]
    assert distances == [0.0, 25.0, 50.0, 75.0]


def test_final_partial_interval_and_curved_polyline_interpolation() -> None:
    dep = datetime(2026, 12, 5, 14, 0, tzinfo=UTC)
    route = _make_straight_corridor_route(total_miles=63.5, total_duration_seconds=3600.0)
    res = generate_route_checkpoints(
        route,
        route_id="route-a",
        interval_miles=25,
        departure_at_utc=dep,
    )
    distances = [round(cp.distance_miles, 2) for cp in res.checkpoints]
    assert distances == [0.0, 25.0, 50.0, 63.5]
    # Curved route goes north to 42.1281 at midpoint, so intermediate checkpoints lie north of origin lat
    assert res.checkpoints[1].latitude > 41.95
    # Monotonic ETAs and exact destination ETA
    for i in range(len(res.checkpoints) - 1):
        assert res.checkpoints[i].eta_utc < res.checkpoints[i + 1].eta_utc
    assert res.checkpoints[-1].eta_utc == dep + timedelta(seconds=3600)


def test_segment_spans_eta_differs_from_proportional() -> None:
    dep = datetime(2026, 12, 5, 14, 0, tzinfo=UTC)
    route = _make_straight_corridor_route(
        total_miles=100.0,
        total_duration_seconds=10000.0,
        with_spans=True,
    )
    res = generate_route_checkpoints(
        route,
        route_id="route-a",
        interval_miles=50,
        departure_at_utc=dep,
    )
    assert res.eta_method == "segment_spans"
    # Midpoint at 50 miles completes first span (70% of duration = 7000s, not 5000s)
    assert abs(res.checkpoints[1].elapsed_seconds - 7000.0) < 10.0
    assert res.checkpoints[-1].elapsed_seconds == 10000.0


def test_multi_section_and_duplicate_coordinates() -> None:
    dep = datetime(2026, 12, 5, 14, 0, tzinfo=UTC)
    dup_route = _make_straight_corridor_route(
        total_miles=60.0,
        total_duration_seconds=3600.0,
        duplicate_mid_vertex=True,
    )
    dup_res = generate_route_checkpoints(
        dup_route,
        route_id="route-a",
        interval_miles=25,
        departure_at_utc=dep,
    )
    assert [round(c.distance_miles, 2) for c in dup_res.checkpoints] == [0.0, 25.0, 50.0, 60.0]

    multi_route = _make_straight_corridor_route(
        total_miles=100.0,
        total_duration_seconds=6000.0,
        multi_section=True,
    )
    multi_res = generate_route_checkpoints(
        multi_route,
        route_id="route-b",
        interval_miles=25,
        departure_at_utc=dep,
    )
    assert [round(c.distance_miles, 2) for c in multi_res.checkpoints] == [0.0, 25.0, 50.0, 75.0, 100.0]
    assert multi_res.checkpoints[-1].eta_utc == dep + timedelta(seconds=6000)


def test_segment_spans_preserved_with_duplicate_vertices() -> None:
    dep = datetime(2026, 12, 5, 14, 0, tzinfo=UTC)
    total_m = 100.0 * METERS_PER_MILE
    # Duplicate vertex at index 1->2; span 1 starts at offset=2 (midpoint)
    section = RouteSection(
        index=0,
        coordinates=((41.8781, -87.6298), (41.8781, -86.66), (41.8781, -86.66), (41.8781, -85.69)),
        length_meters=total_m,
        duration_seconds=10000.0,
        spans=(
            RouteSpan(offset=0, length_meters=total_m / 2.0, duration_seconds=7000.0),
            RouteSpan(offset=2, length_meters=total_m / 2.0, duration_seconds=3000.0),
        ),
    )
    route = NormalizedRoute(
        provider_route_id="dup-span",
        strategy="primary",
        sections=(section,),
        total_length_meters=total_m,
        total_duration_seconds=10000.0,
    )
    res = generate_route_checkpoints(route, route_id="route-a", interval_miles=50, departure_at_utc=dep)
    assert res.eta_method == "segment_spans"
    assert abs(res.checkpoints[1].elapsed_seconds - 7000.0) < 10.0
