import { useQueryClient } from '@tanstack/react-query';
import {
  AlertCircle,
  Clock,
  Info,
  Loader2,
  ShieldAlert,
  Wind,
} from 'lucide-react';
import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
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

function RouteSkeletonCard() {
  return (
    <div className="rounded-xl border border-hc-border bg-hc-surface p-3.5 shadow-panel">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="h-2.5 w-2.5 animate-pulse rounded-full bg-hc-elevated" />
          <div className="h-4 w-16 animate-pulse rounded bg-hc-elevated" />
          <div className="h-4 w-20 animate-pulse rounded-full bg-hc-elevated" />
        </div>
        <div className="h-3 w-14 animate-pulse rounded bg-hc-elevated" />
      </div>
      <div className="mt-3 grid grid-cols-3 gap-2">
        <div className="space-y-1">
          <div className="h-2.5 w-12 animate-pulse rounded bg-hc-elevated" />
          <div className="h-5 w-14 animate-pulse rounded bg-hc-elevated" />
        </div>
        <div className="space-y-1">
          <div className="h-2.5 w-12 animate-pulse rounded bg-hc-elevated" />
          <div className="h-5 w-12 animate-pulse rounded bg-hc-elevated" />
        </div>
        <div className="space-y-1">
          <div className="h-2.5 w-16 animate-pulse rounded bg-hc-elevated" />
          <div className="h-4 w-24 animate-pulse rounded bg-hc-elevated" />
        </div>
      </div>
      <div className="mt-3 h-9 animate-pulse rounded-lg bg-hc-elevated/80" />
      <div className="mt-2.5 h-2 animate-pulse rounded-full bg-hc-elevated" />
    </div>
  );
}

export function Dashboard() {
  const queryClient = useQueryClient();
  const { data: health, isLoading: healthLoading, isError: healthError } = useBackendHealth();
  const analyzeMutation = useAnalyzeRoutesMutation();
  const { abortAndReset, mutate, isPending } = analyzeMutation;

  const [activeAnalysis, setActiveAnalysis] = useState<RouteAnalysisResponse | null>(null);
  const [selectedRouteId, setSelectedRouteId] = useState<string | null>(null);
  const [focusedCheckpoint, setFocusedCheckpoint] = useState<RouteCheckpoint | null>(null);
  const [originTimezone, setOriginTimezone] = useState<string>(() => getBrowserTimezone());
  const [forecastHour, setForecastHour] = useState(0);
  const [isShowingStaleResults, setIsShowingStaleResults] = useState(false);
  const [isFormExpanded, setIsFormExpanded] = useState(true);
  const [locationFlags, setLocationFlags] = useState({ hasOrigin: false, hasDestination: false });
  const [formResetKey, setFormResetKey] = useState(0);
  const [mapResetKey, setMapResetKey] = useState(0);

  const sidebarScrollRef = useRef<HTMLDivElement>(null);
  const requestEpochRef = useRef(0);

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
      if (sidebarScrollRef.current) {
        sidebarScrollRef.current.scrollTop = 0;
      }
    }
  }, [analyzeMutation.isSuccess, analyzeMutation.data]);

  useEffect(() => {
    if (analyzeMutation.isError && activeAnalysis) {
      setIsShowingStaleResults(true);
    }
  }, [analyzeMutation.isError, activeAnalysis]);

  const handleSubmitTrip = (request: RouteAnalyzeRequest, resolvedTz: string) => {
    if (isPending) return;
    const submitEpoch = ++requestEpochRef.current;
    setOriginTimezone(resolvedTz);
    mutate(request, {
      onSuccess: (next) => {
        if (requestEpochRef.current !== submitEpoch) return;
        setOriginTimezone(next.origin.timezone || resolvedTz);
      },
    });
  };

  const handleResetApp = useCallback(() => {
    requestEpochRef.current += 1;
    abortAndReset();
    void queryClient.cancelQueries({ queryKey: ['corridor-forecast'] });
    setActiveAnalysis(null);
    setSelectedRouteId(null);
    setFocusedCheckpoint(null);
    setOriginTimezone(getBrowserTimezone());
    setForecastHour(0);
    setIsShowingStaleResults(false);
    setIsFormExpanded(true);
    setLocationFlags({ hasOrigin: false, hasDestination: false });
    setFormResetKey((k) => k + 1);
    setMapResetKey((k) => k + 1);
    if (sidebarScrollRef.current) {
      sidebarScrollRef.current.scrollTop = 0;
    }
  }, [abortAndReset, queryClient]);

  const handleLocationsStateChange = useCallback(
    (state: { hasOrigin: boolean; hasDestination: boolean }) => {
      setLocationFlags(state);
    },
    []
  );

  const selectedRoute = useMemo(() => {
    if (!activeAnalysis) return null;
    return (
      activeAnalysis.routes.find((r) => r.id === selectedRouteId) ??
      activeAnalysis.routes[0] ??
      null
    );
  }, [activeAnalysis, selectedRouteId]);

  const shouldCollapseForm = Boolean(activeAnalysis && !isFormExpanded && !isPending);

  return (
    <div className="flex min-h-screen flex-col bg-hc-bg text-hc-text lg:h-screen lg:overflow-hidden">
      <TopNav
        health={health}
        healthLoading={healthLoading}
        healthError={healthError}
        onResetApp={handleResetApp}
      />

      <div className="flex flex-1 flex-col lg:min-h-0 lg:flex-row">
        {/* Left Route Planning & Comparison Sidebar (400-416px desktop, 24px padding) */}
        <aside className="flex w-full shrink-0 flex-col border-b border-hc-border bg-hc-surface lg:min-h-0 lg:w-[400px] lg:border-b-0 lg:border-r xl:w-[416px]">
          <div
            ref={sidebarScrollRef}
            style={{ overflowAnchor: 'none' }}
            className="hc-scroll flex-1 space-y-4 p-6 lg:overflow-y-auto"
          >
            <TripPlanningForm
              key={formResetKey}
              onSubmitTrip={handleSubmitTrip}
              isSubmitting={isPending}
              isCollapsed={shouldCollapseForm}
              onExpand={() => setIsFormExpanded(true)}
              onLocationsStateChange={handleLocationsStateChange}
            />

            {/* Loading Progress & Realistic Route Card Skeletons */}
            {isPending && (
              <div role="status" className="space-y-3">
                <div className="flex items-start gap-3 rounded-xl border border-hc-accent/30 bg-hc-accent-soft p-4 text-xs">
                  <Loader2
                    className="mt-0.5 h-4 w-4 shrink-0 animate-spin text-hc-accent"
                    aria-hidden="true"
                  />
                  <div>
                    <p className="font-semibold text-hc-text">
                      Evaluating commercial freight corridors...
                    </p>
                    <p className="mt-0.5 text-hc-muted">
                      Fetching TomTom truck routes and ETA-aligned Open-Meteo forecasts.
                    </p>
                  </div>
                </div>

                {!activeAnalysis && (
                  <div className="space-y-2.5" aria-hidden="true">
                    <RouteSkeletonCard />
                    <RouteSkeletonCard />
                  </div>
                )}
              </div>
            )}

            {/* API / Network Error Banner */}
            {analyzeMutation.isError && (
              <div
                role="alert"
                className="rounded-xl border border-red-200 bg-red-50 p-4 text-xs text-red-900 dark:border-red-900/70 dark:bg-red-950/60 dark:text-red-200"
              >
                <div className="flex items-start gap-2.5">
                  <AlertCircle
                    className="mt-0.5 h-4 w-4 shrink-0 text-red-600 dark:text-red-400"
                    aria-hidden="true"
                  />
                  <div>
                    <p className="font-semibold">Route analysis failed</p>
                    <p className="mt-0.5 leading-relaxed text-red-800 dark:text-red-300">
                      {analyzeMutation.error.message}
                    </p>
                  </div>
                </div>
              </div>
            )}

            {/* Previous Trip Stale Banner */}
            {isShowingStaleResults && activeAnalysis && (
              <div className="flex items-start gap-2.5 rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-950 dark:border-amber-800/80 dark:bg-amber-950/50 dark:text-amber-200">
                <ShieldAlert
                  className="mt-0.5 h-4 w-4 shrink-0 text-amber-700 dark:text-amber-400"
                  aria-hidden="true"
                />
                <span>
                  Showing results from your previous trip ({activeAnalysis.origin.label} →{' '}
                  {activeAnalysis.destination.label}) because the latest request failed.
                </span>
              </div>
            )}

            {/* Route Comparison Results or Compact Onboarding */}
            {activeAnalysis ? (
              <div className="border-t border-hc-border pt-4">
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
                <div className="mt-4 rounded-xl border border-hc-border bg-hc-elevated/70 p-3.5 text-[11px] leading-relaxed text-hc-muted">
                  <p className="flex items-center gap-1.5 font-semibold text-hc-text">
                    <Info className="h-3.5 w-3.5 text-hc-accent" aria-hidden="true" />
                    <span>Methodology &amp; data sources</span>
                  </p>
                  <p className="mt-1">{activeAnalysis.attribution.truck_configuration_note}</p>
                  <p className="mt-1 tabular-nums text-hc-muted">
                    {activeAnalysis.attribution.routing} · {activeAnalysis.attribution.weather} ·{' '}
                    {activeAnalysis.data_freshness.analysis_latency_ms} ms
                  </p>
                </div>
              </div>
            ) : (
              !isPending && (
                <div className="border-t border-hc-border pt-4">
                  <div className="space-y-2 text-xs text-hc-muted">
                    <div className="flex items-center gap-2.5">
                      <Clock className="h-3.5 w-3.5 shrink-0 text-hc-accent" aria-hidden="true" />
                      <span>ETA-aligned forecasts across 10, 25, or 50 mi checkpoints.</span>
                    </div>
                    <div className="flex items-center gap-2.5">
                      <Wind className="h-3.5 w-3.5 shrink-0 text-hc-accent" aria-hidden="true" />
                      <span>Automatic crosswind escalation for cargo over 30k / 40k lb.</span>
                    </div>
                  </div>
                </div>
              )
            )}
          </div>

          <div className="border-t border-hc-border bg-hc-elevated/60 px-6 py-2.5 text-[11px] leading-snug text-hc-muted">
            Forecasts support dispatch planning and do not replace DOT closures or driver judgment.
          </div>
        </aside>

        {/* Primary Map Workspace + Forecast Explorer & Checkpoint Drawer */}
        <main className="flex min-w-0 flex-1 flex-col bg-hc-bg lg:min-h-0">
          <div className="relative h-[440px] sm:h-[480px] lg:h-auto lg:min-h-[300px] lg:flex-1">
            <MapErrorBoundary>
              <Suspense
                fallback={
                  <div className="flex h-full min-h-[380px] items-center justify-center bg-hc-elevated text-xs font-medium text-hc-muted">
                    <Loader2
                      className="mr-2 h-4 w-4 animate-spin text-hc-accent"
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
                  resetKey={mapResetKey}
                />
              </Suspense>
            </MapErrorBoundary>
          </div>

          <ForecastTimeline
            corridorData={corridorQuery.data}
            isLoading={corridorQuery.isFetching}
            isAnalysisLoading={isPending}
            hasOrigin={locationFlags.hasOrigin}
            hasDestination={locationFlags.hasDestination}
            error={corridorQuery.error}
            onRetry={() => corridorQuery.refetch()}
            hourOffset={forecastHour}
            onChangeHour={setForecastHour}
            originTimezone={originTimezone}
          />

          {selectedRoute && (
            <CheckpointDetailsPanel
              analysisId={activeAnalysis?.analysis_id}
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
