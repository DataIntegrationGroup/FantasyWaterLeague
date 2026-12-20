from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Runtime configuration, read from environment variables or a .env file."""

    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    database_url: str = "postgresql+psycopg://fwl:fwl@localhost:5432/fwl"
    # Only "local" allows login to be off, so it has to be asked for.
    environment: str = "production"
    # Error tracking. Nothing is sent without a key.
    posthog_key: str | None = None
    posthog_host: str = "https://us.i.posthog.com"
    cors_origins: list[str] = ["http://localhost:5173"]
    # Login. The URL is the Authentik provider's issuer, .../application/o/<slug>/
    authentik_url: str = ""
    authentik_client_id: str = ""
    authentik_disable_authentication: bool = False
    # Optional. Raises the USGS rate limit; https://api.waterdata.usgs.gov/signup/
    usgs_api_key: str | None = None
    # Where game files go, as gs://bucket or a folder. Nothing is written without it.
    export_url: str | None = None
    # What the files' links in the STAC API start with, if not export_url.
    export_href: str | None = None
    # The public address of our OGC API, which its links start with.
    ogcapi_url: str = "http://localhost:8000/ogcapi"
    # The STAC API that lists the game files. Records of games and seasons come from it.
    stac_url: str = "https://fwl-stac-auejgdbofq-wn.a.run.app"
    ocotillo_ogc_url: str = "https://ocotillo-api.newmexicowaterdata.org/ogcapi"


@lru_cache
def get_settings() -> Settings:
    return Settings()
