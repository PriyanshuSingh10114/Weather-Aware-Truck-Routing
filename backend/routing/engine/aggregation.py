"""Conservative segment classification and route-level weather risk aggregation."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime

from routing.constants import RISK_COLORS
from routing.engine.risk_engine import RiskLevel


@dataclass(frozen=True, slots=True)
class CheckpointRiskInput:
    """Minimal checkpoint projection consumed by route aggregation."""

    id: str
    index: int
    latitude: float
    longitude: float
    distance_miles: float
    eta_utc: datetime
    final_risk: RiskLevel | None


@dataclass(frozen=True, slots=True)
class AggregatedSegment:
    """Road interval between two adjacent checkpoints with conservative risk classification."""

    start_checkpoint_id: str
    end_checkpoint_id: str
    start_distance_miles: float
    end_distance_miles: float
    distance_miles: float
    risk: RiskLevel | None
    risk_slug: str
    risk_label: str
    color: str


@dataclass(frozen=True, slots=True)
class RouteRiskSummary:
    """Aggregated route weather exposure, coverage, and distance-weighted risk score."""

    low_miles: float
    moderate_miles: float
    high_miles: float
    severe_miles: float
    no_travel_miles: float
    unknown_miles: float
    total_distance_miles: float
    known_distance_miles: float
    average_risk: float | None
    average_risk_is_partial: bool
    max_checkpoint_risk: RiskLevel | None
    has_no_travel: bool
    total_checkpoints: int
    known_checkpoints: int
    coverage_percent: float
    is_complete_coverage: bool
    segments: tuple[AggregatedSegment, ...]


def classify_segment_risk(
    start_risk: RiskLevel | None,
    end_risk: RiskLevel | None,
) -> RiskLevel | None:
    """Assign conservative interval risk: max of endpoints; unknown unless either is NO_TRAVEL."""
    if start_risk == RiskLevel.NO_TRAVEL or end_risk == RiskLevel.NO_TRAVEL:
        return RiskLevel.NO_TRAVEL
    if start_risk is None or end_risk is None:
        return None
    return max(start_risk, end_risk)


def aggregate_route_risk(
    checkpoints: list[CheckpointRiskInput] | tuple[CheckpointRiskInput, ...],
    *,
    total_distance_miles: float,
) -> RouteRiskSummary:
    """Aggregate mileage by risk tier and compute distance-weighted average risk."""
    if not checkpoints:
        return RouteRiskSummary(
            low_miles=0.0,
            moderate_miles=0.0,
            high_miles=0.0,
            severe_miles=0.0,
            no_travel_miles=0.0,
            unknown_miles=total_distance_miles,
            total_distance_miles=total_distance_miles,
            known_distance_miles=0.0,
            average_risk=None,
            average_risk_is_partial=True,
            max_checkpoint_risk=None,
            has_no_travel=False,
            total_checkpoints=0,
            known_checkpoints=0,
            coverage_percent=0.0,
            is_complete_coverage=False,
            segments=(),
        )

    buckets: dict[RiskLevel | None, float] = {
        RiskLevel.LOW: 0.0,
        RiskLevel.MODERATE: 0.0,
        RiskLevel.HIGH: 0.0,
        RiskLevel.SEVERE: 0.0,
        RiskLevel.NO_TRAVEL: 0.0,
        None: 0.0,
    }
    segments: list[AggregatedSegment] = []
    known_weighted_sum = 0.0
    known_distance = 0.0

    for i in range(len(checkpoints) - 1):
        cp_start = checkpoints[i]
        cp_end = checkpoints[i + 1]
        seg_dist = max(0.0, cp_end.distance_miles - cp_start.distance_miles)
        seg_risk = classify_segment_risk(cp_start.final_risk, cp_end.final_risk)

        buckets[seg_risk] += seg_dist
        if seg_risk is not None:
            known_weighted_sum += seg_dist * float(int(seg_risk))
            known_distance += seg_dist

        slug = seg_risk.slug if seg_risk is not None else "unknown"
        label = seg_risk.label if seg_risk is not None else "Unknown"
        segments.append(
            AggregatedSegment(
                start_checkpoint_id=cp_start.id,
                end_checkpoint_id=cp_end.id,
                start_distance_miles=cp_start.distance_miles,
                end_distance_miles=cp_end.distance_miles,
                distance_miles=seg_dist,
                risk=seg_risk,
                risk_slug=slug,
                risk_label=label,
                color=RISK_COLORS[slug],
            )
        )

    known_cp_risks = [cp.final_risk for cp in checkpoints if cp.final_risk is not None]
    known_cp_count = len(known_cp_risks)
    total_cp_count = len(checkpoints)
    max_cp_risk = max(known_cp_risks) if known_cp_risks else None
    has_no_travel = (
        buckets[RiskLevel.NO_TRAVEL] > 0.0
        or any(cp.final_risk == RiskLevel.NO_TRAVEL for cp in checkpoints)
    )

    unknown_miles = buckets[None]
    is_complete = (unknown_miles <= 1e-6) and (known_cp_count == total_cp_count)
    average_risk = (known_weighted_sum / known_distance) if known_distance > 0.0 else None

    if total_distance_miles > 0.0:
        coverage_pct = max(0.0, min(100.0, (known_distance / total_distance_miles) * 100.0))
    else:
        coverage_pct = 100.0 if is_complete else 0.0

    return RouteRiskSummary(
        low_miles=buckets[RiskLevel.LOW],
        moderate_miles=buckets[RiskLevel.MODERATE],
        high_miles=buckets[RiskLevel.HIGH],
        severe_miles=buckets[RiskLevel.SEVERE],
        no_travel_miles=buckets[RiskLevel.NO_TRAVEL],
        unknown_miles=unknown_miles,
        total_distance_miles=total_distance_miles,
        known_distance_miles=known_distance,
        average_risk=average_risk,
        average_risk_is_partial=(unknown_miles > 1e-6),
        max_checkpoint_risk=max_cp_risk,
        has_no_travel=has_no_travel,
        total_checkpoints=total_cp_count,
        known_checkpoints=known_cp_count,
        coverage_percent=coverage_pct,
        is_complete_coverage=is_complete,
        segments=tuple(segments),
    )
