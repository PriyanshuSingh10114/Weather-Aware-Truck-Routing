"""Open-Meteo Forecast API provider with coordinate deduplication, batching, caching, and unit normalization."""

from __future__ import annotations

import logging
import math
import time
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import UTC, datetime
from typing import Any

import httpx
from django.conf import settings
from django.core.cache import cache

from routing.constants import (
    CM_PER_INCH,
    KMH_TO_MPH,
    MM_PER_INCH,
    OPEN_METEO_BATCH_SIZE,
)
from routing.exceptions import (
    ProviderRateLimitError,
    ProviderTimeoutError,
    WeatherProviderError,
)
from routing.providers.base import (
    CoordinateForecast,
    HourlyWeatherPoint,
    WeatherProvider,
)

logger = logging.getLogger(__name__)

HOURLY_FIELDS = "wind_speed_10m,rain,snowfall,wind_gusts_10m,temperature_2m,weather_code"


def _coord_cache_key(lat: float, lng: float, forecast_days: int) -> str:
    return f"weather:openmeteo:v1:{lat:.3f}:{lng:.3f}:{forecast_days}"


def _parse_utc_timestamp(raw_time: str) -> datetime | None:
    if not raw_time:
        return None
    try:
        parsed = datetime.fromisoformat(raw_time.replace("Z", "+00:00"))
    except ValueError:
        return None
    if parsed.tzinfo is None:
        return parsed.replace(tzinfo=UTC)
    return parsed.astimezone(UTC)


def _to_optional_float(value: Any) -> float | None:
    if value is None:
        return None
    try:
        num = float(value)
    except (TypeError, ValueError):
        return None
    if not math.isfinite(num):
        return None
    return num


def _to_optional_int(value: Any) -> int | None:
    if value is None:
        return None
    try:
        return int(value)
    except (TypeError, ValueError):
        return None


def _convert_wind_to_mph(value: float | None, unit: str) -> float | None:
    if value is None:
        return None
    normalized_unit = unit.lower().strip()
    if normalized_unit in {"mp/h", "mph"}:
        return value
    if normalized_unit in {"km/h", "kmh"}:
        return value * KMH_TO_MPH
    if normalized_unit in {"m/s", "ms"}:
        return value * 2.23693629
    if normalized_unit in {"kn", "knots"}:
        return value * 1.15077945
    return value * KMH_TO_MPH


def _convert_rain_to_in_hr(value: float | None, unit: str) -> float | None:
    if value is None:
        return None
    normalized_unit = unit.lower().strip()
    if normalized_unit in {"inch", "in"}:
        return value
    # Open-Meteo default rain unit is mm
    return value / MM_PER_INCH


def _convert_snow_to_in_hr(value: float | None, unit: str) -> float | None:
    if value is None:
        return None
    normalized_unit = unit.lower().strip()
    if normalized_unit in {"inch", "in"}:
        return value
    if normalized_unit == "mm":
        return value / MM_PER_INCH
    # Open-Meteo default snowfall unit is cm when precipitation_unit=mm
    return value / CM_PER_INCH


def _convert_temp_to_f(value: float | None, unit: str) -> float | None:
    if value is None:
        return None
    normalized_unit = unit.lower().strip()
    if "f" in normalized_unit:
        return value
    return (value * 9.0 / 5.0) + 32.0


def _parse_single_location_payload(
    item: dict[str, Any],
    *,
    requested_lat: float,
    requested_lng: float,
    reference_time_utc: datetime,
) -> CoordinateForecast:
    hourly = item.get("hourly")
    units = item.get("hourly_units") or {}
    if not isinstance(hourly, dict):
        return CoordinateForecast(
            latitude=requested_lat,
            longitude=requested_lng,
            reference_time_utc=reference_time_utc,
            hourly=(),
            available=False,
        )

    times = hourly.get("time") or []
    winds = hourly.get("wind_speed_10m") or []
    rains = hourly.get("rain") or []
    snows = hourly.get("snowfall") or []
    gusts = hourly.get("wind_gusts_10m") or []
    temps = hourly.get("temperature_2m") or []
    codes = hourly.get("weather_code") or []

    wind_unit = str(units.get("wind_speed_10m") or "km/h")
    gust_unit = str(units.get("wind_gusts_10m") or wind_unit)
    rain_unit = str(units.get("rain") or "mm")
    snow_unit = str(units.get("snowfall") or "cm")
    temp_unit = str(units.get("temperature_2m") or "°C")

    points: list[HourlyWeatherPoint] = []
    for i, raw_time in enumerate(times):
        ts = _parse_utc_timestamp(str(raw_time))
        if ts is None:
            continue
        wind_raw = _to_optional_float(winds[i]) if i < len(winds) else None
        rain_raw = _to_optional_float(rains[i]) if i < len(rains) else None
        snow_raw = _to_optional_float(snows[i]) if i < len(snows) else None
        gust_raw = _to_optional_float(gusts[i]) if i < len(gusts) else None
        temp_raw = _to_optional_float(temps[i]) if i < len(temps) else None
        code_raw = _to_optional_int(codes[i]) if i < len(codes) else None

        points.append(
            HourlyWeatherPoint(
                timestamp_utc=ts,
                wind_speed_mph=_convert_wind_to_mph(wind_raw, wind_unit),
                rain_in_per_hr=_convert_rain_to_in_hr(rain_raw, rain_unit),
                snow_in_per_hr=_convert_snow_to_in_hr(snow_raw, snow_unit),
                wind_gust_mph=_convert_wind_to_mph(gust_raw, gust_unit),
                temperature_f=_convert_temp_to_f(temp_raw, temp_unit),
                weather_code=code_raw,
            )
        )

    return CoordinateForecast(
        latitude=requested_lat,
        longitude=requested_lng,
        reference_time_utc=reference_time_utc,
        hourly=tuple(points),
        available=len(points) > 0,
    )


class OpenMeteoWeatherProvider(WeatherProvider):
    """Open-Meteo hourly forecast client with batching, caching, and bounded retries."""

    provider_name = "Open-Meteo Forecast API"

    def __init__(self, client: httpx.Client | None = None) -> None:
        self._base_url = getattr(settings, "WEATHER_API_BASE_URL", "https://api.open-meteo.com")
        self._timeout = float(getattr(settings, "REQUEST_TIMEOUT_SECONDS", 12.0))
        self._cache_ttl = int(getattr(settings, "WEATHER_CACHE_TTL_SECONDS", 900))
        self._max_concurrency = max(1, int(getattr(settings, "MAX_WEATHER_CONCURRENCY", 5)))
        self._client = client

    def _fetch_batch(
        self,
        batch_coords: list[tuple[float, float]],
        *,
        forecast_days: int,
    ) -> list[CoordinateForecast]:
        params = {
            "latitude": ",".join(f"{lat:.4f}" for lat, _ in batch_coords),
            "longitude": ",".join(f"{lng:.4f}" for _, lng in batch_coords),
            "hourly": HOURLY_FIELDS,
            "wind_speed_unit": "kmh",
            "precipitation_unit": "mm",
            "timezone": "UTC",
            "forecast_days": forecast_days,
        }
        url = f"{self._base_url}/v1/forecast"

        close_after = False
        client = self._client
        if client is None:
            limits = httpx.Limits(
                max_connections=self._max_concurrency + 2,
                max_keepalive_connections=self._max_concurrency,
            )
            client = httpx.Client(timeout=self._timeout, limits=limits)
            close_after = True

        max_attempts = 3
        last_exc: Exception | None = None
        response: httpx.Response | None = None

        try:
            for attempt in range(max_attempts):
                try:
                    response = client.get(url, params=params)
                except httpx.TimeoutException as exc:
                    last_exc = exc
                    if attempt < max_attempts - 1:
                        time.sleep(0.35 * (attempt + 1))
                        continue
                    raise ProviderTimeoutError(
                        "Weather forecast request timed out. Please retry."
                    ) from exc
                except httpx.RequestError as exc:
                    last_exc = exc
                    if attempt < max_attempts - 1:
                        time.sleep(0.35 * (attempt + 1))
                        continue
                    logger.warning("Open-Meteo network error: %s", type(exc).__name__)
                    raise WeatherProviderError(
                        "Unable to reach the weather forecast provider."
                    ) from exc

                if response.status_code == 429:
                    if attempt < max_attempts - 1:
                        time.sleep(0.6 * (attempt + 1))
                        continue
                    raise ProviderRateLimitError(
                        "Weather provider rate limit reached. Please try again shortly."
                    )
                if response.status_code >= 500:
                    if attempt < max_attempts - 1:
                        time.sleep(0.35 * (attempt + 1))
                        continue
                    raise WeatherProviderError(
                        f"Weather provider returned an error ({response.status_code})."
                    )
                if response.status_code >= 400:
                    raise WeatherProviderError(
                        f"Weather provider rejected forecast query ({response.status_code}).",
                        retryable=False,
                    )
                break
        finally:
            if close_after:
                client.close()

        if response is None:
            raise WeatherProviderError("Weather forecast request failed.") from last_exc

        try:
            payload = response.json()
        except ValueError as exc:
            raise WeatherProviderError("Invalid JSON received from weather provider.") from exc

        items: list[dict[str, Any]]
        if isinstance(payload, list):
            items = [x for x in payload if isinstance(x, dict)]
        elif isinstance(payload, dict):
            items = [payload]
        else:
            raise WeatherProviderError("Unexpected payload format from weather provider.")

        ref_now = datetime.now(UTC).replace(minute=0, second=0, microsecond=0)
        results: list[CoordinateForecast] = []
        for idx, (lat, lng) in enumerate(batch_coords):
            if idx < len(items):
                forecast = _parse_single_location_payload(
                    items[idx],
                    requested_lat=lat,
                    requested_lng=lng,
                    reference_time_utc=ref_now,
                )
            else:
                forecast = CoordinateForecast(
                    latitude=lat,
                    longitude=lng,
                    reference_time_utc=ref_now,
                    hourly=(),
                    available=False,
                )
            results.append(forecast)
        return results

    def fetch_hourly_forecasts(
        self,
        coordinates: list[tuple[float, float]],
        *,
        forecast_days: int = 7,
    ) -> dict[tuple[float, float], CoordinateForecast]:
        if not coordinates:
            return {}

        # Deduplicate onto a ~110m grid (3 decimal places) so identical points across routes share one fetch
        rounded_to_originals: dict[tuple[float, float], list[tuple[float, float]]] = {}
        for lat, lng in coordinates:
            rounded = (round(lat, 3), round(lng, 3))
            rounded_to_originals.setdefault(rounded, []).append((lat, lng))

        resolved_by_rounded: dict[tuple[float, float], CoordinateForecast] = {}
        missing_rounded: list[tuple[float, float]] = []

        for rounded in rounded_to_originals:
            cached = cache.get(_coord_cache_key(rounded[0], rounded[1], forecast_days))
            if isinstance(cached, CoordinateForecast):
                resolved_by_rounded[rounded] = cached
            else:
                missing_rounded.append(rounded)

        if missing_rounded:
            batches = [
                missing_rounded[i : i + OPEN_METEO_BATCH_SIZE]
                for i in range(0, len(missing_rounded), OPEN_METEO_BATCH_SIZE)
            ]

            if len(batches) == 1 or self._client is not None:
                # When using an injected test client or single batch, execute sequentially on shared client
                for batch in batches:
                    forecasts = self._fetch_batch(batch, forecast_days=forecast_days)
                    for coord, forecast in zip(batch, forecasts, strict=True):
                        resolved_by_rounded[coord] = forecast
                        if forecast.available:
                            cache.set(
                                _coord_cache_key(coord[0], coord[1], forecast_days),
                                forecast,
                                timeout=self._cache_ttl,
                            )
            else:
                with ThreadPoolExecutor(
                    max_workers=min(self._max_concurrency, len(batches))
                ) as pool:
                    future_to_batch = {
                        pool.submit(self._fetch_batch, batch, forecast_days=forecast_days): batch
                        for batch in batches
                    }
                    for future in as_completed(future_to_batch):
                        batch = future_to_batch[future]
                        forecasts = future.result()
                        for coord, forecast in zip(batch, forecasts, strict=True):
                            resolved_by_rounded[coord] = forecast
                            if forecast.available:
                                cache.set(
                                    _coord_cache_key(coord[0], coord[1], forecast_days),
                                    forecast,
                                    timeout=self._cache_ttl,
                                )

        output: dict[tuple[float, float], CoordinateForecast] = {}
        for rounded, originals in rounded_to_originals.items():
            forecast = resolved_by_rounded[rounded]
            for orig in originals:
                output[orig] = forecast
        return output
