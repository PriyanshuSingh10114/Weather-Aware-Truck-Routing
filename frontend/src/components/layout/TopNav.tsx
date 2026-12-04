import { Info, Shield, Truck } from 'lucide-react';
import { useState } from 'react';
import type { HealthResponse } from '../../types/routing';

interface TopNavProps {
  health?: HealthResponse;
  healthError?: boolean;
}

export function TopNav({ health, healthError }: TopNavProps) {
  const [showDisclaimer, setShowDisclaimer] = useState(false);

  const routingReady = health?.providers.routing_configured;
  const routingLabel = health?.providers.routing_provider
    ? `${health.providers.routing_provider} + Open-Meteo`
    : 'Commercial Truck Routing + Open-Meteo';

  return (
    <header className="relative z-30 flex h-14 shrink-0 items-center justify-between border-b border-slate-800 bg-slate-900 px-4 text-white">
      <div className="flex items-center gap-3">
        <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-600 shadow-sm">
          <Shield className="h-4 w-4 text-white" aria-hidden="true" />
        </div>
        <div>
          <div className="flex items-center gap-2">
            <span className="text-sm font-semibold tracking-tight text-white">RouteShield</span>
            <span className="hidden rounded bg-slate-800 px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wider text-slate-300 sm:inline-block">
              Freight Weather Ops
            </span>
          </div>
          <p className="hidden text-[11px] text-slate-400 sm:block">
            Commercial truck routing with ETA-aligned weather risk analysis
          </p>
        </div>
      </div>

      <div className="flex items-center gap-2.5">
        <div className="hidden items-center gap-1.5 rounded-full border border-slate-700 bg-slate-800/80 px-2.5 py-1 text-xs text-slate-200 md:flex">
          <Truck className="h-3.5 w-3.5 text-blue-400" aria-hidden="true" />
          <span>{routingLabel}</span>
          {healthError ? (
            <span className="ml-1 inline-block h-2 w-2 rounded-full bg-red-400" title="Backend offline" />
          ) : routingReady === false ? (
            <span
              className="ml-1 rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-medium text-amber-300"
              title="Routing provider API key missing on backend"
            >
              API Key Required
            </span>
          ) : (
            <span className="ml-1 inline-block h-2 w-2 rounded-full bg-emerald-400" title="Providers ready" />
          )}
        </div>

        <button
          type="button"
          onClick={() => setShowDisclaimer((v) => !v)}
          className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-xs font-medium text-slate-200 transition hover:bg-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500"
          aria-expanded={showDisclaimer}
        >
          <Info className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
          <span className="hidden sm:inline">Advisory Notice</span>
        </button>
      </div>

      {showDisclaimer && (
        <div className="absolute right-4 top-14 z-50 mt-1.5 w-80 rounded-lg border border-slate-200 bg-white p-3.5 text-xs leading-relaxed text-slate-700 shadow-xl sm:w-96">
          <p className="font-semibold text-slate-900">Operational Safety Disclaimer</p>
          <p className="mt-1">
            RouteShield weather-risk ratings and recommendations are advisory only and are derived
            from sampled hourly weather forecasts at checkpoint intervals. They do not replace
            official DOT road closures, weather warnings, legal vehicle/bridge weight permits, or
            professional driver judgment.
          </p>
          <button
            type="button"
            onClick={() => setShowDisclaimer(false)}
            className="mt-2.5 text-xs font-semibold text-blue-600 hover:text-blue-700"
          >
            Dismiss
          </button>
        </div>
      )}
    </header>
  );
}
