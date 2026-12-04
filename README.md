# HaulCast — Weather-Aware Commercial Truck Routing Platform

HaulCast ("Weather intelligence for every mile") is a full-stack geospatial operations dashboard that helps truck drivers and dispatchers evaluate commercial truck routes against **ETA-aligned hourly weather forecasts** and **cargo-weight wind escalation rules**, complete with an interactive **0–48 hour weather corridor heatmap**.

Built for the Spotter AI Full Stack Developer coding assessment.

---

## Live Deployment, Walkthrough & Screenshots

- **Live Application URL:** *Pending deployment authorization (Render + Vercel configurations included).*
- **Loom Walkthrough Script:** [`docs/loom-script.md`](docs/loom-script.md) *(recorded URL pending deployment).*
- **QA Verification Report:** [`QA_REPORT.md`](QA_REPORT.md)

### Verified Unmocked Dashboard Screenshots (TomTom + Open-Meteo)
- Desktop (`1440×900`): [`docs/screenshots/desktop-1440x900.png`](docs/screenshots/desktop-1440x900.png)
- Checkpoint Popup & Details (`1440×900`): [`docs/screenshots/checkpoint-popup-1440x900.png`](docs/screenshots/checkpoint-popup-1440x900.png)
- Desktop (`1280×800`): [`docs/screenshots/desktop-1280x800.png`](docs/screenshots/desktop-1280x800.png)
- Mobile (`390×844`): [`docs/screenshots/mobile-390x844.png`](docs/screenshots/mobile-390x844.png)

---

## Technology Stack

### Frontend (`frontend/`)
- **React 18** + **Vite** + **TypeScript** (`strict: true`)
- **Tailwind CSS** + **Lucide React**
- **MapLibre GL JS** (WebGL risk-colored polylines, checkpoint layer, corridor heatmap) + **OpenFreeMap Positron** vector tiles
- **Turf.js** (`@turf/turf`) for route bounding-box fitting
- **TanStack Query** for API caching & request cancellation
- **React Hook Form + Zod** for strict client-side validation
- **date-fns** + `Intl.DateTimeFormat` for IANA timezone conversion
- **Vitest + React Testing Library**

### Backend (`backend/`)
- **Python 3.12** + **Django 5.2 LTS** + **Django REST Framework**
- **HTTPX** (connection pooling, timeouts, bounded retries)
- **flexpolyline** for HERE Flexible Polyline decoding
- **Django LocMemCache** with configurable TTLs
- **Gunicorn** + **WhiteNoise** + **django-cors-headers**
- **pytest + pytest-django + Ruff**

### External Providers
- **Routing (Dual-Provider Abstraction):**
  - **TomTom Truck Routing v1** (`travelMode=truck`, `maxAlternatives=2`, `instructionsType=coded`, `avoid=tollRoads` fallback) — **free-tier friendly default**
  - **HERE Routing API v8** (`transportMode=truck`, `alternatives=2`, `spans=duration,length,truckAttributes`) — optional alternative via `ROUTING_PROVIDER=here`
- **Geocoding:** **TomTom Search API v2** (`timeZone=iana` + cached Open-Meteo `timezone=auto` fallback) or **HERE Geocoding & Search API v1**
- **Weather:** **Open-Meteo Forecast API** (`/v1/forecast`)

---

## Architecture

See [`docs/architecture.md`](docs/architecture.md) and [`docs/api.md`](docs/api.md) for full system diagrams and API schemas.

```text
routeshield/
├── backend/
│   ├── config/                # Django settings, URLs, WSGI/ASGI
│   ├── routing/
│   │   ├── providers/         # Abstract base + HERE & Open-Meteo clients
│   │   ├── services/          # Geocoding, routing, checkpoints, weather, corridor, analysis
│   │   ├── engine/            # Pure risk engine, aggregation, lexicographical recommendation
│   │   ├── tests/             # 67 unit & integration tests
│   │   ├── serializers.py
│   │   ├── views.py
│   │   └── urls.py
│   ├── manage.py
│   ├── pyproject.toml
│   ├── requirements.txt
│   └── .env.example
├── frontend/
│   ├── src/
│   │   ├── components/        # Layout, trip form, MapLibre map, route cards, timeline
│   │   ├── hooks/
│   │   ├── services/
│   │   ├── types/
│   │   ├── utils/
│   │   ├── constants/
│   │   └── test/
│   ├── vercel.json
│   └── .env.example
├── docs/
│   ├── architecture.md
│   ├── api.md
│   └── loom-script.md
├── .github/workflows/ci.yml
├── render.yaml
└── IMPLEMENTATION_PLAN.md
```

---

## Local Setup

### 1. Obtain External API Credentials
1. Create a free developer account at [developer.tomtom.com](https://developer.tomtom.com/) and copy your API Key with **Search API** and **Routing API** enabled (or optionally use a HERE Platform API key with `ROUTING_PROVIDER=here`).
2. Open-Meteo (`/v1/forecast`) and OpenFreeMap Positron (`https://tiles.openfreemap.org/styles/positron`) require no API keys for evaluation.

### 2. Backend Setup

#### Windows (PowerShell)
```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
Copy-Item .env.example .env
# Edit backend\.env and set TOMTOM_API_KEY (or HERE_API_KEY) and DJANGO_SECRET_KEY
python manage.py migrate
python manage.py runserver 8000
```

#### Linux / macOS
```bash
cd backend
python3.12 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env
# Edit backend/.env and set TOMTOM_API_KEY (or HERE_API_KEY) and DJANGO_SECRET_KEY
python manage.py migrate
python manage.py runserver 8000
```

### 3. Frontend Setup

#### Windows & Linux/macOS
```bash
cd frontend
npm install
cp .env.example .env   # PowerShell: Copy-Item .env.example .env
npm run dev
```

Open `http://localhost:5173`.

---

## Environment Variables

### Backend (`backend/.env.example`)
| Variable | Default | Description |
|---|---|---|
| `DJANGO_SECRET_KEY` | dev fallback | Strong random key required in production |
| `DJANGO_DEBUG` | `False` (`True` in `.env.example`) | Must be `False` in production |
| `DJANGO_ALLOWED_HOSTS` | `localhost,127.0.0.1` | Comma-separated hostnames |
| `CORS_ALLOWED_ORIGINS` | `http://localhost:5173,...` | Allowed frontend origins |
| `ROUTING_PROVIDER` | `auto` | `auto`, `tomtom`, or `here` |
| `TOMTOM_API_KEY` | *(recommended)* | Free-tier TomTom Search & Truck Routing API key |
| `HERE_API_KEY` | *(optional)* | Optional HERE Geocoding & Routing v8 API key |
| `WEATHER_API_BASE_URL` | `https://api.open-meteo.com` | Open-Meteo base URL |
| `WEATHER_CACHE_TTL_SECONDS` | `900` | Weather forecast cache TTL |
| `GEOCODING_CACHE_TTL_SECONDS` | `3600` | Geocoding suggestion cache TTL |
| `MAX_WEATHER_CONCURRENCY` | `5` | Max concurrent Open-Meteo batch requests |
| `MAX_CORRIDOR_POINTS` | `150` | Maximum corridor heatmap sample points |

### Frontend (`frontend/.env.example`)
| Variable | Default | Description |
|---|---|---|
| `VITE_API_BASE_URL` | `http://localhost:8000/api/v1` | Backend API base URL |
| `VITE_MAP_LIGHT_STYLE_URL` | `https://tiles.openfreemap.org/styles/positron` | MapLibre basemap style URL for Light mode |
| `VITE_MAP_DARK_STYLE_URL` | `https://tiles.openfreemap.org/styles/dark` | MapLibre basemap style URL for Dark mode |

---

## Methodology & Calculations

### Checkpoint Generation
- Checkpoints are generated along the decoded route polyline using WGS84 Haversine distance (`EARTH_RADIUS_METERS = 6,371,008.8`) and spherical great-circle interpolation at **10, 25 (default), or 50-mile** intervals (`METERS_PER_MILE = 1609.344`).
- Geometry length is reconciled proportionally to the routing provider's reported road distance so intermediate and final distances match exactly without duplicate destination checkpoints.

### ETA Calculation
- **Primary (`segment_spans`):** Uses HERE section `spans` (`duration`, `length`, `offset`) to compute cumulative travel duration along polyline edges and linearly interpolates elapsed seconds at each checkpoint.
- **Fallback (`distance_proportional`):** When granular spans are absent, interpolates elapsed duration proportionally by section distance.
- All internal ETAs are normalized to UTC (`checkpoint_eta = departure_utc + elapsed_seconds`), ensuring destination ETA matches total route duration.

### Weather Temporal Matching & Unit Conversions
- Open-Meteo is queried in metric with `timezone=UTC` and converted using exact constants:
  - `KMH_TO_MPH = 0.621371`
  - `MM_PER_INCH = 25.4`
  - `CM_PER_INCH = 2.54`
- `wind_speed_10m` is instantaneous at timestamp `T` → matched to the **nearest hour**.
- `rain` and `snowfall` represent accumulation over `(T - 1h, T]` → matched to the covering hour bucket (`T` on exact `:00`, otherwise `ceil(ETA)`).
- Missing values remain `None` (`Unknown`) and are **never** converted to `0.0` or classified as Low risk.

### Risk Thresholds & Load Escalation

| Tier | Score | Wind (mph) | Rain (in/hr) | Snow (in/hr) |
|---|---:|---|---|---|
| **Low** | `0` | `< 25` | `< 0.10` | `< 0.5` |
| **Moderate** | `1` | `25 to < 35` | `0.10 to < 0.25` | `0.5 to < 1.0` |
| **High** | `2` | `35 to < 45` | `0.25 to < 0.50` | `1.0 to < 2.0` |
| **Severe** | `3` | `45 to < 55` | `0.50 to 1.00` (inclusive) | `2.0 to 3.0` (inclusive) |
| **No Travel** | `4` | `>= 55` | `> 1.00` | `> 3.0` |

Shared rain/snow boundaries resolve conservatively to the higher tier while preserving strict `> 1.00` and `> 3.0` No Travel thresholds.

**Cargo Load Escalation (strict greater-than):**
- Wind `>= 55 mph`: **No Travel** for any load.
- Wind `45 to < 55 mph` AND `load_weight_lb > 30,000`: **No Travel**.
- Wind `35 to < 45 mph` AND `load_weight_lb > 40,000`: **Severe**.

### Route Risk Aggregation & Recommendation
- Each interval between adjacent checkpoints takes `max(start_risk, end_risk)` (or `Unknown` if either endpoint is unknown, unless the known endpoint already requires `No Travel`).
- Distance-weighted `average_risk` is computed strictly over known-risk segments, with forecast coverage exposed separately.
- **Recommendation Priority:**
  1. Exclude routes with `No Travel` exposure or incomplete essential forecast coverage.
  2. Rank remaining routes lexicographically by `(severe_miles, high_miles, average_risk, duration_seconds)`.

### Corridor Heatmap (0–48h)
- `POST /api/v1/weather/corridor/` samples a lateral + longitudinal grid (`±15 mi` default corridor half-width, adaptive longitudinal spacing, deduplicated and capped at `150` points) and scores all `49` hourly slots (`0–48h`) using the same backend risk engine and current cargo weight.

---

## Testing & Quality Checks

### Backend
```bash
cd backend
ruff check .
python manage.py check
pytest -v
```

### Frontend
```bash
cd frontend
npm run lint
npm run test
npm run build
```

---

## Deployment (Render + Vercel)

1. **Backend on Render:**
   - Connect the repository using [`render.yaml`](render.yaml) (`rootDir: backend`).
   - Set environment variables: `HERE_API_KEY`, `DJANGO_ALLOWED_HOSTS` (your Render domain), `CORS_ALLOWED_ORIGINS` (your Vercel URL), `DJANGO_DEBUG=False`.
   - Health check path: `/api/v1/health/`.
2. **Frontend on Vercel:**
   - Import the repository with **Root Directory** set to `frontend`.
   - Set `VITE_API_BASE_URL=https://<your-render-service>.onrender.com/api/v1`, `VITE_MAP_LIGHT_STYLE_URL=https://tiles.openfreemap.org/styles/positron`, and `VITE_MAP_DARK_STYLE_URL=https://tiles.openfreemap.org/styles/dark`.
   - [`frontend/vercel.json`](frontend/vercel.json) provides SPA routing rewrites.
3. **Free-tier Considerations:** Render free web services experience cold starts (~30–50s after inactivity) and restart-scoped `LocMemCache`.

---

## Known Limitations & Design Assumptions

- **Alternative Routes:** Routing providers do not guarantee 3 distinct corridors for every origin/destination pair. HaulCast attempts `alternatives=2` plus one toll-avoidance fallback and transparently reports the exact number of unique routes returned.
- **Cargo Weight vs. Gross Vehicle Weight:** The entered `load_weight_lb` represents cargo weight used for wind-load risk escalation; it does not represent gross vehicle weight (tractor + trailer + cargo) or certify legal bridge/permit compliance.
- **Sampled Checkpoints & Conservative Intervals:** Weather risk is evaluated at sampled checkpoints (`10/25/50` mi) using hourly forecasts, and intervals inherit the higher endpoint risk; localized microclimate hazards between checkpoints or sub-hour squalls may not be captured.
- **Corridor Heatmap Resolution:** Heatmap points represent a sampled grid bounded to 150 points for API quota safety, not a high-resolution NWP grid.
- **Provider Availability:** Forecast coverage and API throughput depend on HERE Technologies and Open-Meteo availability.

---

## Provider Attribution & Safety Disclaimer

- Commercial truck routing and geocoding powered by **TomTom** (`https://www.tomtom.com/`), with optional **HERE Technologies** adapter support.
- Hourly weather forecasts provided by **Open-Meteo** (`https://open-meteo.com/`).
- Vector map tiles provided by **OpenFreeMap** & **OpenMapTiles** (`https://openfreemap.org/`), data from **OpenStreetMap** contributors.

> **Disclaimer:** HaulCast recommendations are advisory planning aids based on hourly weather forecasts. Drivers and dispatchers remain responsible for verifying official DOT road closures, active National Weather Service warnings, vehicle weight/height restrictions, and real-time road conditions.
