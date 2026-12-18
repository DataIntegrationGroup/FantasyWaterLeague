from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Runtime configuration, read from environment variables or a .env file."""

    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    database_url: str = "postgresql+psycopg://fwl:fwl@localhost:5432/fwl"
    environment: str = "local"
    sentry_dsn: str | None = None
    cors_origins: list[str] = ["http://localhost:5173"]
    # Optional. Raises the USGS rate limit; https://api.waterdata.usgs.gov/signup/
    usgs_api_key: str | None = None
    ocotillo_ogc_url: str = "https://ocotillo-api.newmexicowaterdata.org/ogcapi"


@lru_cache
def get_settings() -> Settings:
    return Settings()
