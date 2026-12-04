# RouteShield — Implementation Plan

## 1. Environment & Feasibility Verification

### Verified Local Environment
- **OS:** Windows
- **Python:** CPython 3.12.6 (`C:\Users\hp\AppData\Local\Programs\Python\Python312\python.exe`) available via `uv venv --python 3.12`.
- **Node.js / npm:** Node `v22.13.1`, npm `11.13.0`.
- **Credentials Check:** `HERE_API_KEY` is **not** currently present in environment variables.
  - **Action Required from User:** Obtain a free/developer HERE Platform API Key from [platform.here.com](https://platform.here.com/) with access to **HERE Routing API v8** and **HERE Geocoding & Search API v7 (`autosuggest` / `geocode`)** and set `HERE_API_KEY` in `backend/.env` before testing live routing/geocoding.
  - **Open-Meteo:** Free public Forecast API (`https://api.open-meteo.com/v1/forecast`), no API key required for non-commercial/evaluation usage.
  - **MapLibre Tiles:** OpenFreeMap Positron (`https://tiles.openfreemap.org/styles/positron`), free vector tile style requiring no API key.

### Verified External API Contracts

1. **HERE Geocoding & Search (`autosuggest` / `geocode`)**
   - `GET https://autosuggest.search.hereapi.com/v1/autosuggest`
   - Params: `q`, `at` (optional bias, default US center `39.8283,-98.5795`), `in=countryCode:USA,CAN,MEX` (or configurable North America / unrestricted), `limit=6`, `show=tz`, `apiKey=...`
   - Returns `items[]` with `title`, `id`, `resultType`, `address.label`, `position.{lat,lng}`, and `timeZone.{name,utcOffset}` when `show=tz` is passed.
   - Note: `autosuggest` items of type `chainQuery` or `categoryQuery` without `position` are filtered out; only items with valid `position.lat` and `position.lng` are returned. If `timeZone` is absent on an item, fallback lookup via `geocode` or `revgeocode` with `show=tz` is performed.

2. **HERE Routing API v8 (`/v8/routes`)**
   - `GET https://router.hereapi.com/v8/routes`
   - Params:
     - `origin={lat},{lng}`
     - `destination={lat},{lng}`
     - `transportMode=truck`
     - `departureTime={ISO-8601 UTC/offset}`
     - `alternatives=2` (requests up to 2 alternatives in addition to primary = up to 3 total)
     - `return=polyline,summary,notices`
     - `spans=duration,length,truckAttributes`
     - `vehicle[currentWeight]={kg}` (only when modeled explicitly; see truck configuration assumptions below)
     - `apiKey={HERE_API_KEY}`
   - **Truck Weight Assumption:** User-entered `load_weight_lb` is **cargo weight**, NOT gross vehicle weight (GVW). A standard Class 8 tractor + empty 53' dry van trailer tare weight is approximately `34,000–35,000 lb` (~15,876 kg), and typical US Interstate legal GVW cap is `80,000 lb`. We do **not** pass cargo weight directly as `vehicle[grossWeight]` or `vehicle[currentWeight]`. Instead, we use `transportMode=truck` with standard commercial truck routing, and document clearly that cargo weight is used for RouteShield wind-load escalation rules and optional estimated GVW (`tare 35,000 lb + cargo`), never claiming legal bridge/permit compliance.
   - **Alternative Route Strategy:** If primary request with `alternatives=2` returns fewer than 3 unique routes, attempt one bounded fallback query with `avoid[features]=tollRoad` (if not already satisfied) and deduplicate geometries by normalized polyline distance/Hausdorff/coordinate hash. Never fabricate routes.

3. **Open-Meteo Forecast API (`/v1/forecast`)**
   - `GET https://api.open-meteo.com/v1/forecast`
   - Supports batching multiple coordinates via comma-separated `latitude=...&longitude=...`.
   - Variables: `hourly=wind_speed_10m,rain,snowfall,wind_gusts_10m,temperature_2m,weather_code`
   - Explicit params: `timezone=UTC`, `wind_speed_unit=kmh`, `precipitation_unit=mm`, `forecast_days=7` (covers 0–48h slider + trips departing within forecast horizon).
   - Units verified: `wind_speed_10m` in `km/h` (instantaneous at timestamp `T`), `rain` in `mm` (preceding hour accumulation `(T-1h, T]`), `snowfall` in `cm` (preceding hour accumulation `(T-1h, T]`).
   - Normalized via `KMH_TO_MPH = 0.621371`, `MM_PER_INCH = 25.4`, `CM_PER_INCH = 2.54`.

---

## 2. Backend Response Contract & TypeScript Interfaces

### Endpoints (`/api/v1/`)
- `GET /api/v1/health/` -> `{ status, version, providers: { routing_configured, weather_base_url }, timestamp }`
- `GET /api/v1/geocode/?q=<query>` -> `{ query, results: GeocodingResult[], attribution }`
- `POST /api/v1/routes/analyze/` -> `RouteAnalysisResponse`
- `POST /api/v1/weather/corridor/` -> `CorridorForecastResponse`
- Structured error envelope on all 4xx/5xx:
  ```json
  {
    "error": {
      "code": "ERROR_CODE",
      "message": "Human-readable safe message",
      "retryable": false,
      "details": {}
    }
  }
  ```

---

## 3. Phased Execution Checklist

- [x] Inspect workspace and verify environment/provider feasibility
- [x] Create `IMPLEMENTATION_PLAN.md` and `.gitignore`
- [x] **Phase 1:** Scaffold `backend/` (Python 3.12 venv, Django, DRF, HTTPX, flexpolyline, Ruff, pytest) & `frontend/` (Vite, React, TS strict, Tailwind, MapLibre, Turf, TanStack Query, RHF, Zod); implement HERE providers, checkpoint generator, ETA calculator
- [x] **Phase 2:** Implement Open-Meteo provider, forecast matcher, unit conversions, pure `risk_engine.py`, `aggregation.py`, `recommendation.py`, and unit tests
- [x] **Phase 3:** Implement DRF views/serializers/error handling, frontend layout, trip planning form, MapLibre interactive map, route cards, checkpoint panel, loading/error states
- [x] **Phase 4:** Implement `corridor_service.py`, `/api/v1/weather/corridor/`, MapLibre corridor heatmap layer, 0–48h timeline slider with playback, caching & performance optimizations
- [x] **Phase 5:** Integration tests, frontend Vitest suite, `.github/workflows/ci.yml`, Render & Vercel deployment files, `docs/architecture.md`, `docs/api.md`, `docs/loom-script.md`, `README.md`, and final verification
