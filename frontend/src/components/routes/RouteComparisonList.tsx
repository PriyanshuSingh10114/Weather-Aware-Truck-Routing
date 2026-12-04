import {
  AlertOctagon,
  AlertTriangle,
  CheckCircle2,
  ShieldCheck,
  Zap,
} from 'lucide-react';
import { RISK_META, RISK_ORDER } from '../../constants/risk';
import type { AnalyzedRoute, RouteAnalysisResponse } from '../../types/routing';
import { formatTimestampInZone } from '../../utils/datetime';
import { formatDuration, formatDurationDelta, formatMiles } from '../../utils/formatters';
import { Badge } from '../ui/RiskBadge';

interface RouteComparisonListProps {
  analysis: RouteAnalysisResponse;
  selectedRouteId: string;
  onSelectRoute: (routeId: string) => void;
  originTimezone: string;
}

function getSegmentShares(route: AnalyzedRoute) {
  const total = Math.max(0.001, route.summary.total_distance_miles);
  const items = [
    { key: 'low' as const, miles: route.summary.low_miles },
    { key: 'moderate' as const, miles: route.summary.moderate_miles },
    { key: 'high' as const, miles: route.summary.high_miles },
    { key: 'severe' as const, miles: route.summary.severe_miles },
    { key: 'no_travel' as const, miles: route.summary.no_travel_miles },
    { key: 'unknown' as const, miles: route.summary.unknown_miles },
  ];
  return items
    .filter((item) => item.miles > 0.001)
    .map((item) => ({
      ...item,
      pct: (item.miles / total) * 100,
      meta: RISK_META[item.key],
    }));
}

export function RouteComparisonList({
  analysis,
  selectedRouteId,
  onSelectRoute,
  originTimezone,
}: RouteComparisonListProps) {
  const { recommendation, routes, warnings, routes_requested, routes_returned } = analysis;

  return (
    <div className="space-y-3">
      {/* Decision Summary Callout */}
      {recommendation.status === 'recommended' ? (
        <div className="rounded-xl border border-hc-accent/30 bg-hc-accent-soft p-3.5">
          <div className="flex items-start gap-3">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-hc-accent text-hc-accent-ink">
              <ShieldCheck className="h-4 w-4" aria-hidden="true" />
            </div>
            <div className="min-w-0 text-xs leading-relaxed">
              <p className="text-[13px] font-bold tracking-tight text-hc-text">
                Recommended corridor decision
              </p>
              <p className="mt-1 text-hc-muted dark:text-slate-200">{recommendation.explanation}</p>
            </div>
          </div>
        </div>
      ) : recommendation.status === 'all_unsafe' ? (
        <div
          role="alert"
          className="rounded-xl border border-rose-800 bg-[#7F1D1D] p-4 text-white shadow-card"
        >
          <div className="flex items-start gap-3">
            <AlertOctagon className="mt-0.5 h-5 w-5 shrink-0 text-rose-200" aria-hidden="true" />
            <div className="text-xs leading-relaxed">
              <p className="text-[13px] font-bold text-white">
                No Travel Warning — All Routes Unsafe
              </p>
              <p className="mt-1 text-rose-100">{recommendation.explanation}</p>
              {recommendation.advisory_action && (
                <p className="mt-1.5 font-medium text-rose-200">{recommendation.advisory_action}</p>
              )}
            </div>
          </div>
        </div>
      ) : (
        <div
          role="alert"
          className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-xs leading-relaxed text-amber-950 dark:border-amber-800/80 dark:bg-amber-950/50 dark:text-amber-100"
        >
          <div className="flex items-start gap-2.5">
            <AlertTriangle
              className="mt-0.5 h-4 w-4 shrink-0 text-amber-700 dark:text-amber-400"
              aria-hidden="true"
            />
            <div>
              <p className="text-[13px] font-semibold">Insufficient forecast coverage</p>
              <p className="mt-1">{recommendation.explanation}</p>
              {recommendation.advisory_action && (
                <p className="mt-1.5 font-medium text-amber-800 dark:text-amber-300">
                  {recommendation.advisory_action}
                </p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Corridor Coverage / Route Count Advisories */}
      {warnings.length > 0 && (
        <div className="rounded-xl border border-hc-border bg-hc-elevated/70 px-3.5 py-2.5 text-xs text-hc-muted">
          <p className="font-semibold text-hc-text">
            Available routes: {routes_returned} of {routes_requested} requested
          </p>
          <ul className="mt-1 list-disc space-y-0.5 pl-4 text-[11px] text-hc-muted">
            {warnings.map((w, idx) => (
              <li key={idx}>{w}</li>
            ))}
          </ul>
        </div>
      )}

      {/* Route Cards */}
      <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2 lg:grid-cols-1">
        {routes.map((route) => {
          const isSelected = route.id === selectedRouteId;
          const isRecommended = route.is_recommended;
          const isFastestOnly = !route.is_recommended && route.is_fastest;
          const shares = getSegmentShares(route);

          const statusBadgeClass =
            route.status_badge === 'No Travel'
              ? 'border-rose-900 bg-[#7F1D1D] text-white font-semibold'
              : isRecommended
                ? 'border-hc-accent bg-hc-accent text-hc-accent-ink font-semibold'
                : isFastestOnly
                  ? 'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-800/80 dark:bg-amber-950/60 dark:text-amber-300 font-semibold'
                  : 'border-hc-border bg-hc-elevated text-hc-muted font-medium';

          const cardToneClass = isSelected
            ? isRecommended
              ? 'border-hc-accent bg-hc-surface ring-2 ring-hc-accent/25 shadow-card'
              : 'border-hc-text bg-hc-surface ring-2 ring-hc-text/15 shadow-card'
            : isRecommended
              ? 'border-hc-accent/50 bg-hc-accent-soft/40 hover:border-hc-accent'
              : 'border-hc-border bg-hc-surface hover:border-hc-border-strong';

          return (
            <button
              key={route.id}
              type="button"
              onClick={() => onSelectRoute(route.id)}
              aria-pressed={isSelected}
              className={`group w-full rounded-xl border p-3.5 text-left transition focus:outline-none focus:ring-2 focus:ring-hc-accent/30 ${cardToneClass}`}
            >
              {/* Header row */}
              <div className="flex items-start justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span
                    className="inline-block h-2.5 w-2.5 rounded-full"
                    style={{ backgroundColor: route.color }}
                    aria-hidden="true"
                  />
                  <span className="text-[15px] font-bold tracking-tight text-hc-text">
                    {route.name}
                  </span>
                  <Badge className={statusBadgeClass}>
                    {isRecommended && (
                      <CheckCircle2 className="h-3 w-3 shrink-0" aria-hidden="true" />
                    )}
                    {isFastestOnly && (
                      <Zap className="h-3 w-3 shrink-0" aria-hidden="true" />
                    )}
                    <span>{route.status_badge}</span>
                  </Badge>
                  {isRecommended && route.is_fastest && (
                    <Badge className="border-hc-border bg-hc-elevated text-hc-muted">
                      Fastest
                    </Badge>
                  )}
                </div>

                {!route.is_fastest && (
                  <span className="shrink-0 text-xs font-semibold text-hc-muted tabular-nums">
                    {formatDurationDelta(route.duration_delta_vs_fastest_seconds)}
                  </span>
                )}
              </div>

              {/* Primary trip metrics */}
              <div className="mt-2.5 grid grid-cols-[0.85fr_0.8fr_1.35fr] items-baseline gap-2">
                <div>
                  <span className="block text-[11px] font-medium text-hc-muted">Duration</span>
                  <span className="mt-0.5 block text-[17px] font-bold tracking-tight text-hc-text tabular-nums">
                    {formatDuration(route.duration_seconds)}
                  </span>
                </div>
                <div>
                  <span className="block text-[11px] font-medium text-hc-muted">Distance</span>
                  <span className="mt-0.5 block text-[15px] font-semibold text-hc-text tabular-nums">
                    {Math.round(route.distance_miles).toLocaleString('en-US')} mi
                  </span>
                </div>
                <div>
                  <span className="block text-[11px] font-medium text-hc-muted">
                    Destination ETA
                  </span>
                  <span className="mt-0.5 block whitespace-nowrap text-[13px] font-semibold text-hc-text tabular-nums">
                    {formatTimestampInZone(
                      route.destination_eta_utc,
                      analysis.destination.timezone || originTimezone
                    )}
                  </span>
                </div>
              </div>

              {/* Risk & Coverage telemetry strip */}
              <div className="mt-2.5 grid grid-cols-4 gap-2 rounded-lg bg-hc-elevated/80 px-2.5 py-2 text-[11px] tabular-nums">
                <div>
                  <span className="block text-[10px] font-medium text-hc-muted">Avg risk</span>
                  <span className="font-semibold text-hc-text">
                    {route.summary.average_risk !== null
                      ? route.summary.average_risk.toFixed(2)
                      : 'N/A'}
                    {route.summary.average_risk_is_partial ? '*' : ''}
                  </span>
                </div>
                <div>
                  <span className="block text-[10px] font-medium text-hc-muted">High</span>
                  <span
                    className={`font-semibold ${
                      route.summary.high_miles > 0
                        ? 'text-orange-700 dark:text-orange-400'
                        : 'text-hc-text'
                    }`}
                  >
                    {formatMiles(route.summary.high_miles)}
                  </span>
                </div>
                <div>
                  <span className="block text-[10px] font-medium text-hc-muted">Severe</span>
                  <span
                    className={`font-semibold ${
                      route.summary.severe_miles > 0
                        ? 'text-red-700 dark:text-red-400'
                        : 'text-hc-text'
                    }`}
                  >
                    {formatMiles(route.summary.severe_miles)}
                  </span>
                </div>
                <div>
                  <span className="block text-[10px] font-medium text-hc-muted">Coverage</span>
                  <span
                    className={`font-semibold ${
                      route.summary.is_complete_coverage
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-amber-700 dark:text-amber-400'
                    }`}
                  >
                    {route.summary.coverage_percent.toFixed(0)}%
                  </span>
                </div>
              </div>

              {route.summary.no_travel_miles > 0 && (
                <div className="mt-2 rounded-lg border border-rose-300 bg-rose-50 px-2.5 py-1.5 text-xs font-semibold text-rose-900 tabular-nums dark:border-rose-800 dark:bg-rose-950/60 dark:text-rose-200">
                  No Travel Exposure: {formatMiles(route.summary.no_travel_miles)}
                </div>
              )}

              {/* Segmented risk bar */}
              <div
                className="mt-2.5 flex h-2 w-full gap-0.5 overflow-hidden rounded-full bg-hc-elevated"
                role="img"
                aria-label={`${route.name} weather risk distribution across ${formatMiles(route.distance_miles)}`}
              >
                {shares.map((s) => (
                  <div
                    key={s.key}
                    style={{ width: `${s.pct}%`, backgroundColor: s.meta.color }}
                    title={`${s.meta.label}: ${formatMiles(s.miles)} (${s.pct.toFixed(0)}%)`}
                  />
                ))}
              </div>

              <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-hc-muted">
                <div className="flex flex-wrap gap-2.5 tabular-nums">
                  {RISK_ORDER.map((slug) => {
                    const miles =
                      slug === 'low'
                        ? route.summary.low_miles
                        : slug === 'moderate'
                          ? route.summary.moderate_miles
                          : slug === 'high'
                            ? route.summary.high_miles
                            : slug === 'severe'
                              ? route.summary.severe_miles
                              : slug === 'no_travel'
                                ? route.summary.no_travel_miles
                                : route.summary.unknown_miles;
                    if (miles <= 0.01) return null;
                    return (
                      <span key={slug} className="inline-flex items-center gap-1">
                        <span
                          className="h-2 w-2 rounded-full"
                          style={{ backgroundColor: RISK_META[slug].color }}
                        />
                        {RISK_META[slug].label} {Math.round(miles)} mi
                      </span>
                    );
                  })}
                </div>
                <span
                  className={`font-semibold ${
                    isSelected ? 'text-hc-accent' : 'text-hc-muted group-hover:text-hc-text'
                  }`}
                >
                  {isSelected ? 'Selected' : 'Inspect →'}
                </span>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}
