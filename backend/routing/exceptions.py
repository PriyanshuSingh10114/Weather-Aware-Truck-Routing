"""Structured exceptions and DRF exception handler for RouteShield."""

from __future__ import annotations

import logging
from typing import Any

from rest_framework import status
from rest_framework.exceptions import Throttled, ValidationError
from rest_framework.response import Response
from rest_framework.views import exception_handler

logger = logging.getLogger(__name__)


class RouteShieldError(Exception):
    """Base application error serialized into the standard API error envelope."""

    code: str = "INTERNAL_ERROR"
    message: str = "An unexpected error occurred."
    http_status: int = status.HTTP_500_INTERNAL_SERVER_ERROR
    retryable: bool = False

    def __init__(
        self,
        message: str | None = None,
        *,
        code: str | None = None,
        http_status: int | None = None,
        retryable: bool | None = None,
        details: dict[str, Any] | None = None,
    ) -> None:
        self.message = message or self.message
        self.code = code or self.code
        self.http_status = http_status or self.http_status
        self.retryable = self.retryable if retryable is None else retryable
        self.details = details
        super().__init__(self.message)


class InvalidRequestError(RouteShieldError):
    code = "INVALID_REQUEST"
    message = "The request parameters are invalid."
    http_status = status.HTTP_400_BAD_REQUEST
    retryable = False


class GeocodingNoResultsError(RouteShieldError):
    code = "NO_GEOCODING_RESULTS"
    message = "No matching locations were found for the provided query."
    http_status = status.HTTP_404_NOT_FOUND
    retryable = False


class NoRoutesFoundError(RouteShieldError):
    code = "NO_ROUTES_FOUND"
    message = "No truck-compatible routes could be found between origin and destination."
    http_status = status.HTTP_422_UNPROCESSABLE_ENTITY
    retryable = False


class RouteDistanceExceededError(RouteShieldError):
    code = "ROUTE_DISTANCE_EXCEEDED"
    message = "The requested route exceeds the maximum supported trip distance."
    http_status = status.HTTP_422_UNPROCESSABLE_ENTITY
    retryable = False


class AnalysisNotFoundError(RouteShieldError):
    code = "ANALYSIS_NOT_FOUND"
    message = "The requested route analysis session has expired or does not exist."
    http_status = status.HTTP_404_NOT_FOUND
    retryable = False


class ProviderConfigError(RouteShieldError):
    code = "PROVIDER_NOT_CONFIGURED"
    message = "Routing provider credentials are missing or invalid on the server."
    http_status = status.HTTP_503_SERVICE_UNAVAILABLE
    retryable = False


class ProviderAuthError(RouteShieldError):
    code = "PROVIDER_AUTH_FAILED"
    message = "External provider authentication failed. Check server API credentials."
    http_status = status.HTTP_502_BAD_GATEWAY
    retryable = False


class ProviderRateLimitError(RouteShieldError):
    code = "PROVIDER_RATE_LIMITED"
    message = "External provider rate limit reached. Please retry shortly."
    http_status = status.HTTP_429_TOO_MANY_REQUESTS
    retryable = True


class ProviderTimeoutError(RouteShieldError):
    code = "PROVIDER_TIMEOUT"
    message = "The external service timed out while processing the request."
    http_status = status.HTTP_504_GATEWAY_TIMEOUT
    retryable = True


class RoutingProviderError(RouteShieldError):
    code = "ROUTING_PROVIDER_UNAVAILABLE"
    message = "The routing provider is temporarily unavailable."
    http_status = status.HTTP_502_BAD_GATEWAY
    retryable = True


class WeatherProviderError(RouteShieldError):
    code = "WEATHER_PROVIDER_UNAVAILABLE"
    message = "Weather forecasts are temporarily unavailable."
    http_status = status.HTTP_502_BAD_GATEWAY
    retryable = True


def format_error_payload(
    *,
    code: str,
    message: str,
    retryable: bool,
    details: dict[str, Any] | None = None,
) -> dict[str, Any]:
    error_body: dict[str, Any] = {
        "code": code,
        "message": message,
        "retryable": retryable,
    }
    if details:
        error_body["details"] = details
    return {"error": error_body}


def custom_exception_handler(exc: Exception, context: dict[str, Any]) -> Response:
    """Convert application and DRF exceptions into consistent JSON error envelopes."""
    if isinstance(exc, RouteShieldError):
        logger.warning("Handled RouteShieldError code=%s status=%s", exc.code, exc.http_status)
        return Response(
            format_error_payload(
                code=exc.code,
                message=exc.message,
                retryable=exc.retryable,
                details=exc.details,
            ),
            status=exc.http_status,
        )

    response = exception_handler(exc, context)
    if response is not None:
        if isinstance(exc, ValidationError):
            return Response(
                format_error_payload(
                    code="VALIDATION_ERROR",
                    message="Request validation failed.",
                    retryable=False,
                    details={"fields": response.data},
                ),
                status=status.HTTP_400_BAD_REQUEST,
            )
        if isinstance(exc, Throttled):
            return Response(
                format_error_payload(
                    code="RATE_LIMITED",
                    message="Too many requests. Please wait a moment before retrying.",
                    retryable=True,
                ),
                status=status.HTTP_429_TOO_MANY_REQUESTS,
            )
        return Response(
            format_error_payload(
                code="API_ERROR",
                message="The request could not be completed.",
                retryable=response.status_code >= 500,
            ),
            status=response.status_code,
        )

    logger.exception("Unhandled server exception")
    return Response(
        format_error_payload(
            code="INTERNAL_ERROR",
            message="An unexpected internal error occurred.",
            retryable=True,
        ),
        status=status.HTTP_500_INTERNAL_SERVER_ERROR,
    )
