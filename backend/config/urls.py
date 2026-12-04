"""Root URL configuration for RouteShield."""

from django.urls import include, path

urlpatterns = [
    path("api/v1/", include("routing.urls")),
]
