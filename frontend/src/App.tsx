import {
  AlertCircle,
  Clock,
  Compass,
  Info,
  Loader2,
  ShieldAlert,
  Sparkles,
  Truck,
  Wind,
} from 'lucide-react';
import { Suspense, lazy, useEffect, useMemo, useState } from 'react';
import { TopNav } from './components/layout/TopNav';
import { MapErrorBoundary } from './components/map/MapErrorBoundary';
import { CheckpointDetailsPanel } from './components/routes/CheckpointDetailsPanel';
import { RouteComparisonList } from './components/routes/RouteComparisonList';
import { TripPlanningForm } from './components/trip/TripPlanningForm';
import { ForecastTimeline } from './components/weather/ForecastTimeline';
import {
  useAnalyzeRoutesMutation,
  useBackendHealth,
  useCorridorForecastQuery,
} from './hooks/useRouteAnalysis';
import type {
  RouteAnalysisResponse,
  RouteAnalyzeRequest,
  RouteCheckpoint,
} from './types/routing';
import { getBrowserTimezone } from './utils/datetime';

const RouteMap = lazy(() =>
  import('./components/map/RouteMap').then((mod) => ({ default: mod.RouteMap }))
);

export function Dashboard() {
  const { data: health, isLoading: healthLoading, isError: healthError } = useBackendHealth();
  const analyzeMutation = useAnalyzeRoutesMutation();

  const [activeAnalysis, setActiveAnalysis] = useState<RouteAnalysisResponse | null>(null);
  const [selectedRouteId, setSelectedRouteId] = useState<string | null>(null);
  const [focusedCheckpoint, setFocusedCheckpoint] = useState<RouteCheckpoint | null>(null);
  const [originTimezone, setOriginTimezone] = useState<string>(() => getBrowserTimezone());
  const [forecastHour, setForecastHour] = useState(0);
  const [isShowingStaleResults, setIsShowingStaleResults] = useState(false);
  const [isFormExpanded, setIsFormExpanded] = useState(true);
  const [exampleAutoRunCount, setExampleAutoRunCount] = useState(0);

  const fallbackPolylines = useMemo(
    () => activeAnalysis?.routes.map((r) => r.geometry.coordinates) ?? undefined,
    [activeAnalysis]
  );

  const corridorQuery = useCorridorForecastQuery(
    activeAnalysis?.analysis_id ?? null,
    activeAnalysis?.load_weight_lb ?? null,
    fallbackPolylines
  );

  // When a new analysis succeeds, store it, collapse planner into summary bar, and select recommended route
  useEffect(() => {
    if (analyzeMutation.isSuccess && analyzeMutation.data) {
      const next = analyzeMutation.data;
      setActiveAnalysis(next);
      const preferred =
        next.recommendation.recommended_route_id || next.routes[0]?.id || null;
      setSelectedRouteId(preferred);
      setFocusedCheckpoint(null);
      setForecastHour(0);
      setIsShowingStaleResults(false);
      setIsFormExpanded(false);
    }
  }, [analyzeMutation.isSuccess, analyzeMutation.data]);

  // If a subsequent request fails while previous results exist, mark existing results clearly
  useEffect(() => {
    if (analyzeMutation.isError && activeAnalysis) {
      setIsShowingStaleResults(true);
    }
  }, [analyzeMutation.isError, activeAnalysis]);

  const handleSubmitTrip = (request: RouteAnalyzeRequest, resolvedTz: string) => {
    setOriginTimezone(resolvedTz);
    analyzeMutation.mutate(request);
  };

  const selectedRoute = useMemo(() => {
    if (!activeAnalysis) return null;
    return (
      activeAnalysis.routes.find((r) => r.id === selectedRouteId) ??
      activeAnalysis.routes[0] ??
      null
    );
  }, [activeAnalysis, selectedRouteId]);

  const shouldCollapseForm = Boolean(activeAnalysis && !isFormExpanded && !analyzeMutation.isPending);

  return (
    <div className="flex min-h-screen flex-col bg-[#F8FAFC] text-[#0F172A] lg:h-screen lg:overflow-hidden">
      <TopNav health={health} healthLoading={healthLoading} healthError={healthError} />

      <div className="flex flex-1 flex-col lg:min-h-0 lg:flex-row">
        {/* Left Operations Panel: Trip Form + Route Comparison */}
        <aside className="flex w-full shrink-0 flex-col border-b border-[#E2E8F0] bg-white lg:min-h-0 lg:w-[400px] lg:border-b-0 lg:border-r xl:w-[432px]">
          <div className="flex-1 space-y-4 p-4 lg:overflow-y-auto">
            <TripPlanningForm
              onSubmitTrip={handleSubmitTrip}
              isSubmitting={analyzeMutation.isPending}
              isCollapsed={shouldCollapseForm}
              onExpand={() => setIsFormExpanded(true)}
              exampleAutoRunCount={exampleAutoRunCount}
            />

            {/* Loading Progress & Structural Skeleton */}
            {analyzeMutation.isPending && (
              <div role="status" className="space-y-3">
                <div className="flex items-start gap-2.5 rounded-xl border border-[#E2E8F0] border-l-4 border-l-[#0D9488] bg-[#F8FAFC] p-3 text-xs">
                  <Loader2
                    className="mt-0.5 h-4 w-4 shrink-0 animate-spin text-[#0D9488]"
                    aria-hidden="true"
                  />
                  <div>
                    <p className="font-semibold text-[#101C2C]">
                      Evaluating commercial freight corridors...
                    </p>
                    <p className="mt-0.5 text-[#64748B]">
                      Computing TomTom truck routes, mile checkpoints, and hourly Open-Meteo
                      forecasts.
                    </p>
                  </div>
                </div>

                {!activeAnalysis && (
                  <div className="space-y-2.5" aria-hidden="true">
                    <div className="h-24 animate-pulse rounded-xl border border-[#E2E8F0] bg-slate-100/80" />
                    <div className="h-24 animate-pulse rounded-xl border border-[#E2E8F0] bg-slate-100/60" />
                  </div>
                )}
              </div>
            )}

            {/* API / Network Error Banner */}
            {analyzeMutation.isError && (
              <div
                role="alert"
                className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-900"
              >
                <div className="flex items-start gap-2">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" aria-hidden="true" />
                  <div>
                    <p className="font-semibold">Route Analysis Failed</p>
                    <p className="mt-0.5 leading-relaxed text-red-800">
                      {analyzeMutation.error.message}
                    </p>
                  </div>
                </div>
              </div>
            )}

            {/* Previous Trip Stale Banner */}
            {isShowingStaleResults && activeAnalysis && (
              <div className="flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-950">
                <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />
                <span>
                  Showing results from your previous trip ({activeAnalysis.origin.label} →{' '}
                  {activeAnalysis.destination.label}) because the latest request failed.
                </span>
              </div>
            )}

            {/* Route Comparison Results or Empty State */}
            {activeAnalysis ? (
              <div className="border-t border-[#E2E8F0] pt-4">
                <RouteComparisonList
                  analysis={activeAnalysis}
                  selectedRouteId={selectedRoute?.id ?? ''}
                  onSelectRoute={(routeId) => {
                    setSelectedRouteId(routeId);
                    setFocusedCheckpoint(null);
                  }}
                  originTimezone={originTimezone}
                />

                {/* Attribution & Truck Assumption Note */}
                <div className="mt-4 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3 text-[11px] leading-relaxed text-[#64748B]">
                  <p className="flex items-center gap-1.5 font-semibold text-[#101C2C]">
                    <Info className="h-3.5 w-3.5 text-[#0D9488]" aria-hidden="true" />
                    <span>Methodology & Data Sources</span>
                  </p>
                  <p className="mt-1">{activeAnalysis.attribution.truck_configuration_note}</p>
                  <p className="mt-1 tabular-nums text-slate-500">
                    Routing: {activeAnalysis.attribution.routing} · Weather:{' '}
                    {activeAnalysis.attribution.weather} ·{' '}
                    {activeAnalysis.data_freshness.analysis_latency_ms} ms
                  </p>
                </div>
              </div>
            ) : (
              !analyzeMutation.isPending && (
                <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-4">
                  <div className="flex items-start gap-3">
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#101C2C] text-white">
                      <Compass className="h-4 w-4 text-[#14B8A6]" aria-hidden="true" />
                    </div>
                    <div>
                      <h3 className="text-xs font-semibold text-[#101C2C]">
                        Weather-aware dispatch analysis
                      </h3>
                      <p className="mt-1 text-xs leading-relaxed text-[#64748B]">
                        Evaluate up to 3 commercial truck corridors against hourly wind, rain, and
                        snow forecasts aligned to each checkpoint&apos;s scheduled arrival ETA.
                      </p>
                    </div>
                  </div>

                  <div className="mt-3 grid grid-cols-2 gap-2 border-t border-[#E2E8F0] pt-3 text-[11px] text-[#334155]">
                    <div className="flex items-center gap-1.5">
                      <Clock className="h-3.5 w-3.5 shrink-0 text-[#0D9488]" aria-hidden="true" />
                      <span>ETA-matched hourly risk</span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <Wind className="h-3.5 w-3.5 shrink-0 text-[#0D9488]" aria-hidden="true" />
                      <span>Load-adjusted wind rules</span>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => setExampleAutoRunCount((c) => c + 1)}
                    className="mt-3 flex h-9 w-full items-center justify-center gap-1.5 rounded-lg border border-[#0D9488]/30 bg-[#F0FDFA] px-3 text-xs font-semibold text-[#0F766E] transition hover:border-[#0D9488] hover:bg-teal-100/70 focus:outline-none focus:ring-2 focus:ring-[#0D9488]"
                  >
                    <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Analyze Example Trip (Chicago → Detroit)</span>
                  </button>
                </div>
              )
            )}
          </div>

          <div className="border-t border-[#E2E8F0] bg-[#F8FAFC] px-4 py-2 text-[10px] leading-snug text-[#64748B]">
            <span className="inline-flex items-center gap-1 font-semibold text-[#101C2C]">
              <Truck className="h-3 w-3 text-[#0D9488]" aria-hidden="true" />
              Operational Advisory:
            </span>{' '}
            Forecasts support pre-trip dispatch planning and do not replace official DOT advisories
            or driver judgment.
          </div>
        </aside>

        {/* Primary Map Workspace + Bottom Timeline & Checkpoint Drawer */}
        <main className="flex min-w-0 flex-1 flex-col bg-[#F8FAFC] lg:min-h-0">
          <div className="relative h-[420px] sm:h-[460px] lg:h-auto lg:min-h-[300px] lg:flex-1">
            <MapErrorBoundary>
              <Suspense
                fallback={
                  <div className="flex h-full min-h-[380px] items-center justify-center bg-[#F1F5F9] text-xs font-medium text-[#64748B]">
                    <Loader2
                      className="mr-2 h-4 w-4 animate-spin text-[#0D9488]"
                      aria-hidden="true"
                    />
                    Initializing map canvas...
                  </div>
                }
              >
                <RouteMap
                  analysis={activeAnalysis}
                  selectedRouteId={selectedRoute?.id ?? null}
                  onSelectRoute={(routeId) => {
                    setSelectedRouteId(routeId);
                    setFocusedCheckpoint(null);
                  }}
                  corridorData={corridorQuery.data}
                  forecastHour={forecastHour}
                  focusedCheckpoint={focusedCheckpoint}
                  onSelectCheckpoint={setFocusedCheckpoint}
                  originTimezone={originTimezone}
                />
              </Suspense>
            </MapErrorBoundary>
          </div>

          <ForecastTimeline
            corridorData={corridorQuery.data}
            isLoading={corridorQuery.isFetching}
            error={corridorQuery.error}
            onRetry={() => corridorQuery.refetch()}
            hourOffset={forecastHour}
            onChangeHour={setForecastHour}
            originTimezone={originTimezone}
          />

          {selectedRoute && (
            <CheckpointDetailsPanel
              route={selectedRoute}
              originTimezone={originTimezone}
              focusedCheckpointId={focusedCheckpoint?.id ?? null}
              onSelectCheckpoint={setFocusedCheckpoint}
            />
          )}
        </main>
      </div>
    </div>
  );
}

export default function App() {
  return <Dashboard />;
}
