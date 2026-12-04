import type {
  ApiErrorEnvelope,
  CorridorForecastResponse,
  GeocodeResponse,
  HealthResponse,
  RouteAnalysisResponse,
  RouteAnalyzeRequest,
} from '../types/routing';

const API_BASE_URL = (
  import.meta.env.VITE_API_BASE_URL || 'http://localhost:8000/api/v1'
).replace(/\/+$/, '');

export class ApiClientError extends Error {
  readonly code: string;
  readonly retryable: boolean;
  readonly status: number;

  constructor(message: string, code: string, retryable: boolean, status: number) {
    super(message);
    this.name = 'ApiClientError';
    this.code = code;
    this.retryable = retryable;
    this.status = status;
  }
}

async function handleResponse<T>(response: Response): Promise<T> {
  if (response.ok) {
    return (await response.json()) as T;
  }

  let code = 'HTTP_ERROR';
  let message = `Request failed with status ${response.status}.`;
  let retryable = response.status >= 500 || response.status === 429;

  try {
    const body = (await response.json()) as Partial<ApiErrorEnvelope>;
    if (body.error) {
      code = body.error.code || code;
      message = body.error.message || message;
      retryable = Boolean(body.error.retryable);
    }
  } catch {
    // Non-JSON error body
  }

  throw new ApiClientError(message, code, retryable, response.status);
}

export async function fetchHealth(signal?: AbortSignal): Promise<HealthResponse> {
  const res = await fetch(`${API_BASE_URL}/health/`, { signal });
  return handleResponse<HealthResponse>(res);
}

export async function searchGeocode(
  query: string,
  signal?: AbortSignal
): Promise<GeocodeResponse> {
  const params = new URLSearchParams({ q: query, limit: '6' });
  const res = await fetch(`${API_BASE_URL}/geocode/?${params.toString()}`, { signal });
  return handleResponse<GeocodeResponse>(res);
}

export async function analyzeRoutes(
  payload: RouteAnalyzeRequest,
  signal?: AbortSignal
): Promise<RouteAnalysisResponse> {
  let res: Response;
  try {
    res = await fetch(`${API_BASE_URL}/routes/analyze/`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal,
    });
  } catch (err) {
    if ((err as Error).name === 'AbortError') throw err;
    throw new ApiClientError(
      'Unable to reach RouteShield backend. Verify your network connection and server status.',
      'NETWORK_ERROR',
      true,
      0
    );
  }
  return handleResponse<RouteAnalysisResponse>(res);
}

export async function fetchCorridorForecast(
  analysisId: string,
  loadWeightLb: number,
  fallbackPolylines?: [number, number][][],
  signal?: AbortSignal
): Promise<CorridorForecastResponse> {
  const sendRequest = async (body: Record<string, unknown>) => {
    let res: Response;
    try {
      res = await fetch(`${API_BASE_URL}/weather/corridor/`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal,
      });
    } catch (err) {
      if ((err as Error).name === 'AbortError') throw err;
      throw new ApiClientError(
        'Corridor forecast network request failed.',
        'NETWORK_ERROR',
        true,
        0
      );
    }
    return handleResponse<CorridorForecastResponse>(res);
  };

  try {
    return await sendRequest({
      analysis_id: analysisId,
      load_weight_lb: loadWeightLb,
    });
  } catch (err) {
    if (
      err instanceof ApiClientError &&
      err.code === 'ANALYSIS_NOT_FOUND' &&
      fallbackPolylines &&
      fallbackPolylines.length > 0
    ) {
      return sendRequest({
        route_polylines: fallbackPolylines,
        load_weight_lb: loadWeightLb,
      });
    }
    throw err;
  }
}
