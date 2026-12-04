"""Unit tests for conservative segment aggregation and route-level risk statistics."""

from datetime import UTC, datetime, timedelta

from routing.engine.aggregation import CheckpointRiskInput, aggregate_route_risk
from routing.engine.risk_engine import RiskLevel


def _cp(idx: int, dist: float, risk: RiskLevel | None) -> CheckpointRiskInput:
    return CheckpointRiskInput(
        id=f"route-a-cp-{idx}",
        index=idx,
        latitude=41.0,
        longitude=-87.0 + idx * 0.1,
        distance_miles=dist,
        eta_utc=datetime(2026, 12, 5, 14, 0, tzinfo=UTC) + timedelta(hours=idx),
        final_risk=risk,
    )


def test_conservative_aggregation_and_final_partial_segment() -> None:
    # Intervals: [0..25] Low+Mod -> Mod (25 mi), [25..50] Mod+Severe -> Severe (25 mi),
    # [50..62.5] Severe+Low -> Severe (12.5 mi)
    cps = [
        _cp(1, 0.0, RiskLevel.LOW),
        _cp(2, 25.0, RiskLevel.MODERATE),
        _cp(3, 50.0, RiskLevel.SEVERE),
        _cp(4, 62.5, RiskLevel.LOW),
    ]
    summary = aggregate_route_risk(cps, total_distance_miles=62.5)

    assert summary.low_miles == 0.0
    assert summary.moderate_miles == 25.0
    assert summary.high_miles == 0.0
    assert summary.severe_miles == 37.5
    assert summary.no_travel_miles == 0.0
    assert summary.unknown_miles == 0.0

    bucket_sum = (
        summary.low_miles
        + summary.moderate_miles
        + summary.high_miles
        + summary.severe_miles
        + summary.no_travel_miles
        + summary.unknown_miles
    )
    assert abs(bucket_sum - summary.total_distance_miles) < 1e-6

    expected_avg = (25.0 * 1.0 + 37.5 * 3.0) / 62.5
    assert summary.average_risk is not None
    assert abs(summary.average_risk - expected_avg) < 1e-6
    assert summary.is_complete_coverage is True
    assert summary.coverage_percent == 100.0


def test_unknown_weather_handling_and_no_travel_precedence() -> None:
    # [0..25]: Low + None -> Unknown (25 mi)
    # [25..50]: None + NoTravel -> NoTravel (25 mi)
    # [50..75]: NoTravel + Low -> NoTravel (25 mi)
    cps = [
        _cp(1, 0.0, RiskLevel.LOW),
        _cp(2, 25.0, None),
        _cp(3, 50.0, RiskLevel.NO_TRAVEL),
        _cp(4, 75.0, RiskLevel.LOW),
    ]
    summary = aggregate_route_risk(cps, total_distance_miles=75.0)

    assert summary.unknown_miles == 25.0
    assert summary.no_travel_miles == 50.0
    assert summary.low_miles == 0.0
    assert summary.has_no_travel is True
    assert summary.is_complete_coverage is False
    assert summary.average_risk_is_partial is True
    assert summary.average_risk == 4.0  # Only the 50 known NoTravel miles enter average_risk
    assert abs(summary.coverage_percent - (50.0 / 75.0 * 100.0)) < 1e-6
