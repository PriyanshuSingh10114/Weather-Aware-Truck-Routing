"""Deterministic lexicographical truck route recommendation engine."""

from __future__ import annotations

from dataclasses import dataclass

from routing.engine.aggregation import RouteRiskSummary


@dataclass(frozen=True, slots=True)
class RouteCandidateForRanking:
    """Route projection required by the deterministic recommendation engine."""

    id: str
    name: str
    duration_seconds: float
    distance_miles: float
    summary: RouteRiskSummary


@dataclass(frozen=True, slots=True)
class RecommendationResult:
    """Outcome of route safety filtering and lexicographical ranking."""

    recommended_route_id: str | None
    fastest_route_id: str | None
    status: str  # "recommended" | "all_unsafe" | "insufficient_forecast" | "no_routes"
    explanation: str
    advisory_action: str | None
    ranked_route_ids: tuple[str, ...]


def _format_duration_diff(delta_seconds: float) -> str:
    minutes = round(abs(delta_seconds) / 60.0)
    if minutes < 60:
        return f"{minutes} minute{'s' if minutes != 1 else ''}"
    hours = minutes // 60
    rem_mins = minutes % 60
    if rem_mins == 0:
        return f"{hours} hour{'s' if hours != 1 else ''}"
    return f"{hours}h {rem_mins}m"


def recommend_route(
    candidates: list[RouteCandidateForRanking] | tuple[RouteCandidateForRanking, ...],
) -> RecommendationResult:
    """Rank safe, forecast-complete routes using exact lexicographical priority."""
    if not candidates:
        return RecommendationResult(
            recommended_route_id=None,
            fastest_route_id=None,
            status="no_routes",
            explanation="No routes were available to evaluate.",
            advisory_action="Verify origin and destination addresses and try again.",
            ranked_route_ids=(),
        )

    fastest = min(candidates, key=lambda r: (r.duration_seconds, r.distance_miles, r.id))

    safe_complete: list[RouteCandidateForRanking] = [
        r
        for r in candidates
        if not r.summary.has_no_travel
        and r.summary.is_complete_coverage
        and r.summary.average_risk is not None
    ]

    if not safe_complete:
        unsafe_only = [r for r in candidates if r.summary.has_no_travel]
        incomplete_only = [r for r in candidates if not r.summary.is_complete_coverage]

        if len(unsafe_only) == len(candidates):
            total_nt_miles = min(r.summary.no_travel_miles for r in candidates)
            return RecommendationResult(
                recommended_route_id=None,
                fastest_route_id=fastest.id,
                status="all_unsafe",
                explanation=(
                    f"No safe route is recommended. All {len(candidates)} available route"
                    f"{'s' if len(candidates) != 1 else ''} encounter No Travel weather conditions "
                    f"(minimum {total_nt_miles:.1f} No Travel miles)."
                ),
                advisory_action=(
                    "Delay departure until severe weather clears, adjust cargo weight if "
                    "load-escalated wind thresholds are triggered, or select an alternate corridor."
                ),
                ranked_route_ids=(),
            )

        if incomplete_only and not unsafe_only:
            return RecommendationResult(
                recommended_route_id=None,
                fastest_route_id=fastest.id,
                status="insufficient_forecast",
                explanation=(
                    "No route can be presented as a verified safe recommendation because "
                    "essential hourly weather forecast coverage is incomplete along all routes."
                ),
                advisory_action=(
                    "Check departure timing against the available forecast window or retry shortly."
                ),
                ranked_route_ids=(),
            )

        return RecommendationResult(
            recommended_route_id=None,
            fastest_route_id=fastest.id,
            status="all_unsafe",
            explanation=(
                "No verified safe route is available: remaining routes either encounter "
                "No Travel conditions or lack complete weather forecast coverage."
            ),
            advisory_action=(
                "Consider delaying departure into a clearer weather window or inspecting "
                "individual route checkpoints below."
            ),
            ranked_route_ids=(),
        )

    # Exact lexicographical priority:
    # 1. Fewest Severe miles
    # 2. Fewest High miles
    # 3. Lowest distance-weighted average risk
    # 4. Shortest travel duration
    # (Final deterministic tie-breaker: route id)
    ranked = sorted(
        safe_complete,
        key=lambda r: (
            round(r.summary.severe_miles, 6),
            round(r.summary.high_miles, 6),
            round(r.summary.average_risk if r.summary.average_risk is not None else 999.0, 8),
            round(r.duration_seconds, 3),
            r.id,
        ),
    )

    best = ranked[0]
    ranked_ids = tuple(r.id for r in ranked)

    if best.id == fastest.id:
        if len(candidates) == 1:
            explanation = (
                f"{best.name} is the only available truck route and meets safety criteria "
                f"with {best.summary.severe_miles:.1f} Severe miles and "
                f"{best.summary.high_miles:.1f} High-risk miles."
            )
        else:
            explanation = (
                f"{best.name} is recommended because it is both the fastest route and achieves "
                f"the lowest weather exposure ({best.summary.severe_miles:.1f} Severe miles, "
                f"{best.summary.high_miles:.1f} High-risk miles, avg risk "
                f"{(best.summary.average_risk or 0.0):.2f})."
            )
    else:
        time_diff_s = best.duration_seconds - fastest.duration_seconds
        diff_label = _format_duration_diff(time_diff_s)
        if fastest.summary.has_no_travel:
            explanation = (
                f"{best.name} is recommended because {fastest.name} (the fastest route) "
                f"encounters {fastest.summary.no_travel_miles:.1f} miles of No Travel conditions, "
                f"while {best.name} remains safe and adds {diff_label} of travel time."
            )
        elif not fastest.summary.is_complete_coverage:
            explanation = (
                f"{best.name} is recommended because {fastest.name} has incomplete forecast "
                f"coverage, while {best.name} has verified full coverage and adds {diff_label} of travel time."
            )
        else:
            severe_saved = fastest.summary.severe_miles - best.summary.severe_miles
            high_saved = fastest.summary.high_miles - best.summary.high_miles
            if severe_saved > 0.05:
                explanation = (
                    f"{best.name} is recommended because it avoids {severe_saved:.1f} miles of "
                    f"Severe weather exposure compared with {fastest.name}, while adding "
                    f"{diff_label} of travel time."
                )
            elif high_saved > 0.05:
                explanation = (
                    f"{best.name} is recommended because it avoids {high_saved:.1f} miles of "
                    f"High-risk weather exposure compared with {fastest.name}, while adding "
                    f"{diff_label} of travel time."
                )
            else:
                best_avg = best.summary.average_risk or 0.0
                fast_avg = fastest.summary.average_risk or 0.0
                explanation = (
                    f"{best.name} is recommended because it achieves a lower distance-weighted "
                    f"average risk ({best_avg:.2f} vs {fast_avg:.2f}) than {fastest.name}, "
                    f"while adding {diff_label} of travel time."
                )

    return RecommendationResult(
        recommended_route_id=best.id,
        fastest_route_id=fastest.id,
        status="recommended",
        explanation=explanation,
        advisory_action=None,
        ranked_route_ids=ranked_ids,
    )
