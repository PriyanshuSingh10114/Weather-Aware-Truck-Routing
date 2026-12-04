"""Abstract provider contracts and normalized data structures for routing, geocoding, and weather."""

from __future__ import annotations

from abc import ABC, abstractmethod
from dataclasses import dataclass, field
from datetime import datetime


@dataclass(frozen=True, slots=True)
class GeocodingCandidate:
    """Normalized geocoding/autocomplete suggestion."""

    id: str
    label: str
    latitude: float
    longitude: float
    timezone: str | None = None
    utc_offset: str | None = None
    country_code: str | None = None
    state_code: str | None = None
    city: str | None = None


@dataclass(frozen=True, slots=True)
class RouteSpan:
    """Provider-reported span covering a contiguous slice of decoded polyline vertices."""

    offset: int
    length_meters: float
    duration_seconds: float
    truck_attributes: tuple[str, ...] = ()


@dataclass(frozen=True, slots=True)
class RouteSection:
    """Normalized route section containing decoded coordinates and optional duration spans."""

    index: int
    coordinates: tuple[tuple[float, float], ...]  # (latitude, longitude) in route order
    length_meters: float
    duration_seconds: float
    spans: tuple[RouteSpan, ...] = ()
    notices: tuple[str, ...] = ()


@dataclass(frozen=True, slots=True)
class NormalizedRoute:
    """Provider-agnostic truck route representation."""

    provider_route_id: str
    strategy: str
    sections: tuple[RouteSection, ...]
    total_length_meters: float
    total_duration_seconds: float
    notices: tuple[str, ...] = ()


@dataclass(frozen=True, slots=True)
class HourlyWeatherPoint:
    """Single hourly forecast observation normalized to US customary units."""

    timestamp_utc: datetime
    wind_speed_mph: float | None
    rain_in_per_hr: float | None
    snow_in_per_hr: float | None
    wind_gust_mph: float | None = None
    temperature_f: float | None = None
    weather_code: int | None = None


@dataclass(frozen=True, slots=True)
class CoordinateForecast:
    """Complete hourly forecast series for one coordinate."""

    latitude: float
    longitude: float
    reference_time_utc: datetime
    hourly: tuple[HourlyWeatherPoint, ...] = field(default_factory=tuple)
    available: bool = True


class GeocodingProvider(ABC):
    """Interface for forward geocoding and address autocomplete."""

    provider_name: str

    @abstractmethod
    def suggest(self, query: str, *, limit: int = 6) -> list[GeocodingCandidate]:
        """Return matching address/city candidates with coordinates and optional timezone."""


class RoutingProvider(ABC):
    """Interface for commercial truck routing providers."""

    provider_name: str

    @abstractmethod
    def fetch_truck_routes(
        self,
        *,
        origin_lat: float,
        origin_lng: float,
        destination_lat: float,
        destination_lng: float,
        departure_at_utc: datetime,
        max_routes: int = 3,
    ) -> list[NormalizedRoute]:
        """Fetch primary and up to (max_routes - 1) alternative truck routes."""


class WeatherProvider(ABC):
    """Interface for hourly weather forecast providers."""

    provider_name: str

    @abstractmethod
    def fetch_hourly_forecasts(
        self,
        coordinates: list[tuple[float, float]],
        *,
        forecast_days: int = 7,
    ) -> dict[tuple[float, float], CoordinateForecast]:
        """Fetch normalized hourly forecasts for each (latitude, longitude) coordinate."""
