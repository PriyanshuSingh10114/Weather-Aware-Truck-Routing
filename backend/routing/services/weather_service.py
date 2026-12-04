"""Weather lookup, forecast timestamp matching, and checkpoint risk enrichment service."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import UTC, datetime, timedelta

from routing.engine.risk_engine import CheckpointRiskAssessment, evaluate_checkpoint_risk
from routing.providers.base import CoordinateForecast, HourlyWeatherPoint, WeatherProvider
from routing.providers.open_meteo import OpenMeteoWeatherProvider


@dataclass(frozen=True, slots=True)
class MatchedCheckpointWeather:
    """Weather observation aligned to a checkpoint ETA."""

    wind_speed_mph: float | None
    rain_in_per_hr: float | None
    snow_in_per_hr: float | None
    wind_gust_mph: float | None
    temperature_f: float | None
    weather_code: int | None
    wind_forecast_time_utc: datetime | None
    precip_forecast_time_utc: datetime | None
    forecast_available: bool


def _round_nearest_hour(dt_utc: datetime) -> datetime:
    base = dt_utc.replace(minute=0, second=0, microsecond=0)
    if dt_utc.minute >= 30:
        return base + timedelta(hours=1)
    return base


def _ceil_hour_for_preceding_accumulation(dt_utc: datetime) -> datetime:
    """Open-Meteo rain/snowfall at T represent accumulation over (T-1h, T]."""
    base = dt_utc.replace(minute=0, second=0, microsecond=0)
    if dt_utc.minute == 0 and dt_utc.second == 0 and dt_utc.microsecond == 0:
        return base
    return base + timedelta(hours=1)


def match_hourly_weather(
    forecast: CoordinateForecast | None,
    eta_utc: datetime,
) -> MatchedCheckpointWeather:
    """Match instantaneous wind and preceding-hour precipitation to `eta_utc`."""
    if forecast is None or not forecast.available or not forecast.hourly:
        return MatchedCheckpointWeather(
            wind_speed_mph=None,
            rain_in_per_hr=None,
            snow_in_per_hr=None,
            wind_gust_mph=None,
            temperature_f=None,
            weather_code=None,
            wind_forecast_time_utc=None,
            precip_forecast_time_utc=None,
            forecast_available=False,
        )

    target_utc = eta_utc.astimezone(UTC)
    by_hour: dict[datetime, HourlyWeatherPoint] = {
        pt.timestamp_utc.astimezone(UTC).replace(minute=0, second=0, microsecond=0): pt
        for pt in forecast.hourly
    }

    wind_hour = _round_nearest_hour(target_utc)
    wind_pt = by_hour.get(wind_hour)
    if wind_pt is None:
        # Fallback within +-60 minutes if rounding hits boundary of forecast horizon
        alt_hour = wind_hour - timedelta(hours=1) if target_utc.minute >= 30 else wind_hour + timedelta(hours=1)
        candidate = by_hour.get(alt_hour)
        if candidate is not None and abs((candidate.timestamp_utc - target_utc).total_seconds()) <= 3600:
            wind_pt = candidate

    precip_hour = _ceil_hour_for_preceding_accumulation(target_utc)
    precip_pt = by_hour.get(precip_hour)
    if precip_pt is None and target_utc.minute == 0 and target_utc.second == 0:
        # At exact boundary, if T is missing (e.g., before start), check T+1h
        precip_pt = by_hour.get(precip_hour + timedelta(hours=1))
    elif precip_pt is None:
        # If past the final ceil hour by a few minutes within 1h of last point, allow floor if within 60m
        floor_pt = by_hour.get(precip_hour - timedelta(hours=1))
        if floor_pt is not None and abs((floor_pt.timestamp_utc - target_utc).total_seconds()) <= 3600:
            precip_pt = floor_pt

    wind_val = wind_pt.wind_speed_mph if wind_pt else None
    gust_val = wind_pt.wind_gust_mph if wind_pt else None
    temp_val = wind_pt.temperature_f if wind_pt else None
    code_val = wind_pt.weather_code if wind_pt else None
    rain_val = precip_pt.rain_in_per_hr if precip_pt else None
    snow_val = precip_pt.snow_in_per_hr if precip_pt else None

    available = (wind_val is not None) and (rain_val is not None) and (snow_val is not None)
    return MatchedCheckpointWeather(
        wind_speed_mph=wind_val,
        rain_in_per_hr=rain_val,
        snow_in_per_hr=snow_val,
        wind_gust_mph=gust_val,
        temperature_f=temp_val,
        weather_code=code_val,
        wind_forecast_time_utc=wind_pt.timestamp_utc if wind_pt else None,
        precip_forecast_time_utc=precip_pt.timestamp_utc if precip_pt else None,
        forecast_available=available,
    )


class WeatherService:
    """Coordinates batched weather retrieval and checkpoint risk evaluation."""

    def __init__(self, provider: WeatherProvider | None = None) -> None:
        self._provider = provider or OpenMeteoWeatherProvider()

    @property
    def provider_name(self) -> str:
        return self._provider.provider_name

    def get_forecasts_for_coordinates(
        self,
        coordinates: list[tuple[float, float]],
        *,
        forecast_days: int = 7,
    ) -> dict[tuple[float, float], CoordinateForecast]:
        return self._provider.fetch_hourly_forecasts(coordinates, forecast_days=forecast_days)

    @staticmethod
    def evaluate_checkpoint(
        forecast: CoordinateForecast | None,
        *,
        eta_utc: datetime,
        load_weight_lb: float,
    ) -> tuple[MatchedCheckpointWeather, CheckpointRiskAssessment]:
        matched = match_hourly_weather(forecast, eta_utc)
        assessment = evaluate_checkpoint_risk(
            wind_speed_mph=matched.wind_speed_mph,
            rain_in_per_hr=matched.rain_in_per_hr,
            snow_in_per_hr=matched.snow_in_per_hr,
            load_weight_lb=load_weight_lb,
        )
        return matched, assessment
