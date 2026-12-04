import { AlertCircle, Clock, Loader2, Pause, Play, RefreshCw, RotateCcw } from 'lucide-react';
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

  // Stop playback when corridor data resets or component unmounts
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
      className="border-t border-[#E2E8F0] bg-white px-4 py-2.5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold tracking-tight text-[#101C2C]">
            0–48h Corridor Forecast Explorer
          </span>

          {isLoading ? (
            <span className="inline-flex items-center gap-1 rounded-full border border-teal-200 bg-[#F0FDFA] px-2 py-0.5 text-[11px] font-medium text-[#0D9488]">
              <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
              <span>Loading 48h corridor grid...</span>
            </span>
          ) : error ? (
            <div className="flex items-center gap-2 rounded-md border border-red-200 bg-red-50 px-2 py-0.5 text-[11px] text-red-700">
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
            <span className="inline-flex items-center gap-1 rounded-full border border-[#E2E8F0] bg-[#F8FAFC] px-2 py-0.5 text-[10px] font-medium text-[#64748B]">
              <Clock className="h-3 w-3 text-[#0D9488]" aria-hidden="true" />
              <span>Preview layer — route rankings use checkpoint ETAs</span>
            </span>
          ) : null}
        </div>

        <div className="text-xs text-[#64748B]">
          {currentIso ? (
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded bg-[#101C2C] px-1.5 py-0.5 font-mono text-[11px] font-semibold text-white tabular-nums">
                +{hourOffset}h
              </span>
              <span className="font-medium text-[#0F172A] tabular-nums">
                {formatTimestampInZone(currentIso, originTimezone)}
              </span>
              <span className="hidden text-[11px] text-[#64748B] tabular-nums sm:inline">
                ({formatUtcTimestamp(currentIso)})
              </span>
            </div>
          ) : (
            <span className="text-[11px] text-[#64748B]">
              Analyze a route to scrub 48h weather evolution
            </span>
          )}
        </div>
      </div>

      <div className="mt-2 flex items-start gap-3">
        <div className="flex items-center gap-1 pt-0.5">
          <button
            type="button"
            disabled={!corridorData || isLoading}
            onClick={() => setIsPlaying((p) => !p)}
            aria-label={isPlaying ? 'Pause forecast playback' : 'Play forecast playback'}
            className={`flex h-8 w-8 items-center justify-center rounded-lg border transition disabled:cursor-not-allowed disabled:opacity-40 ${
              isPlaying
                ? 'border-[#0D9488] bg-[#F0FDFA] text-[#0D9488]'
                : 'border-[#E2E8F0] bg-white text-[#334155] hover:border-[#CBD5E1] hover:bg-[#F8FAFC]'
            }`}
          >
            {isPlaying ? (
              <Pause className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <Play className="h-3.5 w-3.5" aria-hidden="true" />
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
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#E2E8F0] bg-white text-[#334155] transition hover:border-[#CBD5E1] hover:bg-[#F8FAFC] disabled:cursor-not-allowed disabled:opacity-40"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>

        <div className="flex-1 pt-1">
          <div className="relative flex items-center">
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
                  : undefined,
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
          </div>

          <div className="mt-1 flex items-center justify-between text-[10px] font-medium text-[#64748B] tabular-nums">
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
                  className={`rounded px-1 py-0.5 transition disabled:cursor-default ${
                    isActive
                      ? 'font-semibold text-[#0D9488]'
                      : 'hover:text-[#101C2C] disabled:hover:text-[#64748B]'
                  }`}
                >
                  {tick}h
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {corridorData && (
        <div className="mt-1 flex flex-wrap items-center justify-between gap-2 text-[10px] text-[#64748B]">
          <span>
            Corridor grid: {corridorData.coverage.point_count} sampled points (±
            {corridorData.coverage.corridor_half_width_miles} mi buffer)
          </span>
          <span className="tabular-nums">
            {corridorData.coverage.coverage_percent.toFixed(0)}% Open-Meteo coverage
          </span>
        </div>
      )}
    </section>
  );
}
