import {
  AlertCircle,
  Compass,
  Info,
  Loader2,
  ShieldAlert,
  Truck,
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
  const { data: health, isError: healthError } = useBackendHealth();
  const analyzeMutation = useAnalyzeRoutesMutation();

  const [activeAnalysis, setActiveAnalysis] = useState<RouteAnalysisResponse | null>(null);
  const [selectedRouteId, setSelectedRouteId] = useState<string | null>(null);
  const [focusedCheckpoint, setFocusedCheckpoint] = useState<RouteCheckpoint | null>(null);
  const [originTimezone, setOriginTimezone] = useState<string>(() => getBrowserTimezone());
  const [forecastHour, setForecastHour] = useState(0);
  const [isShowingStaleResults, setIsShowingStaleResults] = useState(false);

  const fallbackPolylines = useMemo(
    () => activeAnalysis?.routes.map((r) => r.geometry.coordinates) ?? undefined,
    [activeAnalysis]
  );

  const corridorQuery = useCorridorForecastQuery(
    activeAnalysis?.analysis_id ?? null,
    activeAnalysis?.load_weight_lb ?? null,
    fallbackPolylines
  );

  // When a new analysis succeeds, store it and select recommended (or first) route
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

  return (
    <div className="flex min-h-screen flex-col bg-slate-50 text-slate-900 lg:h-screen lg:overflow-hidden">
      <TopNav health={health} healthError={healthError} />

      <div className="flex flex-1 flex-col lg:min-h-0 lg:flex-row">
        {/* Left Operations Panel: Trip Form + Route Comparison */}
        <aside className="flex w-full shrink-0 flex-col border-b border-slate-200 bg-white lg:w-[420px] lg:border-b-0 lg:border-r xl:w-[440px]">
          <div className="flex-1 space-y-4 overflow-y-auto p-4">
            <TripPlanningForm
              onSubmitTrip={handleSubmitTrip}
              isSubmitting={analyzeMutation.isPending}
            />

            {/* Loading Progress Banner */}
            {analyzeMutation.isPending && (
              <div
                role="status"
                className="flex items-start gap-2.5 rounded-lg border border-blue-200 bg-blue-50 p-3 text-xs text-blue-900"
              >
                <Loader2 className="mt-0.5 h-4 w-4 shrink-0 animate-spin text-blue-600" aria-hidden="true" />
                <div>
                  <p className="font-semibold">Analyzing commercial truck corridors...</p>
                  <p className="mt-0.5 text-blue-800">
                    Calculating commercial truck routes, interpolating mile checkpoints, and
                    matching hourly Open-Meteo forecasts.
                  </p>
                </div>
              </div>
            )}

            {/* API / Network Error Banner */}
            {analyzeMutation.isError && (
              <div
                role="alert"
                className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-900"
              >
                <div className="flex items-start gap-2">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" aria-hidden="true" />
                  <div>
                    <p className="font-semibold">Route Analysis Failed</p>
                    <p className="mt-0.5 text-red-800">{analyzeMutation.error.message}</p>
                  </div>
                </div>
              </div>
            )}

            {/* Previous Trip Stale Banner */}
            {isShowingStaleResults && activeAnalysis && (
              <div className="flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-950">
                <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />
                <span>
                  Showing results from your previous trip ({activeAnalysis.origin.label} →{' '}
                  {activeAnalysis.destination.label}) because the latest request failed.
                </span>
              </div>
            )}

            {/* Route Comparison Results or Empty State */}
            {activeAnalysis ? (
              <div className="border-t border-slate-200 pt-4">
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
                <div className="mt-3 rounded-lg border border-slate-200 bg-slate-50 p-2.5 text-[11px] leading-relaxed text-slate-600">
                  <p className="flex items-center gap-1 font-semibold text-slate-700">
                    <Info className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                    <span>Methodology & Attribution</span>
                  </p>
                  <p className="mt-1">{activeAnalysis.attribution.truck_configuration_note}</p>
                  <p className="mt-1 text-slate-500">
                    Routing: {activeAnalysis.attribution.routing} · Weather:{' '}
                    {activeAnalysis.attribution.weather} · Computed in{' '}
                    {activeAnalysis.data_freshness.analysis_latency_ms} ms
                  </p>
                </div>
              </div>
            ) : (
              !analyzeMutation.isPending && (
                <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50/70 p-4 text-center">
                  <div className="mx-auto flex h-9 w-9 items-center justify-center rounded-full bg-slate-200/70 text-slate-600">
                    <Compass className="h-4 w-4" aria-hidden="true" />
                  </div>
                  <h3 className="mt-2 text-xs font-semibold text-slate-800">
                    Ready for Trip Weather Analysis
                  </h3>
                  <p className="mt-1 text-xs leading-relaxed text-slate-500">
                    Select an origin, destination, departure window, and cargo weight—or load the
                    example trip—to evaluate up to 3 commercial truck routes against ETA-aligned
                    wind, rain, and snow risks.
                  </p>
                </div>
              )
            )}
          </div>

          <div className="border-t border-slate-200 bg-slate-50 px-4 py-2 text-[10px] leading-snug text-slate-500">
            <span className="inline-flex items-center gap-1 font-semibold text-slate-600">
              <Truck className="h-3 w-3" aria-hidden="true" />
              Advisory:
            </span>{' '}
            Recommendations are weather-forecast estimates and do not replace official DOT closures
            or driver judgment.
          </div>
        </aside>

        {/* Primary Map Workspace + Bottom Timeline & Checkpoint Drawer */}
        <main className="flex min-w-0 flex-1 flex-col lg:min-h-0">
          <div className="relative h-[440px] lg:h-auto lg:flex-1 lg:min-h-[400px]">
            <MapErrorBoundary>
              <Suspense
                fallback={
                  <div className="flex h-full min-h-[400px] items-center justify-center bg-slate-100 text-xs text-slate-500">
                    Loading interactive map...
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
