# RouteShield — Verification & Quality Audit Report

**Audit Date:** December 4, 2026  
**Scope:** End-to-end verification across live APIs (where credentials exist), business logic invariants, Playwright headless Chrome E2E testing, corridor heatmap performance, and production readiness.

---

## 1. Executive Summary & Production Readiness Verdict

**Verdict:** **Conditionally Ready for Deployment (Blocked on `HERE_API_KEY` live verification)**

All application logic, unit/integration test suites (69 backend tests, 6 frontend tests), linters, TypeScript strict checks, production builds, Django 5.2 LTS security upgrade, and browser E2E flows against live Open-Meteo + OpenFreeMap tiles passed after fixing 1 Critical, 4 High, and 4 Medium defects discovered during this audit.

**External Credential Blocker:** `backend/.env` does not exist and `HERE_API_KEY` is unset in the environment. Therefore, live HERE Geocoding and HERE Routing v8 API responses across five US corridors could **not** be verified against HERE's servers during this audit and remain unverified until a valid `HERE_API_KEY` is provided.

---

## 2. Live API Verification Results

### 2.1 Open-Meteo Forecast API (Verified Live)
- **Endpoint Tested:** `https://api.open-meteo.com/v1/forecast`
- **Parameters Verified:** `hourly=wind_speed_10m,rain,snowfall,wind_gusts_10m,temperature_2m,weather_code`, `wind_speed_unit=kmh`, `precipitation_unit=mm`, `timezone=UTC`, `forecast_days=3` / `4`.
- **5-City Batch Probe (Chicago, Detroit, Denver, Omaha, Seattle):**
  - HTTP Status: **`200 OK`**
  - Measured Latency: **`1,514.8 ms`**
  - Payload Size: **`18,405 bytes`**
  - Verified Units Returned (`hourly_units`): `wind_speed_10m: "km/h"`, `rain: "mm"`, `snowfall: "cm"`, `wind_gusts_10m: "km/h"`, `temperature_2m: "°C"`, `weather_code: "wmo code"`.
  - Forecast Horizon: `72` hourly slots (`2026-12-04T00:00` to `2026-12-06T23:00` UTC).
- **Live Corridor Grid Probe (`CorridorService`, Chicago → Detroit corridor):**
  - HTTP Status: **`200 OK`** (batched across 3 Open-Meteo requests of 50 / 50 / 8 points)
  - Measured End-to-End Latency: **`2,132.7 ms`**
  - Points Sampled / Available: **`108 / 108` (`100.0%` coverage)**
  - Forecast Horizon Matrix: **`49` hourly slots (`0–48h`)** from `2026-12-04T09:00:00+00:00` to `2026-12-06T09:00:00+00:00`.
- **Browser-Initiated Live `POST /api/v1/weather/corridor/` (3-route Chicago → Detroit corridor):**
  - HTTP Status: **`200 OK`**
  - Measured Browser Wait Time: **`397.6 ms`** (warm cache / pooled HTTP) / **`18,926 bytes`** JSON payload
  - Grid Sampled: **`144` points** (`±15.0 mi` corridor, `15.0 mi` along-track step, `100.0%` coverage, `49` timestamps).

### 2.2 HERE Geocoding & Routing v8 (Blocked — Credential Missing)
- **Status:** **Blocked (`503 PROVIDER_NOT_CONFIGURED`)** — `HERE_API_KEY` is absent from `backend/.env` and environment variables.
- **Verified Behavior Without Key:**
  - `GET /api/v1/health/` returned `200 OK` with `"routing_configured": false`.
  - `GET /api/v1/geocode/?q=Chicago` returned `503 Service Unavailable` (`"code": "PROVIDER_NOT_CONFIGURED"`) with no secret leakage.
  - `POST /api/v1/routes/analyze/` returned `503 Service Unavailable` (`"code": "PROVIDER_NOT_CONFIGURED"`).
- **Not Yet Verified Live:** 5 real US O/D corridors against HERE Routing v8, live multi-alternative route generation, and real HERE `flexpolyline` + `spans` responses. Tested against `httpx.MockTransport` fixtures in `backend/routing/tests/test_providers_and_api.py`.

---

## 3. Business Logic Audit Findings

Independent code review across `risk_engine.py`, `aggregation.py`, `recommendation.py`, `checkpoint_service.py`, `weather_service.py`, `corridor_service.py`, and `datetime.ts` confirmed:
- **Thresholds & Boundary Precision:** Unrounded float comparisons preserve exact assessment boundaries (e.g., wind `< 25 / < 35 / < 45 / < 55 / >= 55`; rain `< 0.10 / < 0.25 / < 0.50 / <= 1.00 / > 1.00`; snow `< 0.5 / < 1.0 / < 2.0 / <= 3.0 / > 3.0`).
- **Load Escalation:** Strict greater-than checks (`load_weight_lb > 30000.0` for `45..55 mph` -> `NO_TRAVEL`, `load_weight_lb > 40000.0` for `35..45 mph` -> `SEVERE`). Exactly `30,000` lb and `40,000` lb do not escalate.
- **Unknown & No Travel Precedence:** Missing weather values stay `None` (`Unknown`), never coerced to `0.0` or `LOW`. A known `NO_TRAVEL` hazard overrides missing non-triggering measurements; segment aggregation marks unknown intervals `Unknown` unless either bounding checkpoint establishes `NO_TRAVEL`.
- **Checkpoints & ETAs:** Geodesic Haversine (`EARTH_RADIUS_METERS = 6,371,008.8`) + great-circle interpolation along decoded polylines; destination deduplicated within `0.02 mi`; `segment_spans` ETA interpolation fixed to retain span alignment even when duplicate vertices exist.
- **Timezone & DST Handling:** Double-pass `Intl.DateTimeFormat` offset refinement in `frontend/src/utils/datetime.ts` resolves spring-forward / fall-back DST offsets accurately; backend normalizes all internal timestamps to UTC.
- **Deterministic Ranking:** Exact lexicographical tuple `(severe_miles, high_miles, average_risk, duration_seconds, id)` excluding `NO_TRAVEL` and incomplete-coverage routes.

---

## 4. Browser End-to-End & Visual Audit Results

Executed using headless Google Chrome via Playwright (`e2e_audit.py`) against the running Django backend (`127.0.0.1:8000`) and Vite frontend (`localhost:5173`):

- **Unmocked Backend Flows Exercised:**
  - Initial load (`GET /api/v1/health/` -> `200 OK`, `"API Key Required"` status badge).
  - Form validation (negative load weight `-50`, missing origin/destination -> Zod errors, zero request sent).
  - Debounced geocoding (`GET /api/v1/geocode/?q=Chicago` -> `503`).
  - `Load Example Trip`, `10/25/50 mi` interval toggles, `Analyze Routes` -> `503` error banner rendered while preserving all form inputs.
- **Interactive UI / MapLibre / Live Corridor Flows Exercised** *(Playwright route fixtures used strictly for `/api/v1/geocode/` and `/api/v1/routes/analyze/` due to missing `HERE_API_KEY`; `/api/v1/weather/corridor/` hit live Django + Open-Meteo)*:
  - Autocomplete selection for Origin & Destination, 3-route display, Recommendation banner, Route card switching (`Route A`/`Route B`), Checkpoint Details panel expansion, Checkpoint row click -> MapLibre `Popup` with ETA, wind/rain/snow, `Load+` badge, and explanation.
  - Heatmap & Checkpoints layer toggles.
  - Forecast timeline scrubbing at hours `0`, `12`, `24`, `36`, `48` + Play/Pause:
    - All 5 target hour labels (`+0h`, `+12h`, `+24h`, `+36h`, `+48h`) verified visible.
    - **`0` extra `/api/v1/weather/corridor/` requests** triggered during slider scrubbing and playback.
    - **Map viewport (`O`/`D` marker screen coordinates) preserved identically** during slider scrubbing (`viewport_preserved_during_timeline: true`).
    - Route recommendation remained anchored to departure ETAs (`recommendation_still_intact: true`).
  - Repeated trip analysis (`10 mi` interval re-submission).
  - Uncaught page errors: **`0`**.
  - Horizontal overflow checks (`scrollWidth / innerWidth`):
    - `1440×900`: `1440 / 1440` (zero overflow)
    - `1280×800`: `1280 / 1280` (zero overflow)
    - `390×844` (mobile): `390 / 390` (zero overflow)

### Captured Screenshots (Scratch Artifact Directory)
- `C:\Users\hp\.gemini\antigravity\brain\e69fb78e-cebf-448d-b23c-615efc81460e\scratch\screenshots\01_initial_1440x900.png`
- `C:\Users\hp\.gemini\antigravity\brain\e69fb78e-cebf-448d-b23c-615efc81460e\scratch\screenshots\02_live_503_error_1440x900.png`
- `C:\Users\hp\.gemini\antigravity\brain\e69fb78e-cebf-448d-b23c-615efc81460e\scratch\screenshots\03_analyzed_1440x900.png`
- `C:\Users\hp\.gemini\antigravity\brain\e69fb78e-cebf-448d-b23c-615efc81460e\scratch\screenshots\04_checkpoint_popup_1440x900.png`
- `C:\Users\hp\.gemini\antigravity\brain\e69fb78e-cebf-448d-b23c-615efc81460e\scratch\screenshots\05_desktop_1280x800.png`
- `C:\Users\hp\.gemini\antigravity\brain\e69fb78e-cebf-448d-b23c-615efc81460e\scratch\screenshots\06_mobile_390x844.png`

---

## 5. Bugs Discovered & Fixed

| Severity | Component | Defect Discovered | Fix Applied | Status |
|---|---|---|---|---|
| **Critical** | `backend/config/wsgi.py` | Imported `get_asgi_application` from `django.core.wsgi`, causing `ImportError` on `runserver` and Gunicorn startup. | Fixed import & call to `get_wsgi_application()` and added `test_wsgi_and_asgi_applications_importable`. | **Fixed** |
| **High** | `frontend/src/components/map/RouteMap.tsx` | Custom sources/layers registered on `map.on('load')`, which stalled when remote PBF tiles took >7s, leaving routes, markers, and heatmap unrendered. | Switched to idempotent `map.on('style.load')` registration so layers/routes mount immediately (~200ms). | **Fixed** |
| **High** | `frontend/src/components/map/RouteMap.tsx` | Initial `heatmap-weight` (`0.16` for Low) and `heatmap-intensity` (`0.7..1.35`) allowed overlapping Low-risk corridor points to stack into amber/orange/red, then over-correction hid Low points. | Recalibrated weights (`0 -> 0.08`, `1 -> 0.32`, `2 -> 0.58`, `3 -> 0.85`, `4 -> 1.0`), intensity (`0.35..0.75`), and density color stops so Low stays visibly green even when overlapping, without masking Severe/No Travel. | **Fixed** |
| **High** | `render.yaml` & `frontend/src/services/api.ts` | `render.yaml` configured `--workers 2` with process-local `LocMemCache`, causing `analysis_id` lookups on `/weather/corridor/` to fail 50% of the time across workers. | Updated `render.yaml` to `--workers 1 --threads 8 --worker-class gthread` and added automatic `route_polylines` fallback in `fetchCorridorForecast` on `404 ANALYSIS_NOT_FOUND`. | **Fixed** |
| **High** | `backend/requirements.txt` | Django 5.1.15 reached End-of-Life on Dec 31, 2025. | Upgraded to **Django 5.2.20 LTS** (`Django>=5.2,<5.3`, security support through April 30, 2028) and re-verified all tests. | **Fixed** |
| **Medium** | `backend/routing/services/checkpoint_service.py` | Duplicate consecutive polyline vertices in a section caused `len(coords) != len(raw_coords)`, silently disabling `segment_spans` ETA mode. | Built cumulative distance/duration profiles on raw indices before pruning zero-length duplicates; added unit test `test_segment_spans_preserved_with_duplicate_vertices`. | **Fixed** |
| **Medium** | `backend/routing/services/corridor_service.py` | `forecast_days=3` (72h from `00:00Z`) sat on the exact boundary for late-UTC 48h timeline runs. | Increased to `forecast_days=4` (96h) for guaranteed 49-slot horizon headroom. | **Fixed** |
| **Medium** | `frontend/src/components/map/RouteMap.tsx` & `RiskLegend.tsx` | Top-right zoom pill stretched to match toggle box width; mobile resize left map height unpinned; `1280×800` legend collided with OpenFreeMap attribution. | Added `items-end` on map controls, `ResizeObserver` + `h-[440px] lg:h-auto`, compact `grid-cols-3` legend below `xl`, and `max-w-[320px]` at `sm+`. | **Fixed** |
| **Low** | `frontend/index.html` | Missing favicon caused a `404` console log on initial page load. | Added inline SVG shield `<link rel="icon">`. | **Fixed** |

---

## 6. Performance & Bundle Measurements

- **Frontend Production Build (`tsc -b && vite build`):**
  - Main bundle: `352.92 kB` (`105.40 kB` gzip)
  - Lazy-loaded `RouteMap` chunk: `817.89 kB` (`222.77 kB` gzip)
  - **Chunk Investigation:** Switching from `import * as turf` to named imports (`bbox, featureCollection, lineString`) confirmed Vite already tree-shook `@turf/turf`; ~98% of the `817 kB` chunk is `maplibre-gl` (WebGL renderer + vector tile PBF parser + worker). Keeping `RouteMap` behind `React.lazy` ensures zero impact on initial page load time.
- **Open-Meteo Live Latency:** `1,514.8 ms` (5-point probe), `2,132.7 ms` (108-point cold corridor), `397.6 ms` (144-point warm browser corridor request, `18,926` bytes).
- **Backend Unit & API Test Runtime:** `69 passed in 0.92s` (Django `5.2.20`).

---

## 7. Final Verification Results (Post-Fix)

- `python backend/manage.py check`: Passed (`0 issues`).
- `ruff check backend`: `All checks passed!`
- `pytest backend -v`: **`69 passed`** (mocked HERE/Open-Meteo HTTP transports in integration suite).
- `npm --prefix frontend run lint`: Passed (`0` errors).
- `npm --prefix frontend run test`: **`6 passed`** (Vitest + RTL).
- `npm --prefix frontend run build`: `tsc -b && vite build` exited `0`.

---

## 8. Recommended Demonstration Trip & Limitations

- **Recommended Demo Trip:** **Chicago, IL (`41.8781, -87.6298`) → Detroit, MI (`42.3314, -83.0458`)**, `42,000 lb` cargo, `25-mile` checkpoints (pre-wired in **Load Example Trip**). It crosses a timezone boundary (`America/Chicago` CST → `America/Detroit` EST), exercises Great Lakes corridor winds, and tests the `> 40,000 lb` cargo escalation tier.
- **Remaining Limitations:** Live HERE Routing v8 and Geocoding calls remain unverified until `HERE_API_KEY` is added to `backend/.env`; Render/Vercel live URLs remain undeployed until authorized; cargo weight models weather wind-load risk rather than legal GVW/bridge permitting; checkpoint & corridor heatmaps remain hourly sampled approximations.
