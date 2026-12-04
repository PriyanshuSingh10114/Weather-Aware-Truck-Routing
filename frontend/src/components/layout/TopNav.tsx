import { Info, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { HealthResponse } from '../../types/routing';
import { HaulCastLogo } from './HaulCastLogo';

interface TopNavProps {
  health?: HealthResponse;
  healthLoading?: boolean;
  healthError?: boolean;
}

export function TopNav({ health, healthLoading, healthError }: TopNavProps) {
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
    <header className="relative z-30 flex h-16 shrink-0 items-center justify-between border-b border-slate-200/80 bg-white px-4 sm:px-6">
      <div className="flex items-center gap-3">
        <HaulCastLogo className="h-9 w-9 shrink-0" />
        <span className="text-[21px] font-extrabold tracking-[-0.03em] text-slate-950">
          haulcast
        </span>
      </div>

      <div ref={popoverRef} className="relative flex items-center gap-2.5">
        <div
          className="inline-flex h-8 items-center gap-2 rounded-full border border-slate-200/80 bg-slate-50 px-3 text-xs font-medium text-slate-600"
          title={
            health
              ? `Routing: ${health.providers.routing_provider} · Weather: ${health.providers.weather_provider}`
              : 'Checking live routing and weather feeds'
          }
        >
          <span className={`h-2 w-2 rounded-full ${dotClass}`} aria-hidden="true" />
          <span>{statusLabel}</span>
        </div>

        <button
          type="button"
          onClick={() => setShowInfo((v) => !v)}
          aria-expanded={showInfo}
          aria-label="Operational advisory and data sources"
          title="Operational advisory and data sources"
          className={`flex h-9 w-9 items-center justify-center rounded-lg border transition focus:outline-none focus:ring-2 focus:ring-[#0D9488]/30 ${
            showInfo
              ? 'border-[#0D9488] bg-[#F0FDFA] text-[#0D9488]'
              : 'border-slate-200 bg-white text-slate-500 hover:border-slate-300 hover:bg-slate-50 hover:text-slate-900'
          }`}
        >
          <Info className="h-4 w-4" aria-hidden="true" />
        </button>

        {showInfo && (
          <div
            role="dialog"
            aria-label="Advisory and data sources"
            className="absolute right-0 top-11 z-50 w-80 rounded-xl border border-slate-200 bg-white p-4 text-xs leading-relaxed text-slate-600 shadow-float sm:w-96"
          >
            <div className="flex items-start justify-between gap-2">
              <p className="text-[13px] font-semibold text-slate-900">
                Advisory &amp; Data Sources
              </p>
              <button
                type="button"
                onClick={() => setShowInfo(false)}
                aria-label="Close advisory"
                className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
            <p className="mt-2">
              HaulCast risk classifications and route rankings support pre-trip freight planning
              using ETA-aligned hourly forecasts. They do not replace official DOT road closures,
              NWS warnings, permits, or driver judgment.
            </p>
            <div className="mt-3 space-y-1 border-t border-slate-100 pt-2.5 text-[11px] text-slate-500">
              <p>
                <strong className="font-semibold text-slate-700">Routing &amp; Geocoding:</strong>{' '}
                {health?.providers.routing_provider || 'TomTom Commercial Truck Routing'}
              </p>
              <p>
                <strong className="font-semibold text-slate-700">Weather Forecast:</strong>{' '}
                {health?.providers.weather_provider || 'Open-Meteo Forecast API'}
              </p>
              <p>
                <strong className="font-semibold text-slate-700">Basemap:</strong> CARTO Voyager
                &amp; OpenStreetMap contributors
              </p>
            </div>
          </div>
        )}
      </div>
    </header>
  );
}
