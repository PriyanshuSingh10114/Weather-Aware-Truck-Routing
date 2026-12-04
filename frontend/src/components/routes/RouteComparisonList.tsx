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
        <div className="rounded-xl border border-teal-200/90 bg-[#F0FDFA]/80 p-3.5">
          <div className="flex items-start gap-3">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#0D9488] text-white">
              <ShieldCheck className="h-4 w-4" aria-hidden="true" />
            </div>
            <div className="min-w-0 text-xs leading-relaxed">
              <p className="text-[13px] font-bold tracking-tight text-slate-950">
                Recommended corridor decision
              </p>
              <p className="mt-1 text-slate-700">{recommendation.explanation}</p>
            </div>
          </div>
        </div>
      ) : recommendation.status === 'all_unsafe' ? (
        <div
          role="alert"
          className="rounded-xl border border-rose-900 bg-[#7F1D1D] p-4 text-white shadow-card"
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
          className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-xs leading-relaxed text-amber-950"
        >
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />
            <div>
              <p className="text-[13px] font-semibold">Insufficient forecast coverage</p>
              <p className="mt-1">{recommendation.explanation}</p>
              {recommendation.advisory_action && (
                <p className="mt-1.5 font-medium text-amber-800">{recommendation.advisory_action}</p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Corridor Coverage / Route Count Advisories */}
      {warnings.length > 0 && (
        <div className="rounded-xl border border-slate-200/90 bg-slate-50/70 px-3.5 py-2.5 text-xs text-slate-600">
          <p className="font-semibold text-slate-900">
            Available routes: {routes_returned} of {routes_requested} requested
          </p>
          <ul className="mt-1 list-disc space-y-0.5 pl-4 text-[11px] text-slate-500">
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
                ? 'border-[#0D9488] bg-[#0D9488] text-white font-semibold'
                : isFastestOnly
                  ? 'border-amber-200 bg-amber-50 text-amber-800 font-semibold'
                  : 'border-slate-200 bg-slate-100 text-slate-600 font-medium';

          const cardToneClass = isSelected
            ? isRecommended
              ? 'border-[#0D9488] bg-white ring-2 ring-[#0D9488]/20 shadow-card'
              : 'border-slate-900 bg-white ring-2 ring-slate-900/10 shadow-card'
            : isRecommended
              ? 'border-teal-300 bg-[#F0FDFA]/30 hover:border-[#0D9488]'
              : 'border-slate-200/90 bg-white hover:border-slate-300';

          return (
            <button
              key={route.id}
              type="button"
              onClick={() => onSelectRoute(route.id)}
              aria-pressed={isSelected}
              className={`group w-full rounded-xl border p-3.5 text-left transition focus:outline-none focus:ring-2 focus:ring-[#0D9488]/30 ${cardToneClass}`}
            >
              {/* Header row */}
              <div className="flex items-start justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span
                    className="inline-block h-2.5 w-2.5 rounded-full"
                    style={{ backgroundColor: route.color }}
                    aria-hidden="true"
                  />
                  <span className="text-[15px] font-bold tracking-tight text-slate-950">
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
                    <Badge className="border-slate-200 bg-white text-slate-600">Fastest</Badge>
                  )}
                </div>

                {!route.is_fastest && (
                  <span className="shrink-0 text-xs font-semibold text-slate-500 tabular-nums">
                    {formatDurationDelta(route.duration_delta_vs_fastest_seconds)}
                  </span>
                )}
              </div>

              {/* Primary trip metrics */}
              <div className="mt-3 grid grid-cols-[0.85fr_0.8fr_1.35fr] items-baseline gap-2">
                <div>
                  <span className="block text-[11px] font-medium text-slate-500">Duration</span>
                  <span className="mt-0.5 block text-[17px] font-bold tracking-tight text-slate-950 tabular-nums">
                    {formatDuration(route.duration_seconds)}
                  </span>
                </div>
                <div>
                  <span className="block text-[11px] font-medium text-slate-500">Distance</span>
                  <span className="mt-0.5 block text-[15px] font-semibold text-slate-800 tabular-nums">
                    {Math.round(route.distance_miles).toLocaleString('en-US')} mi
                  </span>
                </div>
                <div>
                  <span className="block text-[11px] font-medium text-slate-500">
                    Destination ETA
                  </span>
                  <span className="mt-0.5 block whitespace-nowrap text-[13px] font-semibold text-slate-800 tabular-nums">
                    {formatTimestampInZone(
                      route.destination_eta_utc,
                      analysis.destination.timezone || originTimezone
                    )}
                  </span>
                </div>
              </div>

              {/* Risk & Coverage telemetry strip */}
              <div className="mt-3 grid grid-cols-4 gap-2 rounded-lg bg-slate-50 px-2.5 py-2 text-[11px] tabular-nums">
                <div>
                  <span className="block text-[10px] font-medium text-slate-500">Avg risk</span>
                  <span className="font-semibold text-slate-900">
                    {route.summary.average_risk !== null
                      ? route.summary.average_risk.toFixed(2)
                      : 'N/A'}
                    {route.summary.average_risk_is_partial ? '*' : ''}
                  </span>
                </div>
                <div>
                  <span className="block text-[10px] font-medium text-slate-500">High</span>
                  <span
                    className={`font-semibold ${
                      route.summary.high_miles > 0 ? 'text-orange-700' : 'text-slate-700'
                    }`}
                  >
                    {formatMiles(route.summary.high_miles)}
                  </span>
                </div>
                <div>
                  <span className="block text-[10px] font-medium text-slate-500">Severe</span>
                  <span
                    className={`font-semibold ${
                      route.summary.severe_miles > 0 ? 'text-red-700' : 'text-slate-700'
                    }`}
                  >
                    {formatMiles(route.summary.severe_miles)}
                  </span>
                </div>
                <div>
                  <span className="block text-[10px] font-medium text-slate-500">Coverage</span>
                  <span
                    className={`font-semibold ${
                      route.summary.is_complete_coverage ? 'text-emerald-700' : 'text-amber-700'
                    }`}
                  >
                    {route.summary.coverage_percent.toFixed(0)}%
                  </span>
                </div>
              </div>

              {route.summary.no_travel_miles > 0 && (
                <div className="mt-2 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-xs font-semibold text-rose-900 tabular-nums">
                  No Travel Exposure: {formatMiles(route.summary.no_travel_miles)}
                </div>
              )}

              {/* Segmented risk bar */}
              <div
                className="mt-3 flex h-2 w-full gap-0.5 overflow-hidden rounded-full bg-slate-100"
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

              <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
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
                    isSelected ? 'text-[#0D9488]' : 'text-slate-500 group-hover:text-slate-900'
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
