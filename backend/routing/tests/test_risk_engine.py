"""Unit tests for the pure weather and load-escalation risk engine."""

import math

import pytest

from routing.engine.risk_engine import (
    RiskLevel,
    evaluate_checkpoint_risk,
)


@pytest.mark.parametrize(
    ("wind_mph", "expected"),
    [
        (0.0, RiskLevel.LOW),
        (24.99, RiskLevel.LOW),
        (25.0, RiskLevel.MODERATE),
        (34.99, RiskLevel.MODERATE),
        (35.0, RiskLevel.HIGH),
        (44.99, RiskLevel.HIGH),
        (45.0, RiskLevel.SEVERE),
        (54.99, RiskLevel.SEVERE),
        (55.0, RiskLevel.NO_TRAVEL),
        (72.0, RiskLevel.NO_TRAVEL),
    ],
)
def test_wind_exact_thresholds_standard_load(wind_mph: float, expected: RiskLevel) -> None:
    res = evaluate_checkpoint_risk(
        wind_speed_mph=wind_mph,
        rain_in_per_hr=0.0,
        snow_in_per_hr=0.0,
        load_weight_lb=20000.0,
    )
    assert res.wind_risk == expected
    assert res.final_risk == expected
    assert res.load_escalated is False


@pytest.mark.parametrize(
    ("rain_in_hr", "expected"),
    [
        (0.0, RiskLevel.LOW),
        (0.099, RiskLevel.LOW),
        (0.10, RiskLevel.MODERATE),
        (0.2499, RiskLevel.MODERATE),
        (0.25, RiskLevel.HIGH),
        (0.4999, RiskLevel.HIGH),
        (0.50, RiskLevel.SEVERE),
        (1.00, RiskLevel.SEVERE),
        (1.01, RiskLevel.NO_TRAVEL),
    ],
)
def test_rain_exact_thresholds(rain_in_hr: float, expected: RiskLevel) -> None:
    res = evaluate_checkpoint_risk(
        wind_speed_mph=5.0,
        rain_in_per_hr=rain_in_hr,
        snow_in_per_hr=0.0,
        load_weight_lb=25000.0,
    )
    assert res.rain_risk == expected
    assert res.final_risk == expected


@pytest.mark.parametrize(
    ("snow_in_hr", "expected"),
    [
        (0.0, RiskLevel.LOW),
        (0.49, RiskLevel.LOW),
        (0.5, RiskLevel.MODERATE),
        (0.999, RiskLevel.MODERATE),
        (1.0, RiskLevel.HIGH),
        (1.999, RiskLevel.HIGH),
        (2.0, RiskLevel.SEVERE),
        (3.0, RiskLevel.SEVERE),
        (3.01, RiskLevel.NO_TRAVEL),
    ],
)
def test_snow_exact_thresholds(snow_in_hr: float, expected: RiskLevel) -> None:
    res = evaluate_checkpoint_risk(
        wind_speed_mph=5.0,
        rain_in_per_hr=0.0,
        snow_in_per_hr=snow_in_hr,
        load_weight_lb=25000.0,
    )
    assert res.snow_risk == expected
    assert res.final_risk == expected


@pytest.mark.parametrize(
    ("wind_mph", "load_lb", "expected_final", "expected_escalated"),
    [
        (35.0, 40000.0, RiskLevel.HIGH, False),
        (35.0, 40001.0, RiskLevel.SEVERE, True),
        (44.99, 40000.0, RiskLevel.HIGH, False),
        (44.99, 40001.0, RiskLevel.SEVERE, True),
        (45.0, 30000.0, RiskLevel.SEVERE, False),
        (45.0, 30001.0, RiskLevel.NO_TRAVEL, True),
        (54.99, 30000.0, RiskLevel.SEVERE, False),
        (54.99, 30001.0, RiskLevel.NO_TRAVEL, True),
        (55.0, 10000.0, RiskLevel.NO_TRAVEL, False),
        (55.0, 45000.0, RiskLevel.NO_TRAVEL, False),
    ],
)
def test_load_escalation_strict_greater_than_boundaries(
    wind_mph: float,
    load_lb: float,
    expected_final: RiskLevel,
    expected_escalated: bool,
) -> None:
    res = evaluate_checkpoint_risk(
        wind_speed_mph=wind_mph,
        rain_in_per_hr=0.0,
        snow_in_per_hr=0.0,
        load_weight_lb=load_lb,
    )
    assert res.final_risk == expected_final
    assert res.load_escalated is expected_escalated


def test_multiple_simultaneous_weather_conditions() -> None:
    res = evaluate_checkpoint_risk(
        wind_speed_mph=36.0,  # High -> Severe with 42k lb
        rain_in_per_hr=0.30,  # High
        snow_in_per_hr=0.60,  # Moderate
        load_weight_lb=42000.0,
    )
    assert res.wind_risk == RiskLevel.HIGH
    assert res.load_adjusted_wind_risk == RiskLevel.SEVERE
    assert res.rain_risk == RiskLevel.HIGH
    assert res.snow_risk == RiskLevel.MODERATE
    assert res.final_risk == RiskLevel.SEVERE
    assert "Multiple weather hazards" in res.explanation


def test_missing_weather_is_unknown_not_low() -> None:
    res = evaluate_checkpoint_risk(
        wind_speed_mph=10.0,
        rain_in_per_hr=None,
        snow_in_per_hr=0.0,
        load_weight_lb=30000.0,
    )
    assert res.final_risk is None
    assert res.is_unknown is True
    assert "unavailable" in res.explanation.lower()


def test_known_no_travel_overrides_missing_other_field() -> None:
    res = evaluate_checkpoint_risk(
        wind_speed_mph=56.0,
        rain_in_per_hr=None,
        snow_in_per_hr=None,
        load_weight_lb=20000.0,
    )
    assert res.final_risk == RiskLevel.NO_TRAVEL
    assert res.is_unknown is False


@pytest.mark.parametrize(
    ("kwargs"),
    [
        {"wind_speed_mph": -0.1, "rain_in_per_hr": 0.0, "snow_in_per_hr": 0.0, "load_weight_lb": 20000},
        {"wind_speed_mph": 10.0, "rain_in_per_hr": -0.01, "snow_in_per_hr": 0.0, "load_weight_lb": 20000},
        {"wind_speed_mph": 10.0, "rain_in_per_hr": 0.0, "snow_in_per_hr": -0.1, "load_weight_lb": 20000},
        {"wind_speed_mph": math.nan, "rain_in_per_hr": 0.0, "snow_in_per_hr": 0.0, "load_weight_lb": 20000},
        {"wind_speed_mph": 10.0, "rain_in_per_hr": 0.0, "snow_in_per_hr": 0.0, "load_weight_lb": 0.0},
        {"wind_speed_mph": 10.0, "rain_in_per_hr": 0.0, "snow_in_per_hr": 0.0, "load_weight_lb": -500.0},
    ],
)
def test_invalid_inputs_rejected(kwargs: dict) -> None:
    with pytest.raises(ValueError):
        evaluate_checkpoint_risk(**kwargs)
