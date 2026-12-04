import { ChevronDown, ChevronUp, CloudRain, CloudSnow, Search, Wind } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { AnalyzedRoute, RiskSlug, RouteCheckpoint } from '../../types/routing';
import { formatTimestampInZone, formatUtcTimestamp } from '../../utils/datetime';
import { formatMiles } from '../../utils/formatters';
import { RiskBadge } from '../ui/RiskBadge';

interface CheckpointDetailsPanelProps {
  route: AnalyzedRoute;
  originTimezone: string;
  focusedCheckpointId: string | null;
  onSelectCheckpoint: (checkpoint: RouteCheckpoint) => void;
}

type RiskFilter = 'all' | 'elevated' | 'high_plus' | 'load_escalated' | 'unknown';

const ELEVATED_RISKS = new Set<RiskSlug>(['moderate', 'high', 'severe', 'no_travel']);
const HIGH_PLUS_RISKS = new Set<RiskSlug>(['high', 'severe', 'no_travel']);

export function CheckpointDetailsPanel({
  route,
  originTimezone,
  focusedCheckpointId,
  onSelectCheckpoint,
}: CheckpointDetailsPanelProps) {
  const [isExpanded, setIsExpanded] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [riskFilter, setRiskFilter] = useState<RiskFilter>('all');

  const filteredCheckpoints = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return route.checkpoints.filter((cp) => {
      if (riskFilter === 'elevated' && !ELEVATED_RISKS.has(cp.risk.final)) return false;
      if (riskFilter === 'high_plus' && !HIGH_PLUS_RISKS.has(cp.risk.final)) return false;
      if (riskFilter === 'load_escalated' && !cp.risk.load_escalated) return false;
      if (riskFilter === 'unknown' && cp.risk.final !== 'unknown') return false;
      if (!q) return true;
      return (
        String(cp.index).includes(q) ||
        cp.risk.final_label.toLowerCase().includes(q) ||
        cp.risk.explanation.toLowerCase().includes(q)
      );
    });
  }, [route.checkpoints, riskFilter, searchQuery]);

  return (
    <section
      aria-label="Route checkpoint weather details"
      className="border-t border-slate-200/80 bg-white"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 sm:px-6">
        <button
          type="button"
          onClick={() => setIsExpanded((v) => !v)}
          aria-expanded={isExpanded}
          className="flex min-h-[32px] items-center gap-2 text-left text-[13px] font-semibold text-slate-900 transition hover:text-[#0D9488]"
        >
          {isExpanded ? (
            <ChevronDown className="h-4 w-4 text-[#0D9488]" aria-hidden="true" />
          ) : (
            <ChevronUp className="h-4 w-4 text-slate-500" aria-hidden="true" />
          )}
          <span>
            Checkpoint breakdown — {route.name} ({route.checkpoints.length})
          </span>
          <span className="hidden rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-medium text-slate-500 sm:inline">
            ETA: {route.eta_method === 'segment_spans' ? 'Segment spans' : 'Distance proportional'}
          </span>
        </button>

        {isExpanded && (
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search
                className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400"
                aria-hidden="true"
              />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Filter #, risk, reason..."
                aria-label="Filter checkpoints"
                className="h-8 w-44 rounded-md border border-[#E2E8F0] bg-[#F8FAFC] pl-8 pr-2 text-xs text-[#0F172A] placeholder-slate-400 focus:border-[#0D9488] focus:bg-white focus:outline-none"
              />
            </div>

            <div className="flex flex-wrap rounded-md border border-[#E2E8F0] bg-[#F8FAFC] p-0.5 text-[11px]">
              {(
                [
                  ['all', 'All'],
                  ['elevated', 'Mod+'],
                  ['high_plus', 'High+'],
                  ['load_escalated', 'Load+'],
                  ['unknown', 'Unknown'],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setRiskFilter(key)}
                  className={`rounded px-2 py-1 font-medium transition ${
                    riskFilter === key
                      ? 'bg-white text-[#0D9488] shadow-panel'
                      : 'text-[#64748B] hover:text-[#101C2C]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {isExpanded && (
        <div className="hc-scroll max-h-72 overflow-y-auto border-t border-slate-200/80">
          {filteredCheckpoints.length === 0 ? (
            <div className="px-4 py-6 text-center text-xs text-[#64748B]">
              No checkpoints match the active filter.
            </div>
          ) : (
            <>
              {/* Mobile card list (< sm) */}
              <div className="divide-y divide-slate-100 sm:hidden">
                {filteredCheckpoints.map((cp) => {
                  const isFocused = cp.id === focusedCheckpointId;
                  return (
                    <button
                      key={cp.id}
                      type="button"
                      onClick={() => onSelectCheckpoint(cp)}
                      className={`w-full px-4 py-3 text-left transition ${
                        isFocused ? 'bg-[#F0FDFA]' : 'hover:bg-slate-50'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 text-xs">
                          <span className="font-mono font-semibold text-[#101C2C]">
                            CP-{cp.index}
                          </span>
                          <span className="text-[#64748B] tabular-nums">
                            {formatMiles(cp.distance_miles)}
                          </span>
                          <span className="text-[#64748B] tabular-nums">
                            · {formatTimestampInZone(cp.eta_utc, originTimezone)}
                          </span>
                        </div>
                        <RiskBadge
                          risk={cp.risk.final}
                          compact
                          loadEscalated={cp.risk.load_escalated}
                        />
                      </div>
                      <div className="mt-1.5 flex flex-wrap gap-3 text-[11px] text-slate-700 tabular-nums">
                        <span>
                          Wind:{' '}
                          <strong>
                            {cp.weather.wind_speed_mph !== null
                              ? `${cp.weather.wind_speed_mph.toFixed(1)} mph`
                              : 'N/A'}
                          </strong>
                        </span>
                        <span>
                          Rain:{' '}
                          <strong>
                            {cp.weather.rain_in_per_hr !== null
                              ? `${cp.weather.rain_in_per_hr.toFixed(2)} in/h`
                              : 'N/A'}
                          </strong>
                        </span>
                        <span>
                          Snow:{' '}
                          <strong>
                            {cp.weather.snow_in_per_hr !== null
                              ? `${cp.weather.snow_in_per_hr.toFixed(2)} in/h`
                              : 'N/A'}
                          </strong>
                        </span>
                      </div>
                      <p className="mt-1 text-[11px] text-[#64748B]">{cp.risk.explanation}</p>
                    </button>
                  );
                })}
              </div>

              {/* Desktop & tablet table (>= sm) */}
              <table className="hidden w-full border-collapse text-left text-xs sm:table">
                <thead className="sticky top-0 z-10 bg-[#F8FAFC] text-[10px] font-semibold uppercase tracking-wider text-[#64748B]">
                  <tr className="border-b border-[#E2E8F0]">
                    <th className="px-3 py-2">#</th>
                    <th className="px-3 py-2">Mile</th>
                    <th className="px-3 py-2">ETA</th>
                    <th className="px-3 py-2">Wind</th>
                    <th className="px-3 py-2">Rain</th>
                    <th className="px-3 py-2">Snow</th>
                    <th className="px-3 py-2">Risk</th>
                    <th className="px-3 py-2">Assessment</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 tabular-nums">
                  {filteredCheckpoints.map((cp) => {
                    const isFocused = cp.id === focusedCheckpointId;
                    return (
                      <tr
                        key={cp.id}
                        onClick={() => onSelectCheckpoint(cp)}
                        className={`cursor-pointer transition ${
                          isFocused ? 'bg-[#F0FDFA]' : 'hover:bg-slate-50'
                        }`}
                      >
                        <td className="whitespace-nowrap px-3 py-2 font-mono font-semibold text-[#101C2C]">
                          CP-{cp.index}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2 text-slate-700">
                          {formatMiles(cp.distance_miles)}
                        </td>
                        <td
                          className="whitespace-nowrap px-3 py-2 text-slate-700"
                          title={formatUtcTimestamp(cp.eta_utc)}
                        >
                          {formatTimestampInZone(cp.eta_utc, originTimezone)}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2 text-slate-700">
                          <span className="inline-flex items-center gap-1">
                            <Wind className="h-3 w-3 text-slate-400" aria-hidden="true" />
                            {cp.weather.wind_speed_mph !== null
                              ? `${cp.weather.wind_speed_mph.toFixed(1)} mph`
                              : 'N/A'}
                            {cp.weather.wind_gust_mph !== null && (
                              <span className="text-[10px] text-[#64748B]">
                                (g {cp.weather.wind_gust_mph.toFixed(0)})
                              </span>
                            )}
                          </span>
                        </td>
                        <td className="whitespace-nowrap px-3 py-2 text-slate-700">
                          <span className="inline-flex items-center gap-1">
                            <CloudRain className="h-3 w-3 text-slate-400" aria-hidden="true" />
                            {cp.weather.rain_in_per_hr !== null
                              ? `${cp.weather.rain_in_per_hr.toFixed(2)} in/h`
                              : 'N/A'}
                          </span>
                        </td>
                        <td className="whitespace-nowrap px-3 py-2 text-slate-700">
                          <span className="inline-flex items-center gap-1">
                            <CloudSnow className="h-3 w-3 text-slate-400" aria-hidden="true" />
                            {cp.weather.snow_in_per_hr !== null
                              ? `${cp.weather.snow_in_per_hr.toFixed(2)} in/h`
                              : 'N/A'}
                          </span>
                        </td>
                        <td className="whitespace-nowrap px-3 py-2">
                          <RiskBadge
                            risk={cp.risk.final}
                            compact
                            loadEscalated={cp.risk.load_escalated}
                          />
                        </td>
                        <td className="min-w-[220px] px-3 py-2 text-[11px] text-[#64748B]">
                          {cp.risk.explanation}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </>
          )}
        </div>
      )}
    </section>
  );
}
