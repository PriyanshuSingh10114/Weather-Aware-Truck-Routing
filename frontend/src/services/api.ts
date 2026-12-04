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

const DEFAULT_TIMEOUT_MS = 28_000;
const GEOCODE_TIMEOUT_MS = 12_000;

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

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs: number,
  networkMessage: string
): Promise<Response> {
  const timeoutController = new AbortController();
  let timedOut = false;

  const timer = window.setTimeout(() => {
    timedOut = true;
    timeoutController.abort();
  }, timeoutMs);

  const externalSignal = init.signal;
  const onExternalAbort = () => timeoutController.abort();
  if (externalSignal) {
    if (externalSignal.aborted) {
      window.clearTimeout(timer);
      throw new DOMException('Aborted', 'AbortError');
    }
    externalSignal.addEventListener('abort', onExternalAbort, { once: true });
  }

  try {
    return await fetch(url, { ...init, signal: timeoutController.signal });
  } catch (err) {
    if (timedOut) {
      throw new ApiClientError(
        'The request timed out waiting for the server. Please try again.',
        'CLIENT_TIMEOUT',
        true,
        504
      );
    }
    if ((err as Error).name === 'AbortError') {
      throw err;
    }
    throw new ApiClientError(networkMessage, 'NETWORK_ERROR', true, 0);
  } finally {
    window.clearTimeout(timer);
    if (externalSignal) {
      externalSignal.removeEventListener('abort', onExternalAbort);
    }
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
  const res = await fetchWithTimeout(
    `${API_BASE_URL}/health/`,
    { signal },
    8_000,
    'Unable to reach HaulCast backend health endpoint.'
  );
  return handleResponse<HealthResponse>(res);
}

export async function searchGeocode(
  query: string,
  signal?: AbortSignal
): Promise<GeocodeResponse> {
  const params = new URLSearchParams({ q: query, limit: '6' });
  const res = await fetchWithTimeout(
    `${API_BASE_URL}/geocode/?${params.toString()}`,
    { signal },
    GEOCODE_TIMEOUT_MS,
    'Unable to reach HaulCast location search. Check your connection.'
  );
  return handleResponse<GeocodeResponse>(res);
}

export async function analyzeRoutes(
  payload: RouteAnalyzeRequest,
  signal?: AbortSignal
): Promise<RouteAnalysisResponse> {
  const res = await fetchWithTimeout(
    `${API_BASE_URL}/routes/analyze/`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal,
    },
    DEFAULT_TIMEOUT_MS,
    'Unable to reach HaulCast backend. Verify your network connection and server status.'
  );
  return handleResponse<RouteAnalysisResponse>(res);
}

export async function fetchCorridorForecast(
  analysisId: string,
  loadWeightLb: number,
  fallbackPolylines?: [number, number][][],
  signal?: AbortSignal
): Promise<CorridorForecastResponse> {
  const sendRequest = async (body: Record<string, unknown>) => {
    const res = await fetchWithTimeout(
      `${API_BASE_URL}/weather/corridor/`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal,
      },
      DEFAULT_TIMEOUT_MS,
      'Corridor forecast network request failed.'
    );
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
