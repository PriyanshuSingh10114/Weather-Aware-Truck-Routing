import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { Map as MapLibreMap, StyleSpecification } from 'maplibre-gl';
import { TopNav } from '../components/layout/TopNav';
import { MapErrorBoundary } from '../components/map/MapErrorBoundary';
import { RiskLegend } from '../components/map/RiskLegend';
import { CheckpointDetailsPanel } from '../components/routes/CheckpointDetailsPanel';
import { RouteComparisonList } from '../components/routes/RouteComparisonList';
import { AddressAutocomplete } from '../components/trip/AddressAutocomplete';
import { TripPlanningForm } from '../components/trip/TripPlanningForm';
import { ForecastTimeline } from '../components/weather/ForecastTimeline';
import { ThemeProvider } from '../hooks/useTheme';
import type {
  CorridorForecastResponse,
  HealthResponse,
  RouteAnalysisResponse,
} from '../types/routing';
import { buildIsoWithTimezone } from '../utils/datetime';
import { enhanceBasemapStyle, ensureCustomSourcesAndLayers } from '../utils/mapStyle';
import { THEME_STORAGE_KEY } from '../utils/theme';

function renderWithQuery(ui: React.ReactElement) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const Wrapper = ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={qc}>{children}</QueryClientProvider>
  );
  return render(ui, { wrapper: Wrapper });
}

function makeMockAnalysis(overrides?: Partial<RouteAnalysisResponse>): RouteAnalysisResponse {
  return {
    analysis_id: 'test-analysis-1',
    origin: {
      label: 'Chicago, IL, USA',
      latitude: 41.8781,
      longitude: -87.6298,
      timezone: 'America/Chicago',
    },
    destination: {
      label: 'Detroit, MI, USA',
      latitude: 42.3314,
      longitude: -83.0458,
      timezone: 'America/Detroit',
    },
    departure_at_input: '2026-12-05T08:00:00-06:00',
    departure_at_utc: '2026-12-05T14:00:00+00:00',
    load_weight_lb: 42000,
    checkpoint_interval_miles: 25,
    routes_requested: 3,
    routes_returned: 2,
    routes: [
      {
        id: 'route-b',
        name: 'Route B',
        color: '#0D9488',
        strategy: 'alternative_1',
        notices: [],
        distance_miles: 295,
        geometry_distance_miles: 294.5,
        duration_seconds: 18000,
        destination_eta_utc: '2026-12-05T19:00:00+00:00',
        eta_method: 'segment_spans',
        geometry: {
          type: 'LineString',
          coordinates: [
            [-87.6298, 41.8781],
            [-83.0458, 42.3314],
          ],
        },
        risk_segments: [],
        checkpoints: [],
        summary: {
          low_miles: 245,
          moderate_miles: 50,
          high_miles: 0,
          severe_miles: 0,
          no_travel_miles: 0,
          unknown_miles: 0,
          total_distance_miles: 295,
          known_distance_miles: 295,
          average_risk: 0.17,
          average_risk_is_partial: false,
          max_checkpoint_risk: 'moderate',
          max_checkpoint_risk_label: 'Moderate',
          has_no_travel: false,
          total_checkpoints: 13,
          known_checkpoints: 13,
          coverage_percent: 100,
          is_complete_coverage: true,
        },
        is_recommended: true,
        is_fastest: false,
        duration_delta_vs_fastest_seconds: 1080,
        status_badge: 'Recommended',
      },
      {
        id: 'route-a',
        name: 'Route A',
        color: '#2563EB',
        strategy: 'primary',
        notices: [],
        distance_miles: 280,
        geometry_distance_miles: 279.8,
        duration_seconds: 16920,
        destination_eta_utc: '2026-12-05T18:42:00+00:00',
        eta_method: 'segment_spans',
        geometry: {
          type: 'LineString',
          coordinates: [
            [-87.6298, 41.8781],
            [-83.0458, 42.3314],
          ],
        },
        risk_segments: [],
        checkpoints: [],
        summary: {
          low_miles: 200,
          moderate_miles: 48,
          high_miles: 0,
          severe_miles: 32,
          no_travel_miles: 0,
          unknown_miles: 0,
          total_distance_miles: 280,
          known_distance_miles: 280,
          average_risk: 0.51,
          average_risk_is_partial: false,
          max_checkpoint_risk: 'severe',
          max_checkpoint_risk_label: 'Severe',
          has_no_travel: false,
          total_checkpoints: 12,
          known_checkpoints: 12,
          coverage_percent: 100,
          is_complete_coverage: true,
        },
        is_recommended: false,
        is_fastest: true,
        duration_delta_vs_fastest_seconds: 0,
        status_badge: 'Fastest',
      },
    ],
    recommendation: {
      recommended_route_id: 'route-b',
      fastest_route_id: 'route-a',
      status: 'recommended',
      explanation:
        'Route B is recommended because it avoids 32.0 miles of Severe weather exposure compared with Route A, while adding 18 minutes of travel time.',
      advisory_action: null,
      ranked_route_ids: ['route-b', 'route-a'],
    },
    forecast_coverage: {
      routes_with_complete_coverage: 2,
      total_routes: 2,
      all_complete: true,
    },
    warnings: ['Routing provider returned 2 distinct truck-compatible routes for this corridor.'],
    forecast_reference_time_utc: '2026-12-05T12:00:00+00:00',
    data_freshness: {
      generated_at_utc: '2026-12-05T12:05:00+00:00',
      analysis_latency_ms: 420,
      weather_cache_ttl_seconds: 900,
    },
    attribution: {
      routing: 'HERE Routing v8',
      weather: 'Open-Meteo Forecast API',
      truck_configuration_note: 'Cargo weight only.',
    },
    disclaimer: 'Advisory only.',
    ...overrides,
  };
}

describe('TripPlanningForm', () => {
  it('disables Analyze routes until required inputs are valid and validates weight inline', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    renderWithQuery(<TripPlanningForm onSubmitTrip={onSubmit} isSubmitting={false} />);

    const analyzeBtn = screen.getByRole('button', { name: /Analyze routes/i });
    expect(analyzeBtn).toBeDisabled();
    expect(screen.queryByText(/Origin timezone/i)).not.toBeInTheDocument();

    const weightInput = screen.getByLabelText(/Cargo weight/i);
    await user.clear(weightInput);
    await user.type(weightInput, '-100');

    expect(
      await screen.findByText(/Load weight must be greater than 0 lb/i)
    ).toBeInTheDocument();
    expect(analyzeBtn).toBeDisabled();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('populates example trip, reveals origin timezone, supports swapping, and submits valid payload', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    renderWithQuery(<TripPlanningForm onSubmitTrip={onSubmit} isSubmitting={false} />);

    await user.click(screen.getByRole('button', { name: /Load example trip/i }));

    expect(screen.getByDisplayValue('Chicago, IL, USA')).toBeInTheDocument();
    expect(screen.getByDisplayValue('Detroit, MI, USA')).toBeInTheDocument();
    expect(screen.getByText(/Origin timezone/i)).toBeInTheDocument();
    expect(screen.getByText(/America\/Chicago/)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Swap origin and destination/i }));
    expect(screen.getByLabelText('Origin')).toHaveValue('Detroit, MI, USA');
    expect(screen.getByLabelText('Destination')).toHaveValue('Chicago, IL, USA');
    expect(screen.getByText(/America\/Detroit/)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Swap origin and destination/i }));

    const analyzeBtn = screen.getByRole('button', { name: /Analyze routes/i });
    await waitFor(() => expect(analyzeBtn).toBeEnabled());
    await user.click(analyzeBtn);

    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(onSubmit.mock.calls[0][0].load_weight_lb).toBe(42000);
    expect(onSubmit.mock.calls[0][0].checkpoint_interval_miles).toBe(25);
  });

  it('renders compact collapsed summary bar and triggers onExpand when Edit trip is clicked', async () => {
    const user = userEvent.setup();
    const onExpand = vi.fn();
    const onSubmit = vi.fn();
    const { rerender } = renderWithQuery(
      <TripPlanningForm
        onSubmitTrip={onSubmit}
        isSubmitting={false}
        isCollapsed={false}
        onExpand={onExpand}
      />
    );

    await user.click(screen.getByRole('button', { name: /Load example trip/i }));
    rerender(
      <TripPlanningForm
        onSubmitTrip={onSubmit}
        isSubmitting={false}
        isCollapsed={true}
        onExpand={onExpand}
      />
    );

    expect(screen.getByText('Chicago')).toBeInTheDocument();
    expect(screen.getByText('Detroit')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Edit trip/i }));
    expect(onExpand).toHaveBeenCalledTimes(1);
  });
});

describe('RouteComparisonList', () => {
  it('displays recommendation explanation and allows route card selection', async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();
    const analysis = makeMockAnalysis();

    render(
      <RouteComparisonList
        analysis={analysis}
        selectedRouteId="route-b"
        onSelectRoute={onSelect}
        originTimezone="America/Chicago"
      />
    );

    expect(screen.getByText(/Route B is recommended/i)).toBeInTheDocument();
    expect(screen.getByText(/Available Routes: 2 of 3 requested/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Route A/i }));
    expect(onSelect).toHaveBeenCalledWith('route-a');
  });

  it('displays prominent No Travel warning when all routes are unsafe', () => {
    const analysis = makeMockAnalysis({
      recommendation: {
        recommended_route_id: null,
        fastest_route_id: 'route-a',
        status: 'all_unsafe',
        explanation: 'All available routes encounter No Travel weather conditions.',
        advisory_action: 'Delay departure until severe weather clears.',
        ranked_route_ids: [],
      },
    });

    render(
      <RouteComparisonList
        analysis={analysis}
        selectedRouteId="route-a"
        onSelectRoute={vi.fn()}
        originTimezone="America/Chicago"
      />
    );

    expect(screen.getByRole('alert')).toHaveTextContent(
      /No Travel Warning — All Routes Unsafe/i
    );
    expect(screen.getByText(/Delay departure until severe weather clears/i)).toBeInTheDocument();
  });
});

describe('ForecastTimeline & RiskLegend', () => {
  it('renders loading, error, and interactive 0-48h slider updates', () => {
    const onChangeHour = vi.fn();
    const onRetry = vi.fn();

    const { rerender } = render(
      <ForecastTimeline
        isLoading={true}
        error={null}
        onRetry={onRetry}
        hourOffset={0}
        onChangeHour={onChangeHour}
        originTimezone="America/Chicago"
      />
    );
    expect(screen.getByText(/Loading hourly weather conditions/i)).toBeInTheDocument();

    rerender(
      <ForecastTimeline
        isLoading={false}
        error={new Error('Corridor failed')}
        onRetry={onRetry}
        hourOffset={0}
        onChangeHour={onChangeHour}
        originTimezone="America/Chicago"
      />
    );
    expect(screen.getByText(/Unable to load the weather forecast/i)).toBeInTheDocument();

    const corridorData: CorridorForecastResponse = {
      analysis_id: 'test-analysis-1',
      horizon_hours: 48,
      forecast_reference_time_utc: '2026-12-05T12:00:00+00:00',
      timestamps_utc: Array.from({ length: 49 }, (_, i) =>
        new Date(Date.UTC(2026, 11, 5, 12 + i)).toISOString()
      ),
      points: [[-87.6, 41.8]],
      hourly_risks: Array.from({ length: 49 }, () => [1]),
      coverage: {
        corridor_half_width_miles: 15,
        along_step_miles: 20,
        point_count: 1,
        max_budget: 150,
        available_points: 1,
        coverage_percent: 100,
      },
      load_weight_lb: 42000,
      attribution: 'Open-Meteo',
      disclaimer: 'Advisory',
    };

    rerender(
      <ForecastTimeline
        corridorData={corridorData}
        isLoading={false}
        error={null}
        onRetry={onRetry}
        hourOffset={0}
        onChangeHour={onChangeHour}
        originTimezone="America/Chicago"
      />
    );

    const slider = screen.getByRole('slider');
    fireEvent.change(slider, { target: { value: '12' } });
    expect(onChangeHour).toHaveBeenCalledWith(12);

    fireEvent.click(screen.getByRole('button', { name: '24h' }));
    expect(onChangeHour).toHaveBeenCalledWith(24);
  });

  it('renders all six risk tiers including unknown coverage notice', () => {
    render(<RiskLegend />);
    expect(screen.getByText('Low')).toBeInTheDocument();
    expect(screen.getByText('Moderate')).toBeInTheDocument();
    expect(screen.getByText('High')).toBeInTheDocument();
    expect(screen.getByText('Severe')).toBeInTheDocument();
    expect(screen.getByText('No Travel')).toBeInTheDocument();
    expect(screen.getByText('Unknown')).toBeInTheDocument();
  });
});

describe('TopNav & ErrorBoundary & CheckpointDetails', () => {
  it('displays HaulCast branding, honest health states, and accessible Advisory popover', async () => {
    const user = userEvent.setup();
    const readyHealth: HealthResponse = {
      status: 'ok',
      service: 'routeshield-backend',
      version: '1.0.0',
      providers: {
        active_provider: 'tomtom',
        routing_provider: 'TomTom Truck Routing v1',
        geocoding_provider: 'TomTom Search v2',
        routing_configured: true,
        weather_provider: 'Open-Meteo',
        weather_base_url: 'https://api.open-meteo.com/v1/forecast',
      },
      timestamp_utc: '2026-12-05T12:00:00+00:00',
    };

    const { rerender } = render(<TopNav healthLoading={true} />);
    expect(screen.getByText('haulcast')).toBeInTheDocument();
    expect(screen.getByText('Checking feeds')).toBeInTheDocument();

    rerender(<TopNav health={readyHealth} healthLoading={false} healthError={false} />);
    expect(screen.getByText('Live feeds')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Operational advisory and data sources/i }));
    expect(screen.getByRole('dialog')).toHaveTextContent(/TomTom Truck Routing v1/i);
  });

  it('catches map render failures cleanly in MapErrorBoundary', () => {
    const Boom = () => {
      throw new Error('WebGL disabled');
    };
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    render(
      <MapErrorBoundary>
        <Boom />
      </MapErrorBoundary>
    );
    expect(screen.getByText(/Interactive map could not be initialized/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Reload Map/i })).toBeInTheDocument();
    spy.mockRestore();
  });

  it('expands CheckpointDetailsPanel and displays Load+ filter option', async () => {
    const user = userEvent.setup();
    const analysis = makeMockAnalysis();
    render(
      <CheckpointDetailsPanel
        route={analysis.routes[0]}
        originTimezone="America/Chicago"
        focusedCheckpointId={null}
        onSelectCheckpoint={vi.fn()}
      />
    );

    await user.click(screen.getByRole('button', { name: /Checkpoint breakdown/i }));
    expect(screen.getByRole('button', { name: 'Load+' })).toBeInTheDocument();
  });
});

describe('Theme System & Basemap Restoration', () => {
  it('migrates legacy system preference cleanly and exposes strictly Light and Dark theme controls', async () => {
    const user = userEvent.setup();
    window.localStorage.setItem(THEME_STORAGE_KEY, 'system');

    const matchMediaMock = vi.fn().mockImplementation((query: string) => ({
      matches: true,
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }));
    vi.stubGlobal('matchMedia', matchMediaMock);

    const onResetApp = vi.fn();
    render(
      <ThemeProvider>
        <TopNav onResetApp={onResetApp} />
      </ThemeProvider>
    );

    // Migrated legacy 'system' with OS dark preference -> 'dark', no System button exposed
    expect(document.documentElement.classList.contains('dark')).toBe(true);
    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe('dark');
    expect(screen.queryByRole('radio', { name: /System/i })).not.toBeInTheDocument();

    await user.click(screen.getByRole('radio', { name: /Light mode/i }));
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe('light');
    expect(document.documentElement.classList.contains('dark')).toBe(false);
    expect(document.documentElement.dataset.theme).toBe('light');

    await user.click(screen.getByRole('radio', { name: /Dark mode/i }));
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe('dark');
    expect(document.documentElement.classList.contains('dark')).toBe(true);

    // Logo/wordmark button acts as interactive home/reset trigger while preserving theme
    await user.click(screen.getByRole('button', { name: /HaulCast home — reset trip planner/i }));
    expect(onResetApp).toHaveBeenCalledTimes(1);
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe('dark');

    vi.unstubAllGlobals();
  });

  it('displays context-aware Forecast Explorer messages across lifecycle states and validates calendar dates', () => {
    const baseProps = {
      isLoading: false,
      error: null,
      onRetry: vi.fn(),
      hourOffset: 0,
      onChangeHour: vi.fn(),
      originTimezone: 'America/Chicago',
    };

    const { rerender } = render(
      <ForecastTimeline {...baseProps} hasOrigin={false} hasDestination={false} isAnalysisLoading={false} />
    );
    expect(screen.getByText('Select your origin to start planning a trip.')).toBeInTheDocument();

    rerender(
      <ForecastTimeline {...baseProps} hasOrigin={true} hasDestination={false} isAnalysisLoading={false} />
    );
    expect(screen.getByText('Choose your destination to continue.')).toBeInTheDocument();

    rerender(
      <ForecastTimeline {...baseProps} hasOrigin={true} hasDestination={true} isAnalysisLoading={false} />
    );
    expect(screen.getByText('Analyze your routes to unlock the 48-hour forecast.')).toBeInTheDocument();

    rerender(
      <ForecastTimeline {...baseProps} hasOrigin={true} hasDestination={true} isAnalysisLoading={true} />
    );
    expect(screen.getByText('Preparing your route weather forecast...')).toBeInTheDocument();

    rerender(
      <ForecastTimeline {...baseProps} isLoading={true} hasOrigin={true} hasDestination={true} isAnalysisLoading={false} />
    );
    expect(screen.getByText('Loading hourly weather conditions...')).toBeInTheDocument();

    rerender(
      <ForecastTimeline {...baseProps} error={new Error('Timeout')} hasOrigin={true} hasDestination={true} />
    );
    expect(screen.getByText('Unable to load the weather forecast.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Retry/i })).toBeInTheDocument();

    expect(() => buildIsoWithTimezone('2026-02-30', '08:00', 'America/Chicago')).toThrow(
      /Invalid calendar date/i
    );
  });

  it('supports keyboard navigation, Enter selection, blur validation hint, and metadata clearing in AddressAutocomplete', async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        query: 'Seattle',
        attribution: 'TomTom Search v2',
        results: [
          {
            id: 'sea-1',
            label: 'Seattle, WA, USA',
            latitude: 47.6062,
            longitude: -122.3321,
            timezone: 'America/Los_Angeles',
            utc_offset: '-08:00',
            country_code: 'USA',
            state_code: 'WA',
            city: 'Seattle',
          },
          {
            id: 'sea-2',
            label: 'SeaTac, WA, USA',
            latitude: 47.4489,
            longitude: -122.2889,
            timezone: 'America/Los_Angeles',
            utc_offset: '-08:00',
            country_code: 'USA',
            state_code: 'WA',
            city: 'SeaTac',
          },
        ],
      }),
    });
    vi.stubGlobal('fetch', fetchMock);

    const onSelect = vi.fn();
    const { rerender } = renderWithQuery(
      <AddressAutocomplete
        id="test-origin"
        label="Origin"
        placeholder="Enter origin"
        selected={null}
        onSelect={onSelect}
      />
    );

    const input = screen.getByLabelText('Origin');
    await user.click(input);
    await user.type(input, 'Seattle');

    await waitFor(() => expect(screen.getByText('SeaTac, WA, USA')).toBeInTheDocument());
    await user.keyboard('{ArrowDown}{Enter}');
    expect(onSelect).toHaveBeenCalledWith(expect.objectContaining({ label: 'SeaTac, WA, USA' }));

    // Simulate editing an already-selected address invalidating coordinates and blurring without re-selecting
    rerender(
      <AddressAutocomplete
        id="test-origin"
        label="Origin"
        placeholder="Enter origin"
        selected={{
          id: 'sea-2',
          label: 'SeaTac, WA, USA',
          latitude: 47.4489,
          longitude: -122.2889,
          timezone: 'America/Los_Angeles',
          utc_offset: '-08:00',
          country_code: 'USA',
          state_code: 'WA',
          city: 'SeaTac',
        }}
        onSelect={onSelect}
      />
    );
    await user.type(input, 'x');
    expect(onSelect).toHaveBeenCalledWith(null);

    rerender(
      <AddressAutocomplete
        id="test-origin"
        label="Origin"
        placeholder="Enter origin"
        selected={null}
        onSelect={onSelect}
      />
    );
    await user.tab();
    await user.tab();
    await waitFor(() =>
      expect(screen.getByText('Select a location from the suggestions list.')).toBeInTheDocument()
    );

    vi.unstubAllGlobals();
  });

  it('enhances light and dark basemap styles with zoom 3+ state borders, highways, water, and legible labels', () => {
    const rawStyle = {
      version: 8,
      sources: {},
      layers: [
        { id: 'background', type: 'background', paint: {} },
        { id: 'water', type: 'fill', source: 'openmaptiles', paint: {} },
        { id: 'boundary_3', type: 'line', source: 'openmaptiles', minzoom: 8, paint: {} },
        { id: 'highway_motorway_subtle', type: 'line', source: 'openmaptiles', minzoom: 6, paint: {} },
        { id: 'label_city', type: 'symbol', source: 'openmaptiles', minzoom: 5, layout: {}, paint: {} },
        { id: 'label_state', type: 'symbol', source: 'openmaptiles', minzoom: 5, layout: {}, paint: {} },
      ],
    } as unknown as StyleSpecification;

    const light = enhanceBasemapStyle(rawStyle, 'light');
    const lightBoundary = light.layers.find((l) => l.id === 'boundary_3');
    const lightMot = light.layers.find((l) => l.id === 'highway_motorway_subtle');
    const lightWater = light.layers.find((l) => l.id === 'water');
    expect(lightBoundary?.minzoom).toBe(3);
    expect('layout' in (lightBoundary as object)).toBe(false);
    expect(lightMot?.minzoom).toBe(3);
    expect((lightWater?.paint as Record<string, unknown>)['fill-color']).toBe('#B4D2E7');

    const dark = enhanceBasemapStyle(rawStyle, 'dark');
    const darkBg = dark.layers.find((l) => l.id === 'background');
    const darkWater = dark.layers.find((l) => l.id === 'water');
    const darkCity = dark.layers.find((l) => l.id === 'label_city');
    expect((darkBg?.paint as Record<string, unknown>)['background-color']).toBe('#111A2B');
    expect((darkWater?.paint as Record<string, unknown>)['fill-color']).toBe('#0B223D');
    expect((darkCity?.paint as Record<string, unknown>)['text-color']).toBe('#E2E8F0');
  });

  it('idempotently restores custom sources and layers across rapid theme switches', () => {
    const sources = new Map<string, unknown>();
    const layers = new Map<string, unknown>();
    const mockMap = {
      getSource: (id: string) => sources.get(id),
      addSource: vi.fn((id: string, spec: unknown) => sources.set(id, spec)),
      getLayer: (id: string) => layers.get(id),
      addLayer: vi.fn((spec: { id: string }) => layers.set(spec.id, spec)),
      setPaintProperty: vi.fn(),
    } as unknown as MapLibreMap;

    ensureCustomSourcesAndLayers(mockMap, 'light');
    expect(mockMap.addSource).toHaveBeenCalledTimes(5);
    expect(mockMap.addLayer).toHaveBeenCalledTimes(7);

    // Calling again after style restoration or theme toggle must not duplicate sources/layers
    ensureCustomSourcesAndLayers(mockMap, 'dark');
    expect(mockMap.addSource).toHaveBeenCalledTimes(5);
    expect(mockMap.addLayer).toHaveBeenCalledTimes(7);
    expect(mockMap.setPaintProperty).toHaveBeenCalledWith(
      'route-outlines-selected-layer',
      'line-color',
      '#F1F5F9'
    );
  });
});
