"""Error tracking in PostHog. Off unless POSTHOG_KEY is set."""

from functools import lru_cache

from posthog import Posthog

from app.settings import get_settings


@lru_cache
def get_posthog() -> Posthog | None:
    settings = get_settings()
    if not settings.posthog_key:
        return None
    return Posthog(
        settings.posthog_key,
        host=settings.posthog_host,
        enable_exception_autocapture=True,
        super_properties={"environment": settings.environment},
    )


def report(error: Exception) -> None:
    """Send an error we caught and carried on from."""
    if posthog := get_posthog():
        posthog.capture_exception(error)
