"""Domain constants, unit conversions, and configuration defaults for RouteShield."""

from __future__ import annotations

# Distance & unit conversions (exact assessment specifications)
METERS_PER_MILE = 1609.344
MM_PER_INCH = 25.4
CM_PER_INCH = 2.54
KMH_TO_MPH = 0.621371
EARTH_RADIUS_METERS = 6371008.8

# Supported checkpoint intervals (miles)
SUPPORTED_CHECKPOINT_INTERVALS_MILES = (10, 25, 50)
DEFAULT_CHECKPOINT_INTERVAL_MILES = 25

# Route presentation metadata
MAX_ALTERNATIVE_ROUTES = 3
ROUTE_COLORS = (
    "#2563EB",  # Route A — Cobalt Blue
    "#0D9488",  # Route B — Deep Teal
    "#7C3AED",  # Route C — Indigo Violet
)
ROUTE_LABELS = ("Route A", "Route B", "Route C")

# Risk display colors and labels (consistent across API and frontend)
RISK_LABELS = {
    0: "Low",
    1: "Moderate",
    2: "High",
    3: "Severe",
    4: "No Travel",
}

RISK_SLUGS = {
    0: "low",
    1: "moderate",
    2: "high",
    3: "severe",
    4: "no_travel",
}

RISK_COLORS = {
    "low": "#16A34A",
    "moderate": "#D97706",
    "high": "#EA580C",
    "severe": "#DC2626",
    "no_travel": "#7F1D1D",
    "unknown": "#64748B",
}

# Forecast window & corridor sampling defaults
FORECAST_HORIZON_HOURS = 48
DEFAULT_CORRIDOR_HALF_WIDTH_MILES = 15.0
OPEN_METEO_BATCH_SIZE = 50

# Truck configuration assumption for documentation / routing
ASSUMED_TRACTOR_TRAILER_TARE_LB = 35000
MAX_LOAD_WEIGHT_LB = 120000

SAFETY_DISCLAIMER = (
    "RouteShield weather-risk ratings and route recommendations are advisory only "
    "and are derived from sampled hourly forecast data. They do not replace "
    "official road closures, DOT restrictions, bridge/weight permits, weather "
    "warnings, or professional driver judgment."
)
