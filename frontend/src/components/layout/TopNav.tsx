import { Info, Moon, Sun, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useTheme } from '../../hooks/useTheme';
import type { ThemePreference } from '../../utils/theme';
import type { HealthResponse } from '../../types/routing';
import { HaulCastLogo } from './HaulCastLogo';

interface TopNavProps {
  health?: HealthResponse;
  healthLoading?: boolean;
  healthError?: boolean;
  onResetApp?: () => void;
}

const THEME_OPTIONS: {
  value: ThemePreference;
  label: string;
  Icon: typeof Sun;
}[] = [
  { value: 'light', label: 'Light mode', Icon: Sun },
  { value: 'dark', label: 'Dark mode', Icon: Moon },
];

export function TopNav({ health, healthLoading, healthError, onResetApp }: TopNavProps) {
  const { preference, setPreference } = useTheme();
  const [showInfo, setShowInfo] = useState(false);
  const popoverRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!showInfo) return;
    function handleOutside(e: MouseEvent) {
      if (popoverRef.current && !popoverRef.current.contains(e.target as Node)) {
        setShowInfo(false);
      }
    }
    function handleEsc(e: KeyboardEvent) {
      if (e.key === 'Escape') setShowInfo(false);
    }
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [showInfo]);

  const routingReady = Boolean(health?.status === 'ok' && health.providers.routing_configured);

  let statusLabel = 'Checking feeds';
  let dotClass = 'bg-slate-400';

  if (healthError) {
    statusLabel = 'Feeds offline';
    dotClass = 'bg-red-500';
  } else if (!healthLoading && health) {
    if (routingReady) {
      statusLabel = 'Live feeds';
      dotClass = 'bg-emerald-500';
    } else {
      statusLabel = 'Key missing';
      dotClass = 'bg-amber-500';
    }
  }

  return (
    <header className="relative z-30 flex h-16 shrink-0 items-center justify-between border-b border-hc-border bg-hc-surface px-4 sm:px-6">
      <button
        type="button"
        onClick={onResetApp}
        aria-label="HaulCast home — reset trip planner"
        title="Reset HaulCast to initial state"
        className="group flex items-center gap-3 rounded-xl px-1 py-1 text-left transition hover:opacity-85 focus:outline-none focus:ring-2 focus:ring-hc-accent/40"
      >
        <HaulCastLogo className="h-9 w-9 shrink-0 transition-transform group-hover:scale-[1.03]" />
        <span className="text-[21px] font-extrabold tracking-[-0.03em] text-hc-text">
          haulcast
        </span>
      </button>

      <div ref={popoverRef} className="relative flex items-center gap-2">
        <div
          className="inline-flex h-8 items-center gap-2 rounded-full border border-hc-border bg-hc-elevated px-2.5 text-xs font-medium text-hc-muted sm:px-3"
          title={
            health
              ? `Routing: ${health.providers.routing_provider} · Weather: ${health.providers.weather_provider}`
              : 'Checking live routing and weather feeds'
          }
        >
          <span className={`h-2 w-2 rounded-full ${dotClass}`} aria-hidden="true" />
          <span className="hidden xs:inline sm:inline">{statusLabel}</span>
        </div>

        {/* Theme Switcher */}
        <div
          role="radiogroup"
          aria-label="Color theme"
          className="flex h-9 items-center gap-0.5 rounded-lg border border-hc-border bg-hc-elevated p-0.5"
        >
          {THEME_OPTIONS.map(({ value, label, Icon }) => {
            const active = preference === value;
            return (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={active}
                aria-label={label}
                title={label}
                onClick={() => setPreference(value)}
                className={`flex h-7 w-7 items-center justify-center rounded-md transition focus:outline-none focus:ring-2 focus:ring-hc-accent/40 ${
                  active
                    ? 'bg-hc-surface text-hc-accent shadow-panel'
                    : 'text-hc-muted hover:text-hc-text'
                }`}
              >
                <Icon className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={() => setShowInfo((v) => !v)}
          aria-expanded={showInfo}
          aria-label="Operational advisory and data sources"
          title="Operational advisory and data sources"
          className={`flex h-9 w-9 items-center justify-center rounded-lg border transition focus:outline-none focus:ring-2 focus:ring-hc-accent/30 ${
            showInfo
              ? 'border-hc-accent bg-hc-accent-soft text-hc-accent'
              : 'border-hc-border bg-hc-surface text-hc-muted hover:border-hc-border-strong hover:bg-hc-elevated hover:text-hc-text'
          }`}
        >
          <Info className="h-4 w-4" aria-hidden="true" />
        </button>

        {showInfo && (
          <div
            role="dialog"
            aria-label="Advisory and data sources"
            className="absolute right-0 top-11 z-50 w-80 rounded-xl border border-hc-border bg-hc-surface p-4 text-xs leading-relaxed text-hc-muted shadow-float sm:w-96"
          >
            <div className="flex items-start justify-between gap-2">
              <p className="text-[13px] font-semibold text-hc-text">
                Advisory &amp; Data Sources
              </p>
              <button
                type="button"
                onClick={() => setShowInfo(false)}
                aria-label="Close advisory"
                className="rounded-md p-1 text-hc-muted hover:bg-hc-elevated hover:text-hc-text"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
            <p className="mt-2">
              HaulCast risk classifications and route rankings support pre-trip freight planning
              using ETA-aligned hourly forecasts. They do not replace official DOT road closures,
              NWS warnings, permits, or driver judgment.
            </p>
            <div className="mt-3 space-y-1 border-t border-hc-border pt-2.5 text-[11px] text-hc-muted">
              <p>
                <strong className="font-semibold text-hc-text">Routing &amp; Geocoding:</strong>{' '}
                {health?.providers.routing_provider || 'TomTom Commercial Truck Routing'}
              </p>
              <p>
                <strong className="font-semibold text-hc-text">Weather Forecast:</strong>{' '}
                {health?.providers.weather_provider || 'Open-Meteo Forecast API'}
              </p>
              <p>
                <strong className="font-semibold text-hc-text">Basemap:</strong> OpenFreeMap ·
                OpenMapTiles · OpenStreetMap contributors
              </p>
            </div>
          </div>
        )}
      </div>
    </header>
  );
}
