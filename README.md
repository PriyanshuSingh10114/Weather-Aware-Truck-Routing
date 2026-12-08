<div align="center">

# haulcast

**Weather intelligence for every mile across commercial freight corridors.**

[![Live Frontend](https://img.shields.io/badge/Live_Frontend-Vercel-000000?style=flat&logo=vercel&logoColor=white)](https://weather-aware-truck-routing-fronten-beta.vercel.app/)
[![Live Backend](https://img.shields.io/badge/Live_Backend-Vercel_API-000000?style=flat&logo=vercel&logoColor=white)](https://weather-aware-truck-routing-chi-orcin.vercel.app/api/v1/health/)
[![CI Pipeline](https://github.com/PriyanshuSingh10114/Weather-Aware-Truck-Routing/actions/workflows/ci.yml/badge.svg)](https://github.com/PriyanshuSingh10114/Weather-Aware-Truck-Routing/actions/workflows/ci.yml)
![Python](https://img.shields.io/badge/Python-3.12-3776AB?style=flat&logo=python&logoColor=white)
![Django](https://img.shields.io/badge/Django-5.2_LTS-092E20?style=flat&logo=django&logoColor=white)
![DRF](https://img.shields.io/badge/DRF-3.15-A30000?style=flat)
![React](https://img.shields.io/badge/React-18.3-149ECA?style=flat&logo=react&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-5.6-3178C6?style=flat&logo=typescript&logoColor=white)
![Vite](https://img.shields.io/badge/Vite-5.4-646CFF?style=flat&logo=vite&logoColor=white)
![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-3.4-06B6D4?style=flat&logo=tailwindcss&logoColor=white)
![MapLibre GL](https://img.shields.io/badge/MapLibre_GL-4.7-396CB2?style=flat&logo=maplibre&logoColor=white)
<br />
![TomTom Truck API](https://img.shields.io/badge/Routing-TomTom_Truck_v1-DF1B12?style=flat)
![Open-Meteo](https://img.shields.io/badge/Weather-Open--Meteo_API-F59E0B?style=flat)
![OpenFreeMap](https://img.shields.io/badge/Basemap-OpenFreeMap-0F766E?style=flat)
![Backend Tests](https://img.shields.io/badge/Pytest-72_passed-16A34A?style=flat&logo=pytest&logoColor=white)
![Frontend Tests](https://img.shields.io/badge/Vitest-15_passed-16A34A?style=flat&logo=vitest&logoColor=white)
![Ruff](https://img.shields.io/badge/Lint-Ruff_%26_ESLint-4B32C3?style=flat)

**Live App:** [weather-aware-truck-routing-fronten-beta.vercel.app](https://weather-aware-truck-routing-fronten-beta.vercel.app/) • **API Health:** [weather-aware-truck-routing-chi-orcin.vercel.app/api/v1/health/](https://weather-aware-truck-routing-chi-orcin.vercel.app/api/v1/health/)

[User Guide](#user--dispatch-operations-guide) • [Architecture](#architecture--project-structure) • [Local Setup](#local-development-setup) • [Risk Methodology](#weather-risk--recommendation-methodology) • [Deployment](#production-deployment-vercel--render) • [Author](#author--maintainer)

</div>

---

## Overview

**HaulCast** is a full-stack commercial truck routing and weather intelligence platform built for the Spotter AI Full Stack Developer assessment. It enables freight dispatchers and commercial drivers to evaluate real truck-compatible corridors against **ETA-aligned hourly weather forecasts**, **cargo-weight crosswind escalation**, and an interactive **0–48 hour corridor risk explorer** in both Light and Dark modes.

Rather than relying on destination-only forecasts or synthetic demo routes, HaulCast places spatial checkpoints along genuine truck routes, interpolates exact passage timestamps in UTC, fetches batched hourly meteorological series from Open-Meteo, conservatively isolates unknown coverage gaps, and computes transparent, explainable route recommendations.

---

## Visual Showcase (Light & Dark Modes)

| National Basemap & Trip Planner (Light) | National Basemap & Trip Planner (Dark) |
|---|---|
| ![Light Initial View](docs/screenshots/redesign/light-01-initial-1440x900.png) | ![Dark Initial View](docs/screenshots/redesign/dark-01-initial-1440x900.png) |

| Analyzed Truck Corridors & Heatmap (Light) | Analyzed Truck Corridors & Heatmap (Dark) |
|---|---|
| ![Light Analyzed Corridors](docs/screenshots/redesign/light-03-analyzed-1440x900.png) | ![Dark Analyzed Corridors](docs/screenshots/redesign/dark-03-analyzed-1440x900.png) |

| Checkpoint Weather Popup (Light) | +24h Forecast Timeline & Popup (Dark) |
|---|---|
| ![Light Checkpoint Popup](docs/screenshots/redesign/light-04-popup-1440x900.png) | ![Dark Timeline Popup](docs/screenshots/redesign/dark-04-popup-timeline24h-1440x900.png) |

---

## Key Features

- **Genuine Commercial Truck Routing:** Integrates **TomTom Truck Routing API v1** (`travelMode=truck`, `maxAlternatives=2`, coded guidance spans, plus distinct toll-avoidance and eco fallback passes) with zero synthetic routes, alongside an optional **HERE Routing API v8** adapter (`ROUTING_PROVIDER=here`).
- **Verified Autocomplete & Timezone Sync:** **TomTom Search API v2** (`typeahead=true`, IANA timezone lookup with cached Open-Meteo fallback) ensures origin-local departures work seamlessly even when the dispatcher's browser is in another timezone.
- **ETA-Aligned Weather & Cargo Load Escalation:** Places checkpoints every `10`, `25`, or `50` miles via WGS84 Haversine distance, interpolates exact passage times, and scores wind, rain, snowfall, and cargo weight (`> 30,000 lb` and `> 40,000 lb` escalation tiers).
- **Zero-API-Call 0–48h Forecast Explorer:** Independently fetches a deduplicated corridor grid (`±15 mi`, capped at `150` points) and supports instant `0–48h` scrubbing and `Play / Pause / Reset` playback completely client-side.
- **Map-First Dual-Theme UI:** Custom-enhanced **OpenFreeMap** (`positron` & `dark`) vector styles with nationwide state borders, interstate networks, waterways, city labels from `z3+`, interactive Light/Dark switcher, and single-click Logo home/reset.
- **Resilient & Hardened:** Bounded timeouts/retries, stale-request abort cancellation, CSRF/HSTS/SSL deployment hardening, MapLibre-compatible CSP headers, and comprehensive E2E + unit test coverage ([FUNCTIONAL_QA_REPORT.md](FUNCTIONAL_QA_REPORT.md)).

---

## User & Dispatch Operations Guide

### 1. Planning a Trip & Selecting Locations
1. Enter a city, street address, highway hub, or postal code in **Origin** and **Destination**.
2. Navigate suggestions with **`ArrowDown` / `ArrowUp`**, press **`Enter`** (or click) to select verified coordinates, or press **`Escape`** to close the menu.
   - *Tip:* Editing a selected address invalidates old coordinates so stale locations are never submitted; tabbing away without selecting prompts you inline.
3. Click the circular **Swap (`⇅`)** button beside the inputs to reverse Origin and Destination (including coordinates and timezone metadata).
4. Once an **Origin** is chosen, HaulCast displays the **Origin timezone** banner and automatically updates an unedited schedule to `+1 hour` in that origin's local clock.
5. Need a quick demo? Click **`Load example trip (Chicago → Detroit)`** to populate a validated freight corridor.

### 2. Schedule, Cargo Weight & Checkpoint Spacing
- **Departure Date & Time:** Evaluated in the **Origin timezone** (valid from `-2 hours` past tolerance up to `+144 hours` / 6-day hourly forecast horizon). Destination ETAs automatically render in the **Destination timezone**.
- **Cargo Weight (`lb`):** Must be greater than `0` up to `120,000 lb`. Exceeding `30,000 lb` or `40,000 lb` triggers strict wind-risk escalation (see [Risk Methodology](#weather-risk--recommendation-methodology)).
- **Checkpoint Spacing:** Choose **`10 mi`**, **`25 mi`** *(default)*, or **`50 mi`** intervals along each route.
- Click **`Analyze routes`** (the sidebar displays realistic card skeletons while preserving your trip inputs during evaluation).

### 3. Comparing Corridors & Inspecting Checkpoints
- **Route Cards (`Route A / B / C`):** Shows **Recommended**, **Fastest**, **No Travel**, or **Incomplete Forecast** badges, total duration delta, distance, destination ETA, average risk score, high/severe mileage, forecast coverage `%`, and proportional risk distribution bar.
- **Map Interactions:**
  - Click any route card or clickable floating pill (`Route A ★`, `Route B`, `Route C`) on the map to switch active routes.
  - Toggle **`Weather`** (corridor heatmap) and **`Checkpoints`** (color-coded pins) independently from the top-right toolbar.
  - Use **`+` / `−`** to zoom and **`Fit all routes`** (`⌖`) to re-center all corridors.
  - Click any checkpoint pin on the map—or any row in **`Checkpoint breakdown`** below the map—to open the telemetry popup (wind speed/gusts, rainfall, snowfall, load escalation badge, and plain-English reason).
- **Filtering Checkpoints:** Expand **`Checkpoint breakdown`** to search by `#`, risk tier, or reason, or filter quickly with **`All`**, **`Mod+`**, **`High+`**, **`Load+`**, and **`Unknown`**.

### 4. Using the 0–48h Forecast Explorer & App Controls
- The bottom **Forecast explorer** guides each step before analysis and activates once corridor data loads (`Explore weather conditions over the next 48 hours.`).
- Scrub the slider (`0h`–`48h`), click tick labels (`0h`, `12h`, `24h`, `36h`, `48h`), or press **`Play` / `Pause`** and **`Reset (↺)`**. *Note: Corridor preview timestamps anchor to the latest Open-Meteo hourly forecast release, whereas route card rankings remain pinned to checkpoint departure ETAs.*
- If corridor loading fails independently, your analyzed routes stay intact and a inline **`Retry`** button recovers the grid.
- **Edit Trip / App Reset:** Click **`Edit trip`** to tweak parameters without losing values, or click the **`haulcast`** logo in the navbar at any time to abort pending requests and reset the workspace cleanly (while preserving your Light/Dark mode choice).

---

## Architecture & Project Structure

See [`docs/architecture.md`](docs/architecture.md) and [`docs/api.md`](docs/api.md) for system architecture diagrams, sequence flows, and complete JSON request/response schemas.

```text
Weather-Aware-Truck-Routing/
├── backend/
│   ├── config/                # Django 5.2 settings, URLs, WSGI/ASGI & prod security config
│   ├── routing/
│   │   ├── providers/         # Abstract base + TomTom (default), HERE (optional), Open-Meteo clients
│   │   ├── services/          # Geocoding, routing, checkpoints, weather, corridor grid, orchestrator
│   │   ├── engine/            # Pure deterministic risk matrix, segment aggregation & recommendation
│   │   ├── tests/             # 72 unit & integration tests (pytest + pytest-django)
│   │   ├── serializers.py     # Strict input/timezone/polyline validation
│   │   ├── views.py           # Throttled REST API v1 views
│   │   └── urls.py
│   ├── manage.py
│   ├── pyproject.toml         # Ruff + pytest configuration
│   ├── requirements.txt
│   └── .env.example
├── frontend/
│   ├── src/
│   │   ├── components/        # Layout/TopNav, TripPlanningForm, RouteMap, RouteComparisonList, ForecastTimeline
│   │   ├── hooks/             # TanStack Query hooks (abort & retry) & Light/Dark ThemeProvider
│   │   ├── services/          # Fetch API client with timeout + error envelope normalization
│   │   ├── types/             # TypeScript API contracts
│   │   ├── utils/             # IANA datetime, MapLibre style enhancement, formatters, theme
│   │   ├── constants/         # Risk tokens, example trip, map style URLs
│   │   └── test/              # 15 Vitest + React Testing Library tests
│   ├── index.html             # Pre-render theme boot script & favicon
│   ├── vercel.json            # SPA rewrites + security & MapLibre CSP headers
│   └── .env.example
├── docs/
│   ├── architecture.md
│   ├── api.md
│   ├── loom-script.md
│   └── screenshots/redesign/  # Verified Light & Dark multi-viewport captures
├── .github/workflows/ci.yml   # GitHub Actions CI (Backend Ruff/Django/pytest + Frontend ESLint/Vitest/tsc/build)
├── run.py                     # Unified one-command launcher (Django API + Vite React app)
├── start.ps1                  # Windows PowerShell single-command wrapper
├── start.sh                   # macOS / Linux single-command wrapper
├── FUNCTIONAL_QA_REPORT.md    # Comprehensive functional, E2E, security & performance audit report
├── QA_REPORT.md               # Live API & geospatial math audit report
└── render.yaml                # Render Blueprint deployment spec
```

---

## Local Development Setup

### Prerequisites
- **Python 3.12+**
- **Node.js 22+** and **npm**
- A free developer API key from [developer.tomtom.com](https://developer.tomtom.com/) with **Search API** and **Routing API** enabled *(or optionally a HERE Platform key with `ROUTING_PROVIDER=here`)*. Open-Meteo (`/v1/forecast`) and OpenFreeMap (`tiles.openfreemap.org`) require no API key.

### Option A — Single-Command Startup (Recommended)

Run the entire backend + frontend stack in one command from the repository root:

```powershell
# Windows / macOS / Linux (universal)
python run.py

# Windows PowerShell shortcut
.\start.ps1

# macOS / Linux shortcut
./start.sh
```

`run.py` automatically creates missing `.env` files from `.env.example`, bootstraps `backend/.venv` and `frontend/node_modules` if absent, runs Django migrations, launches Django (`http://127.0.0.1:8000`) and Vite (`http://localhost:5173`) together, and shuts down both cleanly on `Ctrl+C`.

| Flag | Description |
|---|---|
| `--open` | Automatically open `http://localhost:5173` once both services pass health checks |
| `--prod` | Build optimized Vite bundle (`npm run build`) and launch Vite preview + Django |
| `--backend-port <port>` | Override Django port (default `8000`) |
| `--frontend-port <port>` | Override Vite port (default `5173`) |

> Before running live route queries, set `TOMTOM_API_KEY=<your-key>` inside `backend/.env`.

### Option B — Manual Two-Terminal Setup

#### 1. Backend Setup

#### Windows (PowerShell)
```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
Copy-Item .env.example .env
# Edit backend\.env -> set TOMTOM_API_KEY, DJANGO_SECRET_KEY, and DJANGO_DEBUG=True for local dev
python manage.py migrate
python manage.py runserver 8000
```

#### macOS / Linux
```bash
cd backend
python3.12 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env
# Edit backend/.env -> set TOMTOM_API_KEY, DJANGO_SECRET_KEY, and DJANGO_DEBUG=True for local dev
python manage.py migrate
python manage.py runserver 8000
```

### 2. Frontend Setup

```bash
cd frontend
npm install
cp .env.example .env   # Windows PowerShell: Copy-Item .env.example .env
npm run dev
```

Open [`http://localhost:5173`](http://localhost:5173).

---

## Environment Variables

### Backend (`backend/.env.example`)
| Variable | Default | Description |
|---|---|---|
| `DJANGO_SECRET_KEY` | dev fallback | Strong random secret key (`>= 50` chars recommended in production) |
| `DJANGO_DEBUG` | `False` (`True` in `.env.example`) | Set `True` locally; **must** be `False` in production |
| `DJANGO_ALLOWED_HOSTS` | `localhost,127.0.0.1` | Comma-separated hostnames |
| `CORS_ALLOWED_ORIGINS` | `http://localhost:5173,http://127.0.0.1:5173` | Allowed frontend origins |
| `CORS_ALLOWED_ORIGIN_REGEXES` | *(empty)* | Optional regex allowlist (e.g. `https://.*\.vercel\.app`) |
| `CSRF_TRUSTED_ORIGINS` | Derived from `CORS_ALLOWED_ORIGINS` | Trusted HTTPS origins for Django CSRF middleware |
| `ROUTING_PROVIDER` | `auto` (`tomtom` default) | `auto`, `tomtom`, or `here` |
| `TOMTOM_API_KEY` | *(required for TomTom)* | Free-tier TomTom Search & Truck Routing API key |
| `HERE_API_KEY` | *(optional)* | Optional HERE Geocoding & Routing v8 key |
| `WEATHER_API_BASE_URL` | `https://api.open-meteo.com` | Open-Meteo base URL |
| `WEATHER_CACHE_TTL_SECONDS` | `900` | Weather forecast cache TTL (seconds) |
| `GEOCODING_CACHE_TTL_SECONDS` | `3600` | Geocoding autocomplete cache TTL (seconds) |
| `ANALYSIS_CACHE_TTL_SECONDS` | `1800` | Analysis session cache TTL for corridor loading (seconds) |
| `MAX_WEATHER_CONCURRENCY` | `5` | Max concurrent Open-Meteo batch requests |
| `MAX_CORRIDOR_POINTS` | `150` | Max corridor heatmap sample points |

### Frontend (`frontend/.env.example`)
| Variable | Default | Description |
|---|---|---|
| `VITE_API_BASE_URL` | `http://localhost:8000/api/v1` | Backend REST API v1 base URL |
| `VITE_MAP_LIGHT_STYLE_URL` | `https://tiles.openfreemap.org/styles/positron` | MapLibre style URL for Light mode |
| `VITE_MAP_DARK_STYLE_URL` | `https://tiles.openfreemap.org/styles/dark` | MapLibre style URL for Dark mode |

---

## Weather Risk & Recommendation Methodology

### Checkpoint Generation & ETA Reconciliation
- Checkpoints are sampled along each decoded route polyline using WGS84 Haversine distance (`EARTH_RADIUS_METERS = 6,371,008.8`) and spherical interpolation at `10`, `25`, or `50` mi intervals (`METERS_PER_MILE = 1609.344`), normalized proportionally to the routing engine's reported road distance.
- **Primary (`segment_spans`):** Uses section/instruction spans from TomTom guidance or HERE spans to interpolate exact elapsed seconds along polyline edges (`checkpoint_eta = departure_utc + elapsed_seconds`).
- **Fallback (`distance_proportional`):** Interpolates elapsed duration proportionally across section distance when granular spans are unavailable.

### Open-Meteo Matching & Unit Conversions
- Queried in metric (`timezone=UTC`) and converted with exact constants (`KMH_TO_MPH = 0.621371`, `MM_PER_INCH = 25.4`, `CM_PER_INCH = 2.54`).
- `wind_speed_10m` (instantaneous at timestamp `T`) matches to the **nearest hour**.
- `rain` and `snowfall` (accumulation over `(T - 1h, T]`) match to the covering hour bucket (`T` at exact `:00`, otherwise `ceil(ETA)`).
- Missing weather fields stay `None` (`Unknown`) and are **never** coerced to `0.0` or classified as Low risk.

### Risk Thresholds & Cargo Load Escalation

| Tier | Score | Wind Speed (mph) | Rain Rate (in/hr) | Snow Rate (in/hr) |
|---|---:|---|---|---|
| **Low** | `0` | `< 25` | `< 0.10` | `< 0.5` |
| **Moderate** | `1` | `25 to < 35` | `0.10 to < 0.25` | `0.5 to < 1.0` |
| **High** | `2` | `35 to < 45` | `0.25 to < 0.50` | `1.0 to < 2.0` |
| **Severe** | `3` | `45 to < 55` | `0.50 to 1.00` (inclusive) | `2.0 to 3.0` (inclusive) |
| **No Travel** | `4` | `>= 55` | `> 1.00` | `> 3.0` |

**Cargo Weight Wind Escalation (strict greater-than):**
- Wind `>= 55 mph`: **No Travel** for all loads.
- Wind `45 to < 55 mph` **and** `load_weight_lb > 30,000`: escalated to **No Travel**.
- Wind `35 to < 45 mph` **and** `load_weight_lb > 40,000`: escalated to **Severe**.

### Segment Aggregation & Deterministic Recommendation
- Interval risk takes `max(start_risk, end_risk)` (or `Unknown` if either endpoint is missing, unless a known endpoint is already **No Travel**).
- Distance-weighted `average_risk` is computed strictly over known-risk miles while surfacing coverage percentages transparently.
- Viable routes (no `No Travel` exposure and complete essential coverage) are ranked lexicographically by `(severe_miles, high_miles, average_risk, duration_seconds)`.

---

## Testing, Quality & Security Checks

### Backend
```bash
cd backend
ruff check .
python manage.py check
DJANGO_DEBUG=False DJANGO_SECRET_KEY="prod-check-key-placeholder-50-chars-minimum-length" python manage.py check --deploy
pytest -v
```

### Frontend
```bash
cd frontend
npm run lint
npm run test
npm run build
```

See [`FUNCTIONAL_QA_REPORT.md`](FUNCTIONAL_QA_REPORT.md) for the complete 26-assertion live Chrome E2E verification, custom-trip corridor matrix, Playwright responsive measurements (`1440×900`, `1280×760`, `768×1024`, `390×844`), `pip-audit`, and `npm audit` findings.

---

## Production Deployment (Vercel & Render)

HaulCast is deployed live on **Vercel** using two decoupled Vercel projects from this monorepo (and also ships with [`render.yaml`](render.yaml) for optional Render backend hosting):

- **Live Production Frontend:** [`https://weather-aware-truck-routing-fronten-beta.vercel.app/`](https://weather-aware-truck-routing-fronten-beta.vercel.app/) *(Vercel project `weather-aware-truck-routing-frontend-jsgc`, Root Directory: `frontend`)*
- **Live Production Backend:** [`https://weather-aware-truck-routing-chi-orcin.vercel.app`](https://weather-aware-truck-routing-chi-orcin.vercel.app) *(Vercel project `weather-aware-truck-routing`, Root Directory: `backend`, Django WSGI serverless)*
- **Live Health Check:** [`https://weather-aware-truck-routing-chi-orcin.vercel.app/api/v1/health/`](https://weather-aware-truck-routing-chi-orcin.vercel.app/api/v1/health/)

### Option A: Dual-Project Deployment on Vercel (Active Production)

1. **Backend (`weather-aware-truck-routing`, Root Directory `backend`):**
   - Uses [`backend/pyproject.toml`](backend/pyproject.toml) (`[project]` dependencies + `[tool.vercel]` WSGI entrypoint `config.wsgi:application`) and [`backend/config/settings.py`](backend/config/settings.py).
   - Required Vercel environment variables *(configure in Vercel Project Settings — never commit secrets)*:
     - `TOMTOM_API_KEY` *(sensitive)*
     - `DJANGO_SECRET_KEY` *(sensitive, 50+ random characters)*
     - `DJANGO_DEBUG`: `False`
     - `DJANGO_ALLOWED_HOSTS`: `.vercel.app`
     - `CORS_ALLOWED_ORIGINS`: `https://weather-aware-truck-routing-fronten-beta.vercel.app`
     - `CORS_ALLOWED_ORIGIN_REGEXES`: `^https://weather-aware-truck-routing-.*\.vercel\.app$`
     - `CSRF_TRUSTED_ORIGINS`: `https://weather-aware-truck-routing-fronten-beta.vercel.app`
     - `ROUTING_PROVIDER`: `tomtom`
   - Deploy from the repository root via `vercel deploy --prod -p weather-aware-truck-routing` (with [`.vercelignore`](.vercelignore) excluding `.venv`, `node_modules`, and `.env` files).

2. **Frontend (`weather-aware-truck-routing-frontend-jsgc`, Root Directory `frontend`):**
   - Configured via [`frontend/vercel.json`](frontend/vercel.json) with SPA rewrites, security headers, and a Content Security Policy allowing MapLibre (`tiles.openfreemap.org`), Open-Meteo, and the Vercel/Render backend APIs.
   - Required Vercel environment variables (set for both **Production** and **Preview**):
     - `VITE_API_BASE_URL`: `https://weather-aware-truck-routing-chi-orcin.vercel.app/api/v1`
     - *(Optional)* `VITE_MAP_LIGHT_STYLE_URL` & `VITE_MAP_DARK_STYLE_URL`
   - Deploy from the repository root via `vercel deploy --prod -p weather-aware-truck-routing-frontend-jsgc`.

### Option B: Split Hosting on Render + Vercel (`render.yaml`)

1. **Deploy Backend on Render (`render.yaml`):**
   - Create a Blueprint or Web Service from your GitHub repo (`https://dashboard.render.com/blueprint` -> connect `PriyanshuSingh10114/Weather-Aware-Truck-Routing`).
   - Render auto-reads [`render.yaml`](render.yaml) (`rootDir: backend`, `buildCommand`, `startCommand` with Gunicorn/WhiteNoise, `healthCheckPath: /api/v1/health/`).
   - Set `TOMTOM_API_KEY`, `DJANGO_SECRET_KEY`, `DJANGO_ALLOWED_HOSTS`, `CORS_ALLOWED_ORIGINS`, `CSRF_TRUSTED_ORIGINS`, and `DJANGO_DEBUG=False`.
   - With `DJANGO_DEBUG=False`, Django automatically enforces `SECURE_PROXY_SSL_HEADER`, `SECURE_SSL_REDIRECT`, HSTS (`31536000s`), `CSRF_COOKIE_SECURE`, `SESSION_COOKIE_SECURE`, `SECURE_CONTENT_TYPE_NOSNIFF`, and `X_FRAME_OPTIONS=DENY`.

2. **Point Vercel Frontend to Render:**
   - Update `VITE_API_BASE_URL` in Vercel to `https://<your-render-service>.onrender.com/api/v1` and redeploy.

---

## Author & Maintainer

<table>
  <tr>
    <td>
      <strong>Priyanshu Singh</strong><br />
      Full Stack Developer — Spotter AI Assessment Submission<br /><br />
      <a href="https://github.com/PriyanshuSingh10114"><img src="https://img.shields.io/badge/GitHub-@PriyanshuSingh10114-181717?style=flat&logo=github&logoColor=white" alt="GitHub" /></a>
      <a href="mailto:priyanshusingh22340@gmail.com"><img src="https://img.shields.io/badge/Email-priyanshusingh22340%40gmail.com-EA4335?style=flat&logo=gmail&logoColor=white" alt="Email" /></a>
      <a href="https://github.com/PriyanshuSingh10114/Weather-Aware-Truck-Routing"><img src="https://img.shields.io/badge/Repository-Weather--Aware--Truck--Routing-0F766E?style=flat" alt="Repository" /></a>
    </td>
  </tr>
</table>

---

## Provider Attribution & Safety Disclaimer

- Commercial truck routing and geocoding powered by **TomTom** (`https://www.tomtom.com/`), with optional **HERE Technologies** adapter support (`https://developer.here.com/`).
- Hourly weather forecasts provided by **Open-Meteo** (`https://open-meteo.com/`).
- Vector map tiles provided by **OpenFreeMap** & **OpenMapTiles** (`https://openfreemap.org/`), data from **OpenStreetMap** contributors.

> **Disclaimer:** HaulCast recommendations are pre-trip planning aids derived from hourly numerical weather forecasts. Drivers and dispatchers remain responsible for verifying official DOT road closures, active National Weather Service alerts, bridge/weight permits, and live road conditions.
