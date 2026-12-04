# HaulCast — Loom Walkthrough Script (7–9 Minutes)

> **Preparation Note:** Verify `TOMTOM_API_KEY` is configured in `backend/.env` (`ROUTING_PROVIDER=tomtom`) and run a real trip analysis prior to recording. Recommended demonstration trip: **Chicago, IL → Minneapolis, MN** (`42,000 lb`, `25-mile` checkpoints), which returns 3 distinct TomTom truck routes and live Open-Meteo corridor weather variation. If live weather along the demonstration corridor is mild, demonstrate load-based escalation (`> 30,000 lb` and `> 40,000 lb`) and all-routes-unsafe behavior using the automated pytest suite (`backend/routing/tests/test_risk_engine.py` and `test_recommendation.py`) rather than modifying production forecasts.

---

### 0:00–0:45 — Problem Statement & Application Overview
- Introduce **HaulCast** (*Weather intelligence for every mile*), a weather-aware commercial truck routing platform built with Django 5.2 LTS + DRF, React + TypeScript, MapLibre GL JS, TomTom Truck Routing v1 / Search v2, and Open-Meteo.
- Explain why commercial trucks cannot simply pick the fastest route: high winds interact nonlinearly with cargo load weight, and weather evolves *along* the trip as the truck reaches each mile marker hours after departure.
- Show the operations dashboard opening directly into the map-first workspace.

### 0:45–2:00 — Trip Planning & Multi-Route Truck Generation
- Demonstrate debounced TomTom geocoding autocomplete (`Chicago, IL` → `Minneapolis, MN` or click **Load Example Trip** for Chicago → Detroit).
- Point out the inferred origin departure timezone (`America/Chicago`), positive finite cargo weight validation (`42,000 lb`), and `10 / 25 / 50`-mile checkpoint interval selector.
- Click **Analyze Routes** and show 3 genuine TomTom commercial truck routes returned (noting transparently if a corridor yields fewer than 3 unique alternatives).

### 2:00–3:30 — Route Comparison, Checkpoint Weather & ETA Calculations
- Show the route comparison cards: total distance, duration, delta vs. fastest, destination ETA, forecast coverage %, and proportional horizontal risk distribution bar.
- Expand the **Checkpoint Weather Breakdown** drawer and click a checkpoint on the route or table to open the MapLibre popup.
- Explain how checkpoint ETAs are interpolated from TomTom `guidance.instructions` spans (`segment_spans`, with `distance_proportional` fallback) and matched cleanly to Open-Meteo hourly timestamps: instantaneous `wind_speed_10m` vs. preceding-hour accumulations for `rain` and `snowfall`.

### 3:30–4:30 — Load-Based Risk Escalation
- Explain the exact thresholds and strict greater-than cargo escalation rules:
  - `35–<45 mph` + `> 40,000 lb` escalates High → **Severe**.
  - `45–<55 mph` + `> 30,000 lb` escalates Severe → **No Travel**.
  - `>= 55 mph` is **No Travel** regardless of load.
- If live weather is mild, run `pytest backend/routing/tests/test_risk_engine.py -v` in terminal to show exact boundary tests (`30,000` vs `30,001` lb and `40,000` vs `40,001` lb).

### 4:30–5:30 — Deterministic Route Recommendation Logic
- Explain why HaulCast uses a deterministic lexicographical tuple rather than arbitrary weighted heuristics:
  1. Exclude any route with `No Travel` exposure or incomplete essential forecast coverage.
  2. Rank remaining routes by `(severe_miles, high_miles, average_risk, duration_seconds)`.
- Highlight the deterministic explanation banner and how **All Routes Unsafe** suppresses recommendations with a prominent No Travel warning.

### 5:30–6:30 — Interactive Corridor Heatmap & 0–48h Forecast Slider
- Point out that corridor weather loads asynchronously via `POST /api/v1/weather/corridor/` so route comparisons never block.
- Scrub the **0–48h Forecast Timeline** and press **Play**:
  - Highlight smooth WebGL MapLibre heatmap updates across both sides of the corridor (`±15 mi`), preserved map viewport/zoom, and visually distinct unknown-coverage markers.
  - Emphasize that the explorer slider never mutates departure-ETA route recommendations.

### 6:30–7:30 — Backend Architecture & Performance Optimization
- Briefly walk through `backend/routing/` separation: `providers/` (`base.py`, `factory.py`, `tomtom.py`, `here.py`, `open_meteo.py`), `services/` (`checkpoint_service.py`, `weather_service.py`, `corridor_service.py`), and pure `engine/` (`risk_engine.py`, `aggregation.py`, `recommendation.py`).
- Mention coordinate rounding deduplication, Open-Meteo 50-coordinate batching, bounded concurrency (`MAX_WEATHER_CONCURRENCY`), and TTL caching.

### 7:30–8:30 — Testing, Error Handling & Documented Limitations
- Run backend (`pytest`, `ruff check`) and frontend (`npm run lint`, `npm run test`, `npm run build`) checks.
- Summarize transparent limitations: cargo weight vs. gross vehicle weight, hourly forecast granularity, sampled checkpoint intervals, conservative endpoint interval classification, and advisory-only scope.

### 8:30–9:00 — Conclusion
- Recap readiness for deployment on Vercel + Render and thank the reviewer.
