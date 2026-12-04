# RouteShield — Final Provider Migration & Verification Report

**Audit Date:** December 4, 2026  
**Active Routing & Geocoding Provider:** **TomTom** (`ROUTING_PROVIDER=tomtom`, Classic Search v2 + Truck Routing v1)  
**Weather Provider:** Open-Meteo Forecast API (`/v1/forecast`)  
**Optional Fallback Provider:** HERE Technologies (`ROUTING_PROVIDER=here`)

---

## 1. Executive Summary & Production Readiness Verdict

**Verdict:** **Ready for Public Deployment (Render + Vercel)**

RouteShield has been migrated to **TomTom Freemium** as its default routing and geocoding provider, tested live across all 5 required US corridors, verified end-to-end in headless Chrome **with zero API mocking**, and validated against a risk-exact WebGL corridor visualization. All backend (`71 passed`), frontend (`6 passed`), lint (`Ruff` + `ESLint`), TypeScript strict checks, and Vite production builds pass cleanly.

---

## 2. Live API Verification Results (Unmocked)

### 2.1 TomTom Search v2 + TomTom Truck Routing v1 + Open-Meteo (5 US Corridors)
Tested with `ROUTING_PROVIDER=tomtom`, `TOMTOM_API_KEY` loaded from `backend/.env`, `load_weight_lb=42000`, `checkpoint_interval_miles=25`, `departure_at=+2h UTC`:

| Corridor | Geocoding Status & Latency | Routing Status & Latency | Distinct Truck Routes | Route Breakdown (`distance` / `duration` / `ETA method` / `avg_risk`) | Open-Meteo Coverage | Warnings |
|---|---|---|---:|---|---|---|
| **Chicago, IL → Detroit, MI** | `200 OK` (`5,434.7 ms`) | `200 OK` (`5,939.3 ms`) | **3** | **A (Rec):** 284.62 mi, 257.1m (`segment_spans`, 0.1216)<br>**B:** 305.20 mi, 275.6m (`segment_spans`, 1.3277)<br>**C:** 334.85 mi, 302.6m (`segment_spans`, 0.1787) | `100.0%` | None |
| **Dallas, TX → Houston, TX** | `200 OK` (`5,863.3 ms`) | `200 OK` (`6,821.9 ms`) | **3** | **A (Rec):** 238.89 mi, 207.1m (`segment_spans`, 0.0000)<br>**C:** 241.85 mi, 209.4m (`segment_spans`, 0.0000)<br>**B:** 274.05 mi, 260.4m (`segment_spans`, 0.0000) | `100.0%` | None |
| **Denver, CO → Salt Lake City, UT** | `200 OK` (`12,073.0 ms`) | `200 OK` (`6,437.0 ms`) | **3** | **A (Rec):** 534.88 mi, 454.1m (`segment_spans`, 0.0935)<br>**B:** 525.26 mi, 476.9m (`segment_spans`, 0.0952)<br>**C:** 489.00 mi, 537.2m (`segment_spans`, 0.1022) | `100.0%` | None |
| **New York, NY → Boston, MA** | `200 OK` (`5,617.9 ms`) | `200 OK` (`6,075.0 ms`) | **3** | **A (Rec):** 220.84 mi, 237.5m (`segment_spans`, 0.0000)<br>**C:** 233.21 mi, 260.5m (`segment_spans`, 0.0000)<br>**B:** 248.73 mi, 264.3m (`segment_spans`, 0.0000) | `100.0%` | None |
| **Chicago, IL → Minneapolis, MN** | `200 OK` (`2,370.6 ms`) | `200 OK` (`6,427.8 ms`) | **3** | **B (Rec):** 464.96 mi, 452.8m (`segment_spans`, 0.0538)<br>**A (Fast):** 408.25 mi, 348.9m (`segment_spans`, 0.3062)<br>**C:** 564.93 mi, 474.1m (`segment_spans`, 0.2655) | `100.0%` | None |

**Key Observations:**
- Every corridor returned **3 genuine, distinct commercial truck routes** (`travelMode=truck`, `maxAlternatives=2`) with zero duplicated or fabricated routes.
- All 15 routes across the 5 corridors resolved **`segment_spans` ETAs** from TomTom `guidance.instructions` (`pointIndex`, `travelTimeInSeconds`) and achieved **`100.0%` Open-Meteo hourly coverage**.
- On **Chicago, IL → Minneapolis, MN** (at `16:05` test run), live Open-Meteo weather caused the deterministic engine to recommend **Route B** (`464.96 mi`, `avg_risk: 0.0538`) over fastest **Route A** (`408.25 mi`, `avg_risk: 0.3062`).
- Open-Meteo 5-city direct unit verification confirmed `HTTP 200 OK` (`1,514.8 ms`, `18,405 bytes`) with `wind_speed_10m` in `km/h`, `rain` in `mm`, and `snowfall` in `cm`.

---

## 3. Unmocked Browser End-to-End Verification

Executed with Playwright headless Chrome (`e2e_live_unmocked.py`) against `http://localhost:5173` and `http://127.0.0.1:8000` **with zero request interception or mocking**:

- **Live Network Calls Observed:**
  - `GET /api/v1/health/` → `200 OK` (`361 bytes`, `"TomTom Truck Routing v1 + Open-Meteo"` badge)
  - `GET /api/v1/geocode/?q=Chicago%2C+IL&limit=6` → `200 OK` (`1,423 bytes`)
  - `GET /api/v1/geocode/?q=Minneapolis%2C+MN&limit=6` → `200 OK` (`1,649 bytes`)
  - `POST /api/v1/routes/analyze/` → `200 OK` (`536,775 bytes` uncompressed; `3` routes returned; `6,637.1 ms` backend latency)
  - `POST /api/v1/weather/corridor/` → `200 OK` (`18,505 bytes`; `140` sampled points; `100.0%` coverage; `49` hourly slots)
- **Interactive Flows Verified:**
  - TomTom address autocomplete selection (`Chicago, IL, USA` → `Minneapolis, MN, USA`, `America/Chicago` inferred timezone).
  - Load weight (`42000 lb`) & checkpoint interval toggles (`10 / 25 / 50 mi`).
  - Route card switching (`Route A`, `Route B`), Checkpoint Weather Breakdown drawer, checkpoint row click opening MapLibre `Popup`, Heatmap & Checkpoints layer toggles.
  - Forecast timeline slider across hours `0`, `12`, `24`, `36`, `48` + Play/Pause playback:
    - **`0` extra network calls** triggered during slider scrubbing or playback (`api_calls_before_slider = 5`, `api_calls_after_slider = 5`).
    - **Map viewport preserved** identically (`viewport_preserved: true`).
  - Browser console errors: **`0`**. Uncaught page errors: **`0`**.
  - Horizontal overflow (`scrollWidth / innerWidth`): `1440/1440`, `1280/1280`, `390/390`.

### Saved Project-Relative Screenshots
- [`docs/screenshots/desktop-1440x900.png`](docs/screenshots/desktop-1440x900.png)
- [`docs/screenshots/checkpoint-popup-1440x900.png`](docs/screenshots/checkpoint-popup-1440x900.png)
- [`docs/screenshots/desktop-1280x800.png`](docs/screenshots/desktop-1280x800.png)
- [`docs/screenshots/mobile-390x844.png`](docs/screenshots/mobile-390x844.png)

---

## 4. Heatmap Correctness Audit

During audit Phase 4/7, native MapLibre `type: 'heatmap'` (Kernel Density Estimation) was replaced in `RouteMap.tsx` with a **risk-exact WebGL radial weather field** (`type: 'circle'`, `circle-blur: 0.9`, zoom-scaled `circle-radius`, `circle-sort-key: ['get', 'risk']`, direct `match` color mapping):
- **Overlapping Low-risk (`0`) points:** Remain `#16A34A` (Low Green) at all zoom levels; never sum into Amber/Red.
- **Isolated High (`2`), Severe (`3`), or No Travel (`4`) points:** Render in their exact tier color even without neighboring hazard points.
- **Mixed-risk neighboring points:** Composite cleanly via `circle-sort-key` so higher risk tiers sit on top of adjacent lower-risk cells (verified visually in `desktop-1280x800.png` showing real Moderate amber pockets in southern MN / northern IA alongside Low green cells).
- **Missing weather (`-1`):** Rendered separately on `corridor-unknown-layer` in muted slate.

---

## 5. Bugs Discovered & Fixed Across Full Audit + Migration

| Severity | Component | Defect Discovered | Fix Applied | Status |
|---|---|---|---|---|
| **Critical** | `backend/config/wsgi.py` | Imported `get_asgi_application` from `django.core.wsgi`, crashing `runserver` / Gunicorn. | Fixed to `get_wsgi_application()` + regression test. | **Fixed** |
| **Critical** | `backend/config/settings.py` | `httpx` logged outbound request URLs (including `?key=...`) at `INFO` level. | Suppressed `httpx` and `httpcore` loggers to `WARNING` in `LOGGING["loggers"]`. | **Fixed** |
| **High** | `frontend/src/components/map/RouteMap.tsx` | `map.on('load')` stalled when remote PBF tiles took >7s, blocking routes and markers. | Switched to idempotent `map.on('style.load')`. | **Fixed** |
| **High** | `frontend/src/components/map/RouteMap.tsx` | KDE `type: 'heatmap'` stacked overlapping Low-risk points into Amber/Red and under-weighted isolated Severe points. | Replaced with risk-exact WebGL `circle-blur: 0.9` + `circle-sort-key` field. | **Fixed** |
| **High** | `render.yaml` & `frontend/src/services/api.ts` | `--workers 2` with `LocMemCache` broke `analysis_id` corridor lookups across processes. | Updated to `--workers 1 --threads 8 --worker-class gthread` + `route_polylines` fallback on `404`. | **Fixed** |
| **High** | `backend/requirements.txt` | Django 5.1.15 reached EOL on Dec 31, 2025. | Upgraded to **Django 5.2.20 LTS** (`Django>=5.2,<5.3`). | **Fixed** |
| **Medium** | `backend/routing/providers/tomtom.py` | Missing bounded retries on transient errors and loose JSON type guards on malformed payloads. | Added `_request_tomtom_json` pooling + retries, `_safe_float` guards, and `routeType=eco` fallback. | **Fixed** |
| **Medium** | `backend/routing/services/checkpoint_service.py` | Duplicate consecutive polyline vertices disabled `segment_spans` ETA mode. | Built raw-index cumulative profiles before pruning zero-length duplicates. | **Fixed** |
| **Medium** | `backend/routing/services/corridor_service.py` | `forecast_days=3` sat on the 48h boundary for late-UTC queries. | Increased to `forecast_days=4` (96h headroom). | **Fixed** |
| **Medium** | `RouteMap.tsx` & `RiskLegend.tsx` | Stretched zoom pill, unpinned mobile map resize height, `1280×800` legend vs. attribution overlap. | Added `items-end`, `ResizeObserver` + `h-[440px] lg:h-auto`, and compact `max-w-[320px]` legend. | **Fixed** |
| **Low** | `frontend/index.html` | Missing favicon caused a `404` console log. | Added inline SVG shield `<link rel="icon">`. | **Fixed** |

---

## 6. Final Verification & Performance Measurements

- **`python backend/manage.py check`:** `System check identified no issues (0 silenced).`
- **`ruff check backend`:** `All checks passed!`
- **`pytest backend -v`:** **`71 passed in 2.27s`** (Django `5.2.20`)
- **`npm --prefix frontend run lint`:** Passed (`0` errors)
- **`npm --prefix frontend run test`:** **`6 passed (6)`** (Vitest + RTL)
- **`npm --prefix frontend run build`:** `tsc -b && vite build` passed:
  - Main bundle: `353.03 kB` (`105.41 kB` gzip)
  - Lazy `RouteMap` chunk: `817.68 kB` (`222.72 kB` gzip; ~98% is `maplibre-gl`)

---

## 7. Recommended Loom Demonstration Trip & Remaining Limitations

- **Recommended Loom Trip:** **Chicago, IL → Minneapolis, MN** (`42,000 lb`, `25-mile` checkpoints) or **Chicago, IL → Detroit, MI** (`42,000 lb`, `25-mile` checkpoints). Both return **3 genuine TomTom truck routes**, exercise `segment_spans` ETAs, and display live Open-Meteo corridor weather variation (`Chicago → Detroit` also exercises the CST → EST timezone transition).
- **Remaining Limitations:** TomTom Freemium quota is 20,000 monthly routing requests; cargo weight models weather wind-load risk rather than legal GVW/bridge permitting; checkpoint & corridor heatmaps use hourly sampled forecasts rather than continuous NWP grids; Render free-tier web services experience cold starts and process-scoped `LocMemCache` resets on restart (mitigated by frontend `route_polylines` fallback).
