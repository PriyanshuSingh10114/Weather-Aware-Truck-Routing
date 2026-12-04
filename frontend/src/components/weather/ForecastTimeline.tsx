import { AlertCircle, Loader2, Pause, Play, RefreshCw, RotateCcw } from 'lucide-react';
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

  return (
    <div
      aria-label="Corridor weather forecast timeline"
      className="border-t border-slate-200 bg-white px-4 py-2.5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="text-xs font-semibold text-slate-900">
            Corridor Heatmap Explorer (0–48h)
          </span>
          {isLoading && (
            <span className="inline-flex items-center gap-1 rounded-full bg-blue-50 px-2 py-0.5 text-[11px] font-medium text-blue-700">
              <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
              Loading corridor forecast...
            </span>
          )}
          {error && (
            <div className="flex items-center gap-2 rounded-md bg-red-50 px-2 py-0.5 text-[11px] text-red-700">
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
          )}
        </div>

        <div className="text-xs text-slate-600">
          {currentIso ? (
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-slate-800">
                +{hourOffset}h
              </span>
              <span className="font-medium text-slate-900">
                {formatTimestampInZone(currentIso, originTimezone)}
              </span>
              <span className="hidden text-[11px] text-slate-500 sm:inline">
                ({formatUtcTimestamp(currentIso)})
              </span>
            </div>
          ) : (
            <span className="text-[11px] text-slate-400">
              Analyze a trip to load 48-hour corridor heatmap
            </span>
          )}
        </div>
      </div>

      <div className="mt-2 flex items-center gap-3">
        <div className="flex items-center gap-1">
          <button
            type="button"
            disabled={!corridorData || isLoading}
            onClick={() => setIsPlaying((p) => !p)}
            aria-label={isPlaying ? 'Pause forecast playback' : 'Play forecast playback'}
            className="flex h-7 w-7 items-center justify-center rounded-md border border-slate-200 bg-slate-50 text-slate-700 transition hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-40"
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
            className="flex h-7 w-7 items-center justify-center rounded-md border border-slate-200 bg-slate-50 text-slate-700 transition hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>

        <div className="flex flex-1 items-center gap-2">
          <span className="text-[11px] font-medium text-slate-500">0h</span>
          <input
            type="range"
            min={0}
            max={maxHour}
            step={1}
            value={hourOffset}
            disabled={!corridorData}
            aria-label="Forecast hour offset from 0 to 48 hours"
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
            className="h-2 w-full cursor-pointer appearance-none rounded-lg bg-slate-200 accent-blue-600 disabled:cursor-not-allowed disabled:opacity-50"
          />
          <span className="text-[11px] font-medium text-slate-500">48h</span>
        </div>
      </div>

      <div className="mt-1 flex flex-wrap items-center justify-between gap-2 text-[10px] text-slate-500">
        <span>
          Timeline explores corridor weather across the next 48 hours; route recommendations remain
          anchored to each checkpoint&apos;s scheduled arrival ETA.
        </span>
        {corridorData && (
          <span>
            Grid: {corridorData.coverage.point_count} sampled points (±
            {corridorData.coverage.corridor_half_width_miles} mi corridor,{' '}
            {corridorData.coverage.coverage_percent.toFixed(0)}% forecast coverage)
          </span>
        )}
      </div>
    </div>
  );
}
