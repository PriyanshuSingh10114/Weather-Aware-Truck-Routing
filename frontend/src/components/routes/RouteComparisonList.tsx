import {
  AlertOctagon,
  AlertTriangle,
  CheckCircle2,
  Clock,
  Navigation,
  Route as RouteIcon,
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
      {/* Recommendation / Safety Outcome Banner */}
      {recommendation.status === 'recommended' ? (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50/80 p-3">
          <div className="flex items-start gap-2">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" aria-hidden="true" />
            <div className="text-xs leading-relaxed text-emerald-950">
              <p className="font-semibold">Route Recommendation</p>
              <p className="mt-0.5 text-emerald-900">{recommendation.explanation}</p>
            </div>
          </div>
        </div>
      ) : recommendation.status === 'all_unsafe' ? (
        <div
          role="alert"
          className="rounded-lg border border-rose-300 bg-rose-950 p-3.5 text-white shadow-sm"
        >
          <div className="flex items-start gap-2.5">
            <AlertOctagon className="mt-0.5 h-5 w-5 shrink-0 text-rose-300" aria-hidden="true" />
            <div className="text-xs leading-relaxed">
              <p className="font-semibold uppercase tracking-wide text-rose-200">
                No Travel Warning — No Safe Route Available
              </p>
              <p className="mt-1 text-rose-50">{recommendation.explanation}</p>
              {recommendation.advisory_action && (
                <p className="mt-1.5 text-rose-200">{recommendation.advisory_action}</p>
              )}
            </div>
          </div>
        </div>
      ) : (
        <div
          role="alert"
          className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs leading-relaxed text-amber-950"
        >
          <div className="flex items-start gap-2">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />
            <div>
              <p className="font-semibold">Insufficient Forecast Coverage</p>
              <p className="mt-0.5">{recommendation.explanation}</p>
              {recommendation.advisory_action && (
                <p className="mt-1 text-amber-800">{recommendation.advisory_action}</p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Warnings (e.g., fewer than 3 routes or partial coverage) */}
      {warnings.length > 0 && (
        <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-700">
          <div className="flex items-center justify-between font-medium text-slate-800">
            <span>
              Available Routes: {routes_returned} of {routes_requested} requested
            </span>
          </div>
          <ul className="mt-1 list-disc space-y-0.5 pl-4 text-[11px] text-slate-600">
            {warnings.map((w, idx) => (
              <li key={idx}>{w}</li>
            ))}
          </ul>
        </div>
      )}

      {/* Route Cards */}
      <div className="space-y-2.5">
        {routes.map((route) => {
          const isSelected = route.id === selectedRouteId;
          const shares = getSegmentShares(route);

          const statusBadgeClass =
            route.status_badge === 'No Travel'
              ? 'border-rose-900 bg-rose-950 text-white'
              : route.status_badge === 'Recommended'
                ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                : route.status_badge === 'Fastest'
                  ? 'border-blue-200 bg-blue-50 text-blue-800'
                  : route.status_badge === 'Incomplete Forecast'
                    ? 'border-amber-200 bg-amber-50 text-amber-800'
                    : 'border-slate-200 bg-slate-100 text-slate-700';

          return (
            <button
              key={route.id}
              type="button"
              onClick={() => onSelectRoute(route.id)}
              aria-pressed={isSelected}
              className={`w-full rounded-xl border bg-white p-3 text-left transition focus:outline-none focus:ring-2 focus:ring-blue-500 ${
                isSelected
                  ? 'border-blue-600 ring-2 ring-blue-600/20 shadow-sm'
                  : 'border-slate-200 hover:border-slate-300'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span
                    className="inline-block h-3 w-3 rounded-full border border-black/15"
                    style={{ backgroundColor: route.color }}
                    aria-hidden="true"
                  />
                  <span className="text-sm font-semibold text-slate-900">{route.name}</span>
                  <Badge className={statusBadgeClass}>{route.status_badge}</Badge>
                </div>
                <span className="shrink-0 text-[11px] font-medium text-slate-500">
                  {route.is_fastest
                    ? 'Fastest'
                    : formatDurationDelta(route.duration_delta_vs_fastest_seconds)}
                </span>
              </div>

              {/* Primary metrics row */}
              <div className="mt-2.5 grid grid-cols-3 gap-2 text-xs">
                <div>
                  <span className="flex items-center gap-1 text-[11px] text-slate-500">
                    <RouteIcon className="h-3 w-3" aria-hidden="true" />
                    Distance
                  </span>
                  <span className="font-semibold text-slate-900">
                    {formatMiles(route.distance_miles)}
                  </span>
                </div>
                <div>
                  <span className="flex items-center gap-1 text-[11px] text-slate-500">
                    <Clock className="h-3 w-3" aria-hidden="true" />
                    Duration
                  </span>
                  <span className="font-semibold text-slate-900">
                    {formatDuration(route.duration_seconds)}
                  </span>
                </div>
                <div>
                  <span className="flex items-center gap-1 text-[11px] text-slate-500">
                    <Navigation className="h-3 w-3" aria-hidden="true" />
                    Dest. ETA
                  </span>
                  <span className="font-semibold text-slate-900">
                    {formatTimestampInZone(
                      route.destination_eta_utc,
                      analysis.destination.timezone || originTimezone
                    )}
                  </span>
                </div>
              </div>

              {/* Risk mileage breakdown */}
              <div className="mt-2.5 grid grid-cols-4 gap-1.5 rounded-lg bg-slate-50 px-2.5 py-2 text-[11px]">
                <div>
                  <span className="block text-slate-500">Avg Risk</span>
                  <span className="font-semibold text-slate-900">
                    {route.summary.average_risk !== null
                      ? route.summary.average_risk.toFixed(2)
                      : 'N/A'}
                    {route.summary.average_risk_is_partial ? '*' : ''}
                  </span>
                </div>
                <div>
                  <span className="block text-slate-500">High</span>
                  <span className="font-semibold text-orange-700">
                    {formatMiles(route.summary.high_miles)}
                  </span>
                </div>
                <div>
                  <span className="block text-slate-500">Severe</span>
                  <span className="font-semibold text-red-700">
                    {formatMiles(route.summary.severe_miles)}
                  </span>
                </div>
                <div>
                  <span className="block text-slate-500">Coverage</span>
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
                <div className="mt-1.5 rounded bg-rose-50 px-2 py-1 text-[11px] font-semibold text-rose-900">
                  No Travel Exposure: {formatMiles(route.summary.no_travel_miles)}
                </div>
              )}

              {/* Segmented horizontal risk distribution bar */}
              <div
                className="mt-2.5 flex h-2.5 w-full overflow-hidden rounded-full bg-slate-200"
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

              <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-[10px] text-slate-500">
                <div className="flex flex-wrap gap-2">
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
                          className="h-1.5 w-1.5 rounded-full"
                          style={{ backgroundColor: RISK_META[slug].color }}
                        />
                        {RISK_META[slug].shortLabel} {miles.toFixed(0)}mi
                      </span>
                    );
                  })}
                </div>
                <span className="font-medium text-blue-700">
                  {isSelected ? 'Selected' : 'Inspect Route'}
                </span>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}
