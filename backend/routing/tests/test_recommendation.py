"""Unit tests for deterministic lexicographical route recommendation."""

from routing.engine.aggregation import RouteRiskSummary
from routing.engine.recommendation import RouteCandidateForRanking, recommend_route
from routing.engine.risk_engine import RiskLevel


def _summary(
    *,
    severe: float = 0.0,
    high: float = 0.0,
    no_travel: float = 0.0,
    unknown: float = 0.0,
    avg_risk: float | None = 0.5,
    total_miles: float = 100.0,
) -> RouteRiskSummary:
    return RouteRiskSummary(
        low_miles=max(0.0, total_miles - severe - high - no_travel - unknown),
        moderate_miles=0.0,
        high_miles=high,
        severe_miles=severe,
        no_travel_miles=no_travel,
        unknown_miles=unknown,
        total_distance_miles=total_miles,
        known_distance_miles=total_miles - unknown,
        average_risk=avg_risk,
        average_risk_is_partial=(unknown > 0),
        max_checkpoint_risk=RiskLevel.NO_TRAVEL if no_travel > 0 else RiskLevel.LOW,
        has_no_travel=(no_travel > 0),
        total_checkpoints=5,
        known_checkpoints=5 if unknown == 0 else 3,
        coverage_percent=100.0 if unknown == 0 else 60.0,
        is_complete_coverage=(unknown == 0),
        segments=(),
    )


def test_fewer_severe_miles_wins_despite_longer_duration() -> None:
    fast = RouteCandidateForRanking("route-a", "Route A", 3600, 100, _summary(severe=32.0, avg_risk=1.2))
    safer = RouteCandidateForRanking("route-b", "Route B", 4680, 115, _summary(severe=0.0, high=25.0, avg_risk=1.5))
    res = recommend_route([fast, safer])
    assert res.recommended_route_id == "route-b"
    assert res.fastest_route_id == "route-a"
    assert "32.0 miles" in res.explanation
    assert "18 minutes" in res.explanation


def test_high_miles_breaks_severe_tie() -> None:
    a = RouteCandidateForRanking("route-a", "Route A", 3600, 100, _summary(severe=0.0, high=20.0, avg_risk=0.6))
    b = RouteCandidateForRanking("route-b", "Route B", 4200, 105, _summary(severe=0.0, high=5.0, avg_risk=1.1))
    res = recommend_route([a, b])
    assert res.recommended_route_id == "route-b"


def test_average_risk_breaks_severe_and_high_tie() -> None:
    a = RouteCandidateForRanking("route-a", "Route A", 3600, 100, _summary(severe=0.0, high=10.0, avg_risk=0.9))
    b = RouteCandidateForRanking("route-b", "Route B", 4200, 105, _summary(severe=0.0, high=10.0, avg_risk=0.4))
    res = recommend_route([a, b])
    assert res.recommended_route_id == "route-b"


def test_duration_breaks_remaining_ties() -> None:
    a = RouteCandidateForRanking("route-a", "Route A", 4500, 100, _summary(severe=0.0, high=10.0, avg_risk=0.5))
    b = RouteCandidateForRanking("route-b", "Route B", 4100, 102, _summary(severe=0.0, high=10.0, avg_risk=0.5))
    res = recommend_route([a, b])
    assert res.recommended_route_id == "route-b"


def test_exact_tie_is_deterministic() -> None:
    b = RouteCandidateForRanking("route-b", "Route B", 4000, 100, _summary(severe=0.0, high=0.0, avg_risk=0.5))
    a = RouteCandidateForRanking("route-a", "Route A", 4000, 100, _summary(severe=0.0, high=0.0, avg_risk=0.5))
    res1 = recommend_route([b, a])
    res2 = recommend_route([a, b])
    assert res1.recommended_route_id == res2.recommended_route_id == "route-a"


def test_excludes_no_travel_and_incomplete_routes() -> None:
    unsafe_fast = RouteCandidateForRanking("route-a", "Route A", 3000, 90, _summary(no_travel=10.0))
    incomplete = RouteCandidateForRanking("route-b", "Route B", 3400, 95, _summary(unknown=20.0))
    safe = RouteCandidateForRanking("route-c", "Route C", 4200, 110, _summary(severe=0.0, high=0.0, avg_risk=0.2))
    res = recommend_route([unsafe_fast, incomplete, safe])
    assert res.recommended_route_id == "route-c"
    assert res.ranked_route_ids == ("route-c",)


def test_all_routes_unsafe_returns_no_recommendation() -> None:
    a = RouteCandidateForRanking("route-a", "Route A", 3600, 100, _summary(no_travel=15.0))
    b = RouteCandidateForRanking("route-b", "Route B", 4200, 110, _summary(no_travel=30.0))
    res = recommend_route([a, b])
    assert res.recommended_route_id is None
    assert res.status == "all_unsafe"


def test_all_forecasts_incomplete_returns_insufficient_forecast() -> None:
    a = RouteCandidateForRanking("route-a", "Route A", 3600, 100, _summary(unknown=25.0))
    b = RouteCandidateForRanking("route-b", "Route B", 4200, 110, _summary(unknown=50.0))
    res = recommend_route([a, b])
    assert res.recommended_route_id is None
    assert res.status == "insufficient_forecast"
