"""Pure, deterministic weather & load-escalation risk classification engine."""

from __future__ import annotations

import math
from dataclasses import dataclass
from enum import IntEnum

from routing.constants import RISK_LABELS, RISK_SLUGS


class RiskLevel(IntEnum):
    """Discrete checkpoint and segment weather risk levels."""

    LOW = 0
    MODERATE = 1
    HIGH = 2
    SEVERE = 3
    NO_TRAVEL = 4

    @property
    def label(self) -> str:
        return RISK_LABELS[int(self)]

    @property
    def slug(self) -> str:
        return RISK_SLUGS[int(self)]


@dataclass(frozen=True, slots=True)
class CheckpointRiskAssessment:
    """Complete risk breakdown for a single weather observation and cargo load."""

    wind_risk: RiskLevel | None
    load_adjusted_wind_risk: RiskLevel | None
    rain_risk: RiskLevel | None
    snow_risk: RiskLevel | None
    final_risk: RiskLevel | None
    load_escalated: bool
    is_unknown: bool
    explanation: str
    reasons: tuple[str, ...]


def _validate_non_negative_finite(value: float | None, field_name: str) -> float | None:
    if value is None:
        return None
    if not math.isfinite(value):
        raise ValueError(f"{field_name} must be a finite number.")
    if value < 0.0:
        raise ValueError(f"{field_name} cannot be negative (received {value}).")
    return value


def validate_load_weight(load_weight_lb: float) -> float:
    """Validate positive finite cargo load weight in pounds."""
    if not math.isfinite(load_weight_lb) or load_weight_lb <= 0.0:
        raise ValueError("load_weight_lb must be a positive finite number.")
    return float(load_weight_lb)


def classify_base_wind_risk(wind_speed_mph: float) -> RiskLevel:
    """Classify unrounded sustained wind speed (mph) without load escalation."""
    if wind_speed_mph < 25.0:
        return RiskLevel.LOW
    if wind_speed_mph < 35.0:
        return RiskLevel.MODERATE
    if wind_speed_mph < 45.0:
        return RiskLevel.HIGH
    if wind_speed_mph < 55.0:
        return RiskLevel.SEVERE
    return RiskLevel.NO_TRAVEL


def apply_load_wind_escalation(
    wind_speed_mph: float,
    base_wind_risk: RiskLevel,
    load_weight_lb: float,
) -> tuple[RiskLevel, bool]:
    """Apply strict greater-than cargo weight escalation rules to wind risk."""
    if wind_speed_mph >= 55.0:
        return RiskLevel.NO_TRAVEL, False
    if 45.0 <= wind_speed_mph < 55.0 and load_weight_lb > 30000.0:
        return RiskLevel.NO_TRAVEL, True
    if 35.0 <= wind_speed_mph < 45.0 and load_weight_lb > 40000.0:
        return RiskLevel.SEVERE, True
    return base_wind_risk, False


def classify_rain_risk(rain_in_per_hr: float) -> RiskLevel:
    """Classify unrounded rainfall intensity (in/hr), resolving boundary overlap conservatively."""
    if rain_in_per_hr < 0.10:
        return RiskLevel.LOW
    if rain_in_per_hr < 0.25:
        return RiskLevel.MODERATE
    if rain_in_per_hr < 0.50:
        return RiskLevel.HIGH
    if rain_in_per_hr <= 1.00:
        return RiskLevel.SEVERE
    return RiskLevel.NO_TRAVEL


def classify_snow_risk(snow_in_per_hr: float) -> RiskLevel:
    """Classify unrounded snowfall intensity (in/hr), resolving boundary overlap conservatively."""
    if snow_in_per_hr < 0.5:
        return RiskLevel.LOW
    if snow_in_per_hr < 1.0:
        return RiskLevel.MODERATE
    if snow_in_per_hr < 2.0:
        return RiskLevel.HIGH
    if snow_in_per_hr <= 3.0:
        return RiskLevel.SEVERE
    return RiskLevel.NO_TRAVEL


def evaluate_checkpoint_risk(
    *,
    wind_speed_mph: float | None,
    rain_in_per_hr: float | None,
    snow_in_per_hr: float | None,
    load_weight_lb: float,
) -> CheckpointRiskAssessment:
    """Evaluate checkpoint weather risk and generate deterministic explanations."""
    load_lb = validate_load_weight(load_weight_lb)
    wind = _validate_non_negative_finite(wind_speed_mph, "wind_speed_mph")
    rain = _validate_non_negative_finite(rain_in_per_hr, "rain_in_per_hr")
    snow = _validate_non_negative_finite(snow_in_per_hr, "snow_in_per_hr")

    wind_risk: RiskLevel | None = None
    load_wind_risk: RiskLevel | None = None
    load_escalated = False
    if wind is not None:
        wind_risk = classify_base_wind_risk(wind)
        load_wind_risk, load_escalated = apply_load_wind_escalation(wind, wind_risk, load_lb)

    rain_risk = classify_rain_risk(rain) if rain is not None else None
    snow_risk = classify_snow_risk(snow) if snow is not None else None

    known_risks = [r for r in (load_wind_risk, rain_risk, snow_risk) if r is not None]
    missing_fields = [
        name
        for name, val in (
            ("wind speed", wind),
            ("rainfall", rain),
            ("snowfall", snow),
        )
        if val is None
    ]

    reasons: list[str] = []

    if load_wind_risk == RiskLevel.NO_TRAVEL:
        if load_escalated and wind is not None:
            reasons.append(
                f"Heavy cargo ({load_lb:,.0f} lb > 30,000 lb) escalates {wind:.1f} mph "
                "wind risk from Severe to No Travel."
            )
        elif wind is not None:
            reasons.append(f"Wind speed ({wind:.1f} mph) meets or exceeds the 55 mph No Travel threshold.")
    elif load_escalated and wind is not None and wind_risk is not None and load_wind_risk is not None:
        reasons.append(
            f"Heavy cargo ({load_lb:,.0f} lb > 40,000 lb) escalates {wind:.1f} mph "
            f"wind risk from {wind_risk.label} to {load_wind_risk.label}."
        )
    elif load_wind_risk is not None and load_wind_risk >= RiskLevel.MODERATE and wind is not None:
        reasons.append(f"Sustained wind of {wind:.1f} mph poses {load_wind_risk.label} risk.")

    if rain_risk is not None and rain_risk >= RiskLevel.MODERATE and rain is not None:
        if rain_risk == RiskLevel.NO_TRAVEL:
            reasons.append(f"Rainfall ({rain:.2f} in/hr) exceeds the 1.00 in/hr No Travel threshold.")
        elif rain_risk == RiskLevel.SEVERE:
            reasons.append(f"Heavy rainfall ({rain:.2f} in/hr) reaches Severe threshold (>= 0.50 in/hr).")
        else:
            reasons.append(f"Rainfall of {rain:.2f} in/hr poses {rain_risk.label} risk.")

    if snow_risk is not None and snow_risk >= RiskLevel.MODERATE and snow is not None:
        if snow_risk == RiskLevel.NO_TRAVEL:
            reasons.append(f"Snowfall ({snow:.2f} in/hr) exceeds the 3.0 in/hr No Travel threshold.")
        elif snow_risk == RiskLevel.SEVERE:
            reasons.append(f"Heavy snowfall ({snow:.2f} in/hr) reaches Severe threshold (>= 2.0 in/hr).")
        else:
            reasons.append(f"Snowfall of {snow:.2f} in/hr poses {snow_risk.label} risk.")

    # Any NO_TRAVEL condition overrides missing non-triggering fields; otherwise missing -> Unknown
    if any(r == RiskLevel.NO_TRAVEL for r in known_risks):
        final_risk: RiskLevel | None = RiskLevel.NO_TRAVEL
        is_unknown = False
        if missing_fields:
            reasons.append(
                f"Missing forecast data ({', '.join(missing_fields)}), but known conditions already require No Travel."
            )
    elif missing_fields:
        final_risk = None
        is_unknown = True
        reasons.append(
            f"Weather forecast unavailable for {', '.join(missing_fields)}; risk cannot be verified."
        )
    else:
        final_risk = max(known_risks)
        is_unknown = False
        elevated_drivers = sum(1 for r in known_risks if r >= RiskLevel.MODERATE)
        if elevated_drivers >= 2:
            reasons.append("Multiple weather hazards contribute to the checkpoint risk rating.")
        elif final_risk == RiskLevel.LOW:
            reasons.append("Wind, rainfall, and snowfall are within Low-risk operating thresholds.")

    explanation = " ".join(reasons)
    return CheckpointRiskAssessment(
        wind_risk=wind_risk,
        load_adjusted_wind_risk=load_wind_risk,
        rain_risk=rain_risk,
        snow_risk=snow_risk,
        final_risk=final_risk,
        load_escalated=load_escalated,
        is_unknown=is_unknown,
        explanation=explanation,
        reasons=tuple(reasons),
    )
