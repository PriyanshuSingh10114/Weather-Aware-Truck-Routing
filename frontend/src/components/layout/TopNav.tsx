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

  let statusText = 'Checking live feeds';
  let dotClass = 'bg-slate-400';
  let pillClass = 'border-slate-700 bg-[#18283E] text-slate-300';

  if (healthError) {
    statusText = 'Service unreachable';
    dotClass = 'bg-red-400';
    pillClass = 'border-red-900/70 bg-red-950/60 text-red-200';
  } else if (!healthLoading && health) {
    if (routingReady) {
      statusText = 'Live feeds active';
      dotClass = 'bg-emerald-400';
      pillClass = 'border-emerald-800/70 bg-emerald-950/40 text-emerald-200';
    } else {
      statusText = 'Routing key missing';
      dotClass = 'bg-amber-400';
      pillClass = 'border-amber-800/70 bg-amber-950/40 text-amber-200';
    }
  }

  return (
    <header className="relative z-30 flex h-13 shrink-0 items-center justify-between border-b border-slate-800/90 bg-[#101C2C] px-4 py-2 text-white">
      <div className="flex items-center gap-3">
        <HaulCastLogo className="h-8 w-8 shrink-0" />
        <div className="flex flex-col sm:flex-row sm:items-baseline sm:gap-2.5">
          <span className="text-[15px] font-semibold tracking-tight text-white">HaulCast</span>
          <span className="hidden text-xs text-slate-400 sm:inline">
            Weather intelligence for every mile
          </span>
        </div>
      </div>

      <div ref={popoverRef} className="relative flex items-center gap-2">
        <div
          className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium ${pillClass}`}
          title={
            health
              ? `Routing: ${health.providers.routing_provider} · Weather: ${health.providers.weather_provider}`
              : 'Verifying live data feeds'
          }
        >
          <span className={`h-1.5 w-1.5 rounded-full ${dotClass}`} aria-hidden="true" />
          <span>{statusText}</span>
        </div>

        <button
          type="button"
          onClick={() => setShowInfo((v) => !v)}
          aria-expanded={showInfo}
          aria-label="Operational advisory and data sources"
          className="inline-flex h-8 items-center gap-1.5 rounded-md border border-slate-700/90 bg-[#18283E] px-2.5 text-xs font-medium text-slate-200 transition hover:border-slate-600 hover:bg-slate-800 focus:outline-none focus:ring-2 focus:ring-[#0D9488]"
        >
          <Info className="h-3.5 w-3.5 text-teal-400" aria-hidden="true" />
          <span className="hidden md:inline">Advisory &amp; Sources</span>
        </button>

        {showInfo && (
          <div
            role="dialog"
            aria-label="Advisory and data sources"
            className="absolute right-0 top-10 z-50 w-80 rounded-lg border border-slate-200 bg-white p-4 text-xs leading-relaxed text-slate-700 shadow-float sm:w-96"
          >
            <div className="flex items-start justify-between gap-2">
              <p className="font-semibold text-[#101C2C]">Operational Advisory</p>
              <button
                type="button"
                onClick={() => setShowInfo(false)}
                aria-label="Close advisory"
                className="rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
            <p className="mt-1.5 text-slate-600">
              HaulCast risk ratings and route rankings are advisory planning tools derived from
              sampled hourly forecasts at checkpoint ETAs. They do not replace official DOT
              closures, NWS warnings, bridge/weight permits, or professional driver judgment.
            </p>
            <div className="mt-3 border-t border-slate-100 pt-2.5 text-[11px] text-slate-500">
              <p>
                <strong className="font-medium text-slate-700">Routing &amp; Search:</strong>{' '}
                {health?.providers.routing_provider || 'TomTom Commercial Truck Routing'}
              </p>
              <p className="mt-0.5">
                <strong className="font-medium text-slate-700">Hourly Weather:</strong>{' '}
                {health?.providers.weather_provider || 'Open-Meteo Forecast API'}
              </p>
              <p className="mt-0.5">
                <strong className="font-medium text-slate-700">Basemap:</strong> OpenFreeMap
                Positron &amp; OpenStreetMap contributors
              </p>
            </div>
          </div>
        )}
      </div>
    </header>
  );
}
