export type RiskSlug = 'low' | 'moderate' | 'high' | 'severe' | 'no_travel' | 'unknown';

export type RecommendationStatus =
  | 'recommended'
  | 'all_unsafe'
  | 'insufficient_forecast'
  | 'no_routes';

export interface GeocodingResult {
  id: string;
  label: string;
  latitude: number;
  longitude: number;
  timezone: string | null;
  utc_offset: string | null;
  country_code: string | null;
  state_code: string | null;
  city: string | null;
}

export interface GeocodeResponse {
  query: string;
  results: GeocodingResult[];
  attribution: string;
}

export interface HealthResponse {
  status: string;
  service: string;
  version: string;
  providers: {
    active_provider?: 'tomtom' | 'here';
    routing_provider: string;
    geocoding_provider: string;
    routing_configured: boolean;
    weather_provider: string;
    weather_base_url: string;
  };
  timestamp_utc: string;
}

export interface LocationInput {
  label: string;
  latitude: number;
  longitude: number;
  timezone?: string | null;
}

export interface RouteAnalyzeRequest {
  origin: LocationInput;
  destination: LocationInput;
  departure_at: string;
  load_weight_lb: number;
  checkpoint_interval_miles: 10 | 25 | 50;
}

export interface CheckpointWeather {
  wind_speed_mph: number | null;
  rain_in_per_hr: number | null;
  snow_in_per_hr: number | null;
  wind_gust_mph: number | null;
  temperature_f: number | null;
  weather_code: number | null;
  wind_forecast_time_utc: string | null;
  precip_forecast_time_utc: string | null;
  available: boolean;
}

export interface CheckpointRisk {
  wind: RiskSlug;
  load_adjusted_wind: RiskSlug;
  rain: RiskSlug;
  snow: RiskSlug;
  final: RiskSlug;
  final_label: string;
  score: number | null;
  color: string;
  load_escalated: boolean;
  is_unknown: boolean;
  explanation: string;
}

export interface RouteCheckpoint {
  id: string;
  index: number;
  latitude: number;
  longitude: number;
  distance_miles: number;
  elapsed_seconds: number;
  eta_utc: string;
  weather: CheckpointWeather;
  risk: CheckpointRisk;
}

export interface RiskSegment {
  start_checkpoint_id: string;
  end_checkpoint_id: string;
  start_distance_miles: number;
  end_distance_miles: number;
  distance_miles: number;
  risk: RiskSlug;
  risk_label: string;
  color: string;
  coordinates: [number, number][]; // GeoJSON [lng, lat]
}

export interface RouteSummary {
  low_miles: number;
  moderate_miles: number;
  high_miles: number;
  severe_miles: number;
  no_travel_miles: number;
  unknown_miles: number;
  total_distance_miles: number;
  known_distance_miles: number;
  average_risk: number | null;
  average_risk_is_partial: boolean;
  max_checkpoint_risk: RiskSlug;
  max_checkpoint_risk_label: string;
  has_no_travel: boolean;
  total_checkpoints: number;
  known_checkpoints: number;
  coverage_percent: number;
  is_complete_coverage: boolean;
}

export interface AnalyzedRoute {
  id: string;
  name: string;
  color: string;
  strategy: string;
  notices: string[];
  distance_miles: number;
  geometry_distance_miles: number;
  duration_seconds: number;
  destination_eta_utc: string;
  eta_method: 'segment_spans' | 'distance_proportional';
  geometry: {
    type: 'LineString';
    coordinates: [number, number][]; // GeoJSON [lng, lat]
  };
  risk_segments: RiskSegment[];
  checkpoints: RouteCheckpoint[];
  summary: RouteSummary;
  is_recommended: boolean;
  is_fastest: boolean;
  duration_delta_vs_fastest_seconds: number;
  status_badge: string;
}

export interface RouteRecommendation {
  recommended_route_id: string | null;
  fastest_route_id: string | null;
  status: RecommendationStatus;
  explanation: string;
  advisory_action: string | null;
  ranked_route_ids: string[];
}

export interface RouteAnalysisResponse {
  analysis_id: string;
  origin: LocationInput;
  destination: LocationInput;
  departure_at_input: string;
  departure_at_utc: string;
  load_weight_lb: number;
  checkpoint_interval_miles: 10 | 25 | 50;
  routes_requested: number;
  routes_returned: number;
  routes: AnalyzedRoute[];
  recommendation: RouteRecommendation;
  forecast_coverage: {
    routes_with_complete_coverage: number;
    total_routes: number;
    all_complete: boolean;
  };
  warnings: string[];
  forecast_reference_time_utc: string;
  data_freshness: {
    generated_at_utc: string;
    analysis_latency_ms: number;
    weather_cache_ttl_seconds: number;
  };
  attribution: {
    routing: string;
    weather: string;
    truck_configuration_note: string;
  };
  disclaimer: string;
}

export interface CorridorForecastResponse {
  analysis_id: string | null;
  horizon_hours: number;
  forecast_reference_time_utc: string;
  timestamps_utc: string[];
  points: [number, number][]; // GeoJSON [lng, lat]
  hourly_risks: number[][]; // [hour][pointIdx] -> 0..4 or -1
  coverage: {
    corridor_half_width_miles: number;
    along_step_miles: number;
    point_count: number;
    max_budget: number;
    available_points: number;
    coverage_percent: number;
  };
  load_weight_lb: number;
  attribution: string;
  disclaimer: string;
}

export interface ApiErrorEnvelope {
  error: {
    code: string;
    message: string;
    retryable: boolean;
    details?: Record<string, unknown>;
  };
}
