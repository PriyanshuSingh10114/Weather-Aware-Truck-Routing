# RouteShield API v1 Reference

Base URL: `/api/v1`

All coordinates in GeoJSON geometries and corridor point lists use **`[longitude, latitude]`** order.

---

## 1. Health Check

`GET /api/v1/health/`

Returns service readiness and provider configuration flags without exposing credentials.

```json
{
  "status": "ok",
  "service": "routeshield-backend",
  "version": "1.0.0",
  "providers": {
    "active_provider": "tomtom",
    "routing_provider": "TomTom Truck Routing v1",
    "geocoding_provider": "TomTom Search v2",
    "routing_configured": true,
    "weather_provider": "Open-Meteo Forecast API",
    "weather_base_url": "https://api.open-meteo.com"
  },
  "timestamp_utc": "2026-12-05T08:00:00+00:00"
}
```

---

## 2. Geocoding Autocomplete

`GET /api/v1/geocode/?q=Chicago&limit=6`

- `q`: Required string (`2–200` characters).
- `limit`: Optional integer (`1–10`, default `6`).

```json
{
  "query": "Chicago",
  "results": [
    {
      "id": "tt:chicago-il",
      "label": "Chicago, IL, USA",
      "latitude": 41.883229,
      "longitude": -87.632398,
      "timezone": "America/Chicago",
      "utc_offset": "-06:00",
      "country_code": "USA",
      "state_code": "IL",
      "city": "Chicago"
    }
  ],
  "attribution": "TomTom Search v2"
}
```

---

## 3. Analyze Truck Routes

`POST /api/v1/routes/analyze/`

### Request Body

```json
{
  "origin": {
    "label": "Chicago, IL",
    "latitude": 41.8781,
    "longitude": -87.6298,
    "timezone": "America/Chicago"
  },
  "destination": {
    "label": "Detroit, MI",
    "latitude": 42.3314,
    "longitude": -83.0458,
    "timezone": "America/Detroit"
  },
  "departure_at": "2026-12-05T08:00:00-06:00",
  "load_weight_lb": 42000,
  "checkpoint_interval_miles": 25
}
```

Validation rules:
- Origin and destination must be at least 100 meters apart.
- `departure_at` must include a UTC offset (`Z` or `±HH:MM`) within `[-2h, +144h]` of current time.
- `load_weight_lb` must be finite in `(0, 120000]`.
- `checkpoint_interval_miles` must be `10`, `25`, or `50`.

### Response Body (`200 OK`)

Includes `analysis_id`, normalized timestamps, `routes[]` (with GeoJSON `LineString` geometry, `risk_segments[]`, `checkpoints[]`, `summary`), `recommendation` (`status`: `"recommended" | "all_unsafe" | "insufficient_forecast" | "no_routes"`), `forecast_coverage`, `warnings[]`, `forecast_reference_time_utc`, `data_freshness`, `attribution`, and `disclaimer`.

---

## 4. Corridor Weather Heatmap (0–48h)

`POST /api/v1/weather/corridor/`

Accepts either `{"analysis_id": "<uuid>", "load_weight_lb": 42000}` or explicit `{"route_polylines": [[[lng, lat], ...]], "load_weight_lb": 42000}`.

### Response Body (`200 OK`)

```json
{
  "analysis_id": "2c8d...",
  "horizon_hours": 48,
  "forecast_reference_time_utc": "2026-12-05T12:00:00+00:00",
  "timestamps_utc": ["2026-12-05T12:00:00+00:00", "..."],
  "points": [[-87.6298, 41.8781], "..."],
  "hourly_risks": [[0, 1, 0], "..."],
  "coverage": {
    "corridor_half_width_miles": 15.0,
    "along_step_miles": 24.5,
    "point_count": 72,
    "max_budget": 150,
    "available_points": 72,
    "coverage_percent": 100.0
  },
  "load_weight_lb": 42000.0,
  "attribution": "Open-Meteo Forecast API",
  "disclaimer": "..."
}
```

Values in `hourly_risks` correspond to `0=Low`, `1=Moderate`, `2=High`, `3=Severe`, `4=No Travel`, and `-1=Unknown`.

---

## 5. Error Envelope

All `4xx` / `5xx` errors return:

```json
{
  "error": {
    "code": "WEATHER_PROVIDER_UNAVAILABLE",
    "message": "Weather forecasts are temporarily unavailable.",
    "retryable": true
  }
}
```

Standard error codes:
- `VALIDATION_ERROR` (`400`)
- `INVALID_REQUEST` (`400`)
- `NO_GEOCODING_RESULTS` (`404`)
- `ANALYSIS_NOT_FOUND` (`404`)
- `NO_ROUTES_FOUND` (`422`)
- `ROUTE_DISTANCE_EXCEEDED` (`422`)
- `RATE_LIMITED` (`429`)
- `PROVIDER_RATE_LIMITED` (`429`)
- `PROVIDER_AUTH_FAILED` (`502`)
- `ROUTING_PROVIDER_UNAVAILABLE` (`502`)
- `WEATHER_PROVIDER_UNAVAILABLE` (`502`)
- `PROVIDER_NOT_CONFIGURED` (`503`)
- `PROVIDER_TIMEOUT` (`504`)
