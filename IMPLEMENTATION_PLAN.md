# RouteShield — Implementation Plan

## 1. Environment & Feasibility Verification

### Verified Local Environment
- **OS:** Windows
- **Python:** CPython 3.12.6 (`C:\Users\hp\AppData\Local\Programs\Python\Python312\python.exe`) available via `uv venv --python 3.12`.
- **Node.js / npm:** Node `v22.13.1`, npm `11.13.0`.
- **Provider Migration Update:** Switched default routing & geocoding provider to **TomTom Freemium** (`ROUTING_PROVIDER=tomtom` + `TOMTOM_API_KEY` in `backend/.env`), keeping `HERE` as an optional secondary provider behind `factory.py`.
- **Open-Meteo:** Free public Forecast API (`https://api.open-meteo.com/v1/forecast`), no API key required for non-commercial/evaluation usage.
- **MapLibre Tiles:** OpenFreeMap Positron (`https://tiles.openfreemap.org/styles/positron`), free vector tile style requiring no API key.

### Verified External API Contracts

1. **TomTom Search API v2 (Primary Default) & HERE Geocoding (Optional)**
   - `GET https://api.tomtom.com/search/2/search/{query}.json` (`countrySet=US,CA,MX`, `typeahead=true`, `timeZone=iana`)
   - Enriches missing IANA timezones via cached Open-Meteo `timezone=auto` lookup when needed.

2. **TomTom Routing API v1 (Primary Default) & HERE Routing v8 (Optional)**
   - `GET https://api.tomtom.com/routing/1/calculateRoute/{origin}:{destination}/json`
   - Params: `travelMode=truck`, `departAt={UTC ISO-8601}`, `maxAlternatives=2`, `routeType=fastest`, `traffic=true`, `instructionsType=coded`, `computeTravelTimeFor=all`.
   - **Truck Weight Assumption:** User-entered `load_weight_lb` is **cargo weight**, NOT gross vehicle weight (GVW). We do **not** pass cargo weight directly as `vehicleWeight` / `grossWeight`; cargo weight is used exclusively for RouteShield wind-load risk escalation rules.
   - **Alternative Route Strategy:** Primary `maxAlternatives=2` returns up to 3 genuine truck corridors directly (verified live on 5 US corridors); bounded `avoid=tollRoads` and `routeType=eco` fallbacks are invoked only if `< 3` unique routes are returned. Never fabricate routes.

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
