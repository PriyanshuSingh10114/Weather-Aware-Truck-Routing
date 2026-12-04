import {
  AlertCircle,
  Clock,
  Info,
  Loader2,
  ShieldAlert,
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

  const fallbackPolylines = useMemo(
    () => activeAnalysis?.routes.map((r) => r.geometry.coordinates) ?? undefined,
    [activeAnalysis]
  );

  const corridorQuery = useCorridorForecastQuery(
    activeAnalysis?.analysis_id ?? null,
    activeAnalysis?.load_weight_lb ?? null,
    fallbackPolylines
  );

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

  const shouldCollapseForm = Boolean(
    activeAnalysis && !isFormExpanded && !analyzeMutation.isPending
  );

  return (
    <div className="flex min-h-screen flex-col bg-[#F8FAFC] text-slate-900 lg:h-screen lg:overflow-hidden">
      <TopNav health={health} healthLoading={healthLoading} healthError={healthError} />

      <div className="flex flex-1 flex-col lg:min-h-0 lg:flex-row">
        {/* Left Route Planning & Comparison Sidebar (380-420px, 24px padding) */}
        <aside className="flex w-full shrink-0 flex-col border-b border-slate-200/80 bg-white lg:min-h-0 lg:w-[400px] lg:border-b-0 lg:border-r xl:w-[416px]">
          <div className="hc-scroll flex-1 space-y-4 p-6 lg:overflow-y-auto">
            <TripPlanningForm
              onSubmitTrip={handleSubmitTrip}
              isSubmitting={analyzeMutation.isPending}
              isCollapsed={shouldCollapseForm}
              onExpand={() => setIsFormExpanded(true)}
            />

            {/* Loading Progress & Structural Skeleton */}
            {analyzeMutation.isPending && (
              <div role="status" className="space-y-3">
                <div className="flex items-start gap-3 rounded-xl border border-teal-200/80 bg-[#F0FDFA]/60 p-4 text-xs">
                  <Loader2
                    className="mt-0.5 h-4 w-4 shrink-0 animate-spin text-[#0D9488]"
                    aria-hidden="true"
                  />
                  <div>
                    <p className="font-semibold text-slate-900">
                      Evaluating commercial freight corridors...
                    </p>
                    <p className="mt-0.5 text-slate-600">
                      Fetching TomTom truck routes and ETA-aligned Open-Meteo forecasts.
                    </p>
                  </div>
                </div>

                {!activeAnalysis && (
                  <div className="space-y-2.5" aria-hidden="true">
                    <div className="h-24 animate-pulse rounded-xl border border-slate-200/80 bg-slate-100/70" />
                    <div className="h-24 animate-pulse rounded-xl border border-slate-200/80 bg-slate-100/50" />
                  </div>
                )}
              </div>
            )}

            {/* API / Network Error Banner */}
            {analyzeMutation.isError && (
              <div
                role="alert"
                className="rounded-xl border border-red-200 bg-red-50 p-4 text-xs text-red-900"
              >
                <div className="flex items-start gap-2.5">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" aria-hidden="true" />
                  <div>
                    <p className="font-semibold">Route analysis failed</p>
                    <p className="mt-0.5 leading-relaxed text-red-800">
                      {analyzeMutation.error.message}
                    </p>
                  </div>
                </div>
              </div>
            )}

            {/* Previous Trip Stale Banner */}
            {isShowingStaleResults && activeAnalysis && (
              <div className="flex items-start gap-2.5 rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-950">
                <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />
                <span>
                  Showing results from your previous trip ({activeAnalysis.origin.label} →{' '}
                  {activeAnalysis.destination.label}) because the latest request failed.
                </span>
              </div>
            )}

            {/* Route Comparison Results or Compact Onboarding */}
            {activeAnalysis ? (
              <div className="border-t border-slate-200/80 pt-5">
                <RouteComparisonList
                  analysis={activeAnalysis}
                  selectedRouteId={selectedRoute?.id ?? ''}
                  onSelectRoute={(routeId) => {
                    setSelectedRouteId(routeId);
                    setFocusedCheckpoint(null);
                  }}
                  originTimezone={originTimezone}
                />

                {/* Attribution & Truck Configuration Note */}
                <div className="mt-4 rounded-xl border border-slate-200/80 bg-slate-50/70 p-3.5 text-[11px] leading-relaxed text-slate-500">
                  <p className="flex items-center gap-1.5 font-semibold text-slate-800">
                    <Info className="h-3.5 w-3.5 text-[#0D9488]" aria-hidden="true" />
                    <span>Methodology &amp; data sources</span>
                  </p>
                  <p className="mt-1">{activeAnalysis.attribution.truck_configuration_note}</p>
                  <p className="mt-1 tabular-nums text-slate-500">
                    {activeAnalysis.attribution.routing} · {activeAnalysis.attribution.weather} ·{' '}
                    {activeAnalysis.data_freshness.analysis_latency_ms} ms
                  </p>
                </div>
              </div>
            ) : (
              !analyzeMutation.isPending && (
                <div className="border-t border-slate-200/80 pt-5">
                  <div className="space-y-2.5 text-xs text-slate-600">
                    <div className="flex items-center gap-2.5">
                      <Clock className="h-3.5 w-3.5 shrink-0 text-[#0D9488]" aria-hidden="true" />
                      <span>
                        Weather conditions matched cleanly to each mile-marker arrival ETA.
                      </span>
                    </div>
                    <div className="flex items-center gap-2.5">
                      <Wind className="h-3.5 w-3.5 shrink-0 text-[#0D9488]" aria-hidden="true" />
                      <span>
                        Cargo weight automatically escalates crosswind hazard thresholds.
                      </span>
                    </div>
                  </div>
                </div>
              )
            )}
          </div>

          <div className="border-t border-slate-200/80 bg-slate-50/70 px-6 py-2.5 text-[11px] leading-snug text-slate-500">
            Forecasts support dispatch planning and do not replace DOT closures or driver judgment.
          </div>
        </aside>

        {/* Primary Map Workspace + Forecast Explorer & Checkpoint Drawer */}
        <main className="flex min-w-0 flex-1 flex-col bg-[#F8FAFC] lg:min-h-0">
          <div className="relative h-[440px] sm:h-[480px] lg:h-auto lg:min-h-[300px] lg:flex-1">
            <MapErrorBoundary>
              <Suspense
                fallback={
                  <div className="flex h-full min-h-[380px] items-center justify-center bg-slate-100 text-xs font-medium text-slate-500">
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
