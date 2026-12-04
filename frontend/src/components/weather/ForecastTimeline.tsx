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
  isAnalysisLoading?: boolean;
  hasOrigin?: boolean;
  hasDestination?: boolean;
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
  isAnalysisLoading = false,
  hasOrigin = false,
  hasDestination = false,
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
    if (hourOffset >= maxHour) {
      setIsPlaying(false);
      return;
    }
    const timer = window.setInterval(() => {
      const next = hourOffset + 1;
      onChangeHour(Math.min(maxHour, next));
      if (next >= maxHour) {
        setIsPlaying(false);
      }
    }, 650);
    return () => window.clearInterval(timer);
  }, [isPlaying, hourOffset, maxHour, corridorData, onChangeHour]);

  const currentIso = corridorData?.timestamps_utc[hourOffset];
  const progressPct = maxHour > 0 ? Math.min(100, Math.max(0, (hourOffset / maxHour) * 100)) : 0;

  let idleGuidance = 'Select your origin to start planning a trip.';
  if (hasOrigin && !hasDestination) {
    idleGuidance = 'Choose your destination to continue.';
  } else if (hasOrigin && hasDestination) {
    idleGuidance = 'Analyze your routes to unlock the 48-hour forecast.';
  }

  const playbackDisabledReason = !corridorData
    ? 'Analyze routes to enable forecast playback'
    : isLoading
      ? 'Loading forecast timeline...'
      : undefined;

  return (
    <section
      aria-label="Corridor weather forecast timeline"
      className="border-t border-hc-border bg-hc-surface px-4 py-3.5 sm:px-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2.5">
          <span className="inline-flex items-center gap-1.5 text-[13px] font-semibold tracking-tight text-hc-text">
            <CloudSun className="h-4 w-4 text-hc-accent" aria-hidden="true" />
            <span>Forecast explorer</span>
          </span>

          <span
            className="rounded-md bg-hc-elevated px-1.5 py-0.5 text-[11px] font-semibold text-hc-muted tabular-nums"
            title="Corridor heatmap window anchored to latest Open-Meteo hourly forecast release; route card rankings are fixed to checkpoint ETAs"
          >
            0–48h
          </span>

          {isAnalysisLoading ? (
            <span
              role="status"
              className="inline-flex items-center gap-1.5 rounded-full border border-hc-accent/30 bg-hc-accent-soft px-2.5 py-0.5 text-[11px] font-medium text-hc-accent"
            >
              <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
              <span>Preparing your route weather forecast...</span>
            </span>
          ) : isLoading ? (
            <span
              role="status"
              className="inline-flex items-center gap-1.5 rounded-full border border-hc-accent/30 bg-hc-accent-soft px-2.5 py-0.5 text-[11px] font-medium text-hc-accent"
            >
              <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
              <span>Loading hourly weather conditions...</span>
            </span>
          ) : error ? (
            <div
              role="alert"
              className="flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-2.5 py-0.5 text-[11px] text-red-700 dark:border-red-900/70 dark:bg-red-950/60 dark:text-red-300"
            >
              <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>Unable to load the weather forecast.</span>
              <button
                type="button"
                onClick={onRetry}
                className="inline-flex items-center gap-1 font-semibold underline hover:opacity-80 focus:outline-none focus:ring-2 focus:ring-red-400/50 rounded"
              >
                <RefreshCw className="h-3 w-3" aria-hidden="true" />
                Retry
              </button>
            </div>
          ) : corridorData ? (
            <span className="hidden text-xs text-hc-muted sm:inline">
              Explore weather conditions over the next 48 hours.
            </span>
          ) : null}
        </div>

        <div className="text-xs text-hc-muted">
          {currentIso ? (
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-md bg-hc-text px-2 py-0.5 font-mono text-[11px] font-semibold text-hc-surface tabular-nums">
                +{hourOffset}h
              </span>
              <span className="text-[13px] font-semibold text-hc-text tabular-nums">
                {formatTimestampInZone(currentIso, originTimezone)}
              </span>
              <span className="hidden text-[11px] text-hc-muted tabular-nums sm:inline">
                ({formatUtcTimestamp(currentIso)})
              </span>
            </div>
          ) : (
            <span className="text-xs text-hc-muted">{idleGuidance}</span>
          )}
        </div>
      </div>

      <div className="mt-3 flex items-start gap-3">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={!corridorData || isLoading}
            onClick={() => {
              if (hourOffset >= maxHour) {
                onChangeHour(0);
                setIsPlaying(true);
              } else {
                setIsPlaying((p) => !p);
              }
            }}
            aria-label={isPlaying ? 'Pause forecast playback' : 'Play forecast playback'}
            title={playbackDisabledReason || (isPlaying ? 'Pause forecast playback' : 'Play forecast playback')}
            className={`flex h-9 w-9 items-center justify-center rounded-lg border transition focus:outline-none focus:ring-2 focus:ring-hc-accent/30 disabled:cursor-not-allowed disabled:opacity-40 ${
              isPlaying
                ? 'border-hc-accent bg-hc-accent-soft text-hc-accent'
                : 'border-hc-border bg-hc-surface text-hc-text hover:border-hc-border-strong hover:bg-hc-elevated'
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
            title={playbackDisabledReason || (hourOffset === 0 ? 'Already at forecast hour 0' : 'Reset timeline to hour 0')}
            className="flex h-9 w-9 items-center justify-center rounded-lg border border-hc-border bg-hc-surface text-hc-muted transition hover:border-hc-border-strong hover:bg-hc-elevated hover:text-hc-text focus:outline-none focus:ring-2 focus:ring-hc-accent/30 disabled:cursor-not-allowed disabled:opacity-40"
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
            title={playbackDisabledReason || `Hour offset +${hourOffset}h`}
            style={{
              background: corridorData
                ? `linear-gradient(to right, var(--hc-accent) 0%, var(--hc-accent) ${progressPct}%, var(--hc-border) ${progressPct}%, var(--hc-border) 100%)`
                : 'var(--hc-border)',
            }}
            onChange={(e) => {
              setIsPlaying(false);
              onChangeHour(Number(e.target.value));
            }}
            onKeyDown={(e) => {
              if (e.key === ' ' && corridorData) {
                e.preventDefault();
                if (hourOffset >= maxHour) {
                  onChangeHour(0);
                  setIsPlaying(true);
                } else {
                  setIsPlaying((p) => !p);
                }
              }
            }}
            className="hc-slider w-full"
          />

          <div className="mt-1.5 flex items-center justify-between text-[11px] font-medium text-hc-muted tabular-nums">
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
                      ? 'font-semibold text-hc-accent'
                      : 'text-hc-muted hover:text-hc-text disabled:text-hc-muted/60'
                  }`}
                >
                  <span className="h-1 w-px bg-hc-border-strong" aria-hidden="true" />
                  <span>{tick}h</span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {corridorData && (
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-hc-muted">
          <span>
            {corridorData.coverage.point_count} sampled points (±
            {corridorData.coverage.corridor_half_width_miles} mi corridor) · anchored to{' '}
            {formatTimestampInZone(corridorData.forecast_reference_time_utc, originTimezone)}
          </span>
          <span className="tabular-nums">
            {corridorData.coverage.coverage_percent.toFixed(0)}% Open-Meteo coverage
          </span>
        </div>
      )}
    </section>
  );
}
