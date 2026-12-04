"""Cached geocoding and address autocomplete service."""

from __future__ import annotations

import hashlib

from django.conf import settings
from django.core.cache import cache

from routing.exceptions import GeocodingNoResultsError
from routing.providers.base import GeocodingCandidate, GeocodingProvider
from routing.providers.factory import get_geocoding_provider


class GeocodingService:
    """Normalizes and caches geocoding autocomplete lookups."""

    def __init__(self, provider: GeocodingProvider | None = None) -> None:
        self._provider = provider or get_geocoding_provider()
        self._cache_ttl = int(getattr(settings, "GEOCODING_CACHE_TTL_SECONDS", 3600))

    @property
    def provider_name(self) -> str:
        return self._provider.provider_name

    def search(self, query: str, *, limit: int = 6, allow_empty: bool = False) -> list[GeocodingCandidate]:
        normalized_q = " ".join(query.strip().split())
        if len(normalized_q) < 2:
            return []

        digest = hashlib.sha256(
            f"{self._provider.provider_name}:{normalized_q.lower()}:{limit}".encode()
        ).hexdigest()[:24]
        cache_key = f"geocode:v1:{digest}"
        cached = cache.get(cache_key)
        if isinstance(cached, list):
            return cached

        results = self._provider.suggest(normalized_q, limit=limit)
        if not results and not allow_empty:
            raise GeocodingNoResultsError(
                f"No locations matched '{normalized_q}'. Try adding a city, state, or postal code."
            )

        if results:
            cache.set(cache_key, results, timeout=self._cache_ttl)
        return results
