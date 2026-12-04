"""Provider selection factory supporting TomTom and HERE routing/geocoding backends."""

from __future__ import annotations

from typing import Literal

from django.conf import settings

from routing.providers.base import GeocodingProvider, RoutingProvider
from routing.providers.here import HereGeocodingProvider, HereRoutingProvider
from routing.providers.tomtom import TomTomGeocodingProvider, TomTomRoutingProvider

ProviderId = Literal["tomtom", "here"]


def resolve_provider_id() -> ProviderId:
    """Resolve active routing/geocoding provider from ROUTING_PROVIDER and configured keys."""
    configured = str(getattr(settings, "ROUTING_PROVIDER", "tomtom")).strip().lower()
    if configured in {"tomtom", "here"}:
        return configured  # type: ignore[return-value]

    tomtom_key = str(getattr(settings, "TOMTOM_API_KEY", "")).strip()
    here_key = str(getattr(settings, "HERE_API_KEY", "")).strip()
    if tomtom_key:
        return "tomtom"
    if here_key:
        return "here"
    return "tomtom"


def get_geocoding_provider() -> GeocodingProvider:
    if resolve_provider_id() == "here":
        return HereGeocodingProvider()
    return TomTomGeocodingProvider()


def get_routing_provider() -> RoutingProvider:
    if resolve_provider_id() == "here":
        return HereRoutingProvider()
    return TomTomRoutingProvider()


def get_routing_provider_status() -> dict[str, str | bool]:
    provider_id = resolve_provider_id()
    if provider_id == "here":
        return {
            "active_provider": "here",
            "routing_provider": "HERE Routing v8",
            "geocoding_provider": "HERE Geocoding & Search",
            "routing_configured": bool(str(getattr(settings, "HERE_API_KEY", "")).strip()),
        }
    return {
        "active_provider": "tomtom",
        "routing_provider": "TomTom Truck Routing v1",
        "geocoding_provider": "TomTom Search v2",
        "routing_configured": bool(str(getattr(settings, "TOMTOM_API_KEY", "")).strip()),
    }
