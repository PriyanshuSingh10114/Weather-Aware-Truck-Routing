# RouteShield Architecture

## 1. System Overview

RouteShield is a monorepo composed of a stateless **Django REST Framework** backend (`backend/`) and a **React + TypeScript + MapLibre GL JS** single-page application (`frontend/`). All risk classification, unit normalization, ETA interpolation, and route recommendation rules live authoritatively on the backend.

```mermaid
flowchart LR
    UI["React + Vite Frontend<br/>(MapLibre GL, TanStack Query, Zod)"]
    API["Django REST API (/api/v1/)"]
    GeoSvc["GeocodingService"]
    RouteSvc["RouteService + CheckpointService"]
    WeatherSvc["WeatherService + CorridorService"]
    RiskEngine["Pure Risk Engine + Aggregation + Recommendation"]
    HERE["HERE Geocoding & Routing v8"]
    OpenMeteo["Open-Meteo Forecast API"]
    Cache["Django Cache (LocMem / TTL)"]

    UI -->|GET /geocode| API
    UI -->|POST /routes/analyze| API
    UI -->|POST /weather/corridor| API
    API --> GeoSvc --> Cache
    GeoSvc --> HERE
    API --> RouteSvc --> HERE
    API --> WeatherSvc --> Cache
    WeatherSvc --> OpenMeteo
    RouteSvc --> RiskEngine
    WeatherSvc --> RiskEngine
```

## 2. Backend Layering (`backend/routing/`)

1. **Providers (`providers/`)**:
   - `base.py`: Abstract `GeocodingProvider`, `RoutingProvider`, `WeatherProvider` interfaces plus immutable normalized dataclasses (`NormalizedRoute`, `RouteSection`, `RouteSpan`, `CoordinateForecast`, `HourlyWeatherPoint`).
   - `tomtom.py`: `TomTomGeocodingProvider` (Search API v2 with `timeZone=iana` and cached Open-Meteo `timezone=auto` enrichment) and `TomTomRoutingProvider` (`travelMode=truck`, `maxAlternatives=2`, `instructionsType=coded` mapped to `RouteSpan`s, and bounded `avoid=tollRoads` fallback).
   - `here.py`: `HereGeocodingProvider` (`autosuggest` with `show=tz` + `geocode` fallback) and `HereRoutingProvider` (`transportMode=truck`, `alternatives=2`, `flexpolyline` decoding, span extraction, and one bounded toll-avoidance fallback).
   - `factory.py`: Selects TomTom or HERE dynamically based on `ROUTING_PROVIDER` (`auto` prefers `TOMTOM_API_KEY`, falling back to `HERE_API_KEY`).
   - `open_meteo.py`: `OpenMeteoWeatherProvider` with coordinate deduplication (`0.001°` grid), batch requests of up to 50 coordinates, bounded `ThreadPoolExecutor` concurrency (`MAX_WEATHER_CONCURRENCY`), retry/backoff on transient `429`/`5xx`/timeouts, dynamic unit verification, and TTL caching.

2. **Services (`services/`)**:
   - `geo_utils.py`: WGS84 Haversine distance (`EARTH_RADIUS_METERS = 6,371,008.8`), great-circle interpolation, consecutive duplicate vertex pruning, and equidistant polyline comparison.
   - `route_service.py`: Deduplicates equivalent corridors and assigns stable route IDs (`route-a`, `route-b`, `route-c`) and colors.
   - `checkpoint_service.py`: Places checkpoints at `10`, `25`, or `50`-mile intervals along actual route polylines, reconciles geometry distance against provider length, prevents duplicate destination checkpoints, and computes checkpoint ETAs from provider `spans` (`segment_spans`) with `distance_proportional` fallback.
   - `weather_service.py`: Aligns checkpoint ETAs to Open-Meteo hourly timestamps:
     - Instantaneous `wind_speed_10m`: nearest hourly timestamp (`round_nearest_hour`).
     - Preceding-hour accumulations `rain` and `snowfall`: covering `(T-1h, T]` slot (`ceil` hour for sub-hour ETAs; exact hour on `:00`).
   - `corridor_service.py`: Samples a lateral + longitudinal grid (`±15 mi` default corridor half-width, adaptive step, capped at `MAX_CORRIDOR_POINTS=150`) and produces a compact `49 × N` risk matrix covering hours `0–48`.
   - `analysis_service.py`: Orchestrates end-to-end route analysis, slices GeoJSON `[lng, lat]` risk segments, runs aggregation + recommendation, and caches lightweight corridor geometry by `analysis_id`.

3. **Pure Engine (`engine/`)**:
   - `risk_engine.py`: Pure, stateless boundary classification (`RiskLevel` `IntEnum`), strict greater-than cargo weight wind escalation (`> 30,000 lb` and `> 40,000 lb`), and unknown-weather handling.
   - `aggregation.py`: Conservative interval classification (`max` of bounding checkpoints; unknown unless either endpoint establishes `NO_TRAVEL`) and distance-weighted average risk over known segments.
   - `recommendation.py`: Exact lexicographical ranking `(severe_miles, high_miles, average_risk, duration_seconds, id)` excluding `NO_TRAVEL` and incomplete-coverage routes.

## 3. Frontend Architecture (`frontend/src/`)

- **Map Lifecycle**: `RouteMap` initializes MapLibre GL JS once on mount, caches layers/sources, and updates `corridor-heatmap` / `corridor-unknown` GeoJSON sources directly when scrubbing the 0–48h slider—preserving viewport center/zoom with zero map recreation.
- **Independent Corridor Loading**: Core route recommendations render immediately from `POST /api/v1/routes/analyze/` while `useCorridorForecastQuery` asynchronously fetches `POST /api/v1/weather/corridor/`.
- **Authoritative Risk Logic**: Frontend components never compute or override weather risk tiers or route recommendations; all badges, scores, and explanations come directly from the backend payload.
