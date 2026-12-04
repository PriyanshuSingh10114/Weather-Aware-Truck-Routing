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

type RiskFilter = 'all' | 'elevated' | 'high_plus' | 'unknown';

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
      className="border-t border-slate-200 bg-white"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5">
        <button
          type="button"
          onClick={() => setIsExpanded((v) => !v)}
          aria-expanded={isExpanded}
          className="flex items-center gap-2 text-left text-xs font-semibold text-slate-900 hover:text-blue-700"
        >
          {isExpanded ? (
            <ChevronDown className="h-4 w-4 text-slate-500" aria-hidden="true" />
          ) : (
            <ChevronUp className="h-4 w-4 text-slate-500" aria-hidden="true" />
          )}
          <span>
            Checkpoint Weather Breakdown — {route.name} ({route.checkpoints.length} checkpoints)
          </span>
          <span className="hidden rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-normal text-slate-600 sm:inline">
            ETA basis: {route.eta_method === 'segment_spans' ? 'Road segment spans' : 'Distance proportional'}
          </span>
        </button>

        {isExpanded && (
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search
                className="pointer-events-none absolute left-2 top-1.5 h-3.5 w-3.5 text-slate-400"
                aria-hidden="true"
              />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Filter #, risk, reason..."
                aria-label="Filter checkpoints"
                className="w-40 rounded-md border border-slate-200 bg-slate-50 py-1 pl-7 pr-2 text-xs text-slate-800 placeholder-slate-400 focus:border-blue-500 focus:bg-white focus:outline-none"
              />
            </div>

            <div className="flex rounded-md border border-slate-200 bg-slate-50 p-0.5 text-[11px]">
              {(
                [
                  ['all', 'All'],
                  ['elevated', 'Mod+'],
                  ['high_plus', 'High+'],
                  ['unknown', 'Unknown'],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setRiskFilter(key)}
                  className={`rounded px-2 py-0.5 font-medium transition ${
                    riskFilter === key
                      ? 'bg-white text-blue-700 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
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
        <div className="max-h-64 overflow-y-auto border-t border-slate-100">
          {filteredCheckpoints.length === 0 ? (
            <div className="px-4 py-6 text-center text-xs text-slate-500">
              No checkpoints match the active filter.
            </div>
          ) : (
            <table className="w-full border-collapse text-left text-xs">
              <thead className="sticky top-0 z-10 bg-slate-50 text-[11px] font-semibold text-slate-600">
                <tr className="border-b border-slate-200">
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
              <tbody className="divide-y divide-slate-100">
                {filteredCheckpoints.map((cp) => {
                  const isFocused = cp.id === focusedCheckpointId;
                  return (
                    <tr
                      key={cp.id}
                      onClick={() => onSelectCheckpoint(cp)}
                      className={`cursor-pointer transition ${
                        isFocused ? 'bg-blue-50/90' : 'hover:bg-slate-50'
                      }`}
                    >
                      <td className="whitespace-nowrap px-3 py-2 font-mono font-semibold text-slate-800">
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
                      <td className="min-w-[220px] px-3 py-2 text-[11px] text-slate-600">
                        {cp.risk.explanation}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      )}
    </section>
  );
}
