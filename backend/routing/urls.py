"""URL routing for RouteShield v1 API."""

from django.urls import path

from routing.views import (
    CorridorWeatherView,
    GeocodeSuggestView,
    HealthCheckView,
    RouteAnalyzeView,
)

urlpatterns = [
    path("health/", HealthCheckView.as_view(), name="health-check"),
    path("geocode/", GeocodeSuggestView.as_view(), name="geocode-suggest"),
    path("routes/analyze/", RouteAnalyzeView.as_view(), name="route-analyze"),
    path("weather/corridor/", CorridorWeatherView.as_view(), name="weather-corridor"),
]
