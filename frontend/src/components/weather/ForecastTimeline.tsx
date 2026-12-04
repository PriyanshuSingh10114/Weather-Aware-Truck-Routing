import {
  AlertCircle,
  CloudSun,
  Loader2,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import type { CorridorForecastResponse } from '../../types/routing';
import { formatTimestampInZone, formatUtcTimestamp } from '../../utils/datetime';

interface ForecastTimelineProps {
  corridorData?: CorridorForecastResponse;
  isLoading: boolean;
  error: Error | null;
  onRetry: () => void;
  hourOffset: number;
  onChangeHour: (hour: number) => void;
  originTimezone: string;
}

const HOUR_TICKS = [0, 12, 24, 36, 48] as const;

export function ForecastTimeline({
  corridorData,
  isLoading,
  error,
  onRetry,
  hourOffset,
  onChangeHour,
  originTimezone,
}: ForecastTimelineProps) {
  const [isPlaying, setIsPlaying] = useState(false);

  const maxHour = corridorData ? Math.max(0, corridorData.timestamps_utc.length - 1) : 48;

  useEffect(() => {
    setIsPlaying(false);
  }, [corridorData?.forecast_reference_time_utc]);

  useEffect(() => {
    if (!isPlaying || !corridorData) return;
    const timer = window.setInterval(() => {
      onChangeHour(hourOffset >= maxHour ? 0 : hourOffset + 1);
    }, 650);
    return () => window.clearInterval(timer);
  }, [isPlaying, hourOffset, maxHour, corridorData, onChangeHour]);

  const currentIso = corridorData?.timestamps_utc[hourOffset];
  const progressPct = maxHour > 0 ? Math.min(100, Math.max(0, (hourOffset / maxHour) * 100)) : 0;

  return (
    <section
      aria-label="Corridor weather forecast timeline"
      className="border-t border-slate-200/80 bg-white px-4 py-3.5 sm:px-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2.5">
          <span className="inline-flex items-center gap-1.5 text-[13px] font-semibold tracking-tight text-slate-900">
            <CloudSun className="h-4 w-4 text-[#0D9488]" aria-hidden="true" />
            <span>Forecast explorer</span>
          </span>

          <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[11px] font-semibold text-slate-600 tabular-nums">
            0–48h
          </span>

          {isLoading ? (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-teal-200 bg-[#F0FDFA] px-2.5 py-0.5 text-[11px] font-medium text-[#0D9488]">
              <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
              <span>Loading 48h corridor grid...</span>
            </span>
          ) : error ? (
            <div className="flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-2.5 py-0.5 text-[11px] text-red-700">
              <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{error.message || 'Corridor forecast unavailable.'}</span>
              <button
                type="button"
                onClick={onRetry}
                className="inline-flex items-center gap-1 font-semibold underline hover:text-red-900"
              >
                <RefreshCw className="h-3 w-3" aria-hidden="true" />
                Retry
              </button>
            </div>
          ) : corridorData ? (
            <span className="hidden text-xs text-slate-500 sm:inline">
              Map preview · route rankings fixed to checkpoint ETAs
            </span>
          ) : null}
        </div>

        <div className="text-xs text-slate-500">
          {currentIso ? (
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-md bg-slate-900 px-2 py-0.5 font-mono text-[11px] font-semibold text-white tabular-nums">
                +{hourOffset}h
              </span>
              <span className="text-[13px] font-semibold text-slate-900 tabular-nums">
                {formatTimestampInZone(currentIso, originTimezone)}
              </span>
              <span className="hidden text-[11px] text-slate-400 tabular-nums sm:inline">
                ({formatUtcTimestamp(currentIso)})
              </span>
            </div>
          ) : (
            <span className="text-xs text-slate-400">
              Select a route pair to explore 48-hour forecast shifts
            </span>
          )}
        </div>
      </div>

      <div className="mt-3 flex items-start gap-3">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={!corridorData || isLoading}
            onClick={() => setIsPlaying((p) => !p)}
            aria-label={isPlaying ? 'Pause forecast playback' : 'Play forecast playback'}
            className={`flex h-9 w-9 items-center justify-center rounded-lg border transition focus:outline-none focus:ring-2 focus:ring-[#0D9488]/25 disabled:cursor-not-allowed disabled:opacity-40 ${
              isPlaying
                ? 'border-[#0D9488] bg-[#F0FDFA] text-[#0D9488]'
                : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50'
            }`}
          >
            {isPlaying ? (
              <Pause className="h-4 w-4" aria-hidden="true" />
            ) : (
              <Play className="h-4 w-4" aria-hidden="true" />
            )}
          </button>
          <button
            type="button"
            disabled={!corridorData || isLoading || hourOffset === 0}
            onClick={() => {
              setIsPlaying(false);
              onChangeHour(0);
            }}
            aria-label="Reset timeline to hour 0"
            className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition hover:border-slate-300 hover:bg-slate-50 hover:text-slate-950 focus:outline-none focus:ring-2 focus:ring-[#0D9488]/25 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <RotateCcw className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="flex-1 pt-1.5">
          <input
            type="range"
            min={0}
            max={maxHour}
            step={1}
            value={hourOffset}
            disabled={!corridorData}
            aria-label="Forecast hour offset from 0 to 48 hours"
            style={{
              background: corridorData
                ? `linear-gradient(to right, #0D9488 0%, #0D9488 ${progressPct}%, #E2E8F0 ${progressPct}%, #E2E8F0 100%)`
                : '#E2E8F0',
            }}
            onChange={(e) => {
              setIsPlaying(false);
              onChangeHour(Number(e.target.value));
            }}
            onKeyDown={(e) => {
              if (e.key === ' ' && corridorData) {
                e.preventDefault();
                setIsPlaying((p) => !p);
              }
            }}
            className="hc-slider w-full"
          />

          <div className="mt-1.5 flex items-center justify-between text-[11px] font-medium text-slate-400 tabular-nums">
            {HOUR_TICKS.map((tick) => {
              const isActive = Math.abs(hourOffset - tick) <= 1 && Boolean(corridorData);
              const disabledTick = !corridorData || tick > maxHour;
              return (
                <button
                  key={tick}
                  type="button"
                  disabled={disabledTick}
                  onClick={() => {
                    setIsPlaying(false);
                    onChangeHour(Math.min(tick, maxHour));
                  }}
                  className={`flex flex-col items-center gap-0.5 rounded px-1 transition disabled:cursor-default ${
                    isActive
                      ? 'font-semibold text-[#0D9488]'
                      : 'text-slate-500 hover:text-slate-900 disabled:text-slate-400'
                  }`}
                >
                  <span className="h-1 w-px bg-slate-300" aria-hidden="true" />
                  <span>{tick}h</span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {corridorData && (
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
          <span>
            {corridorData.coverage.point_count} sampled points (±
            {corridorData.coverage.corridor_half_width_miles} mi corridor)
          </span>
          <span className="tabular-nums">
            {corridorData.coverage.coverage_percent.toFixed(0)}% Open-Meteo coverage
          </span>
        </div>
      )}
    </section>
  );
}
