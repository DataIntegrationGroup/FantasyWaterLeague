"""Long well records from the Weaver API, the Data Services unified water data.

Weaver holds hand measurements, too far apart to score but good for history.
https://weaver-api.newmexicowaterdata.org
"""

from datetime import datetime

import httpx

from app.models import Site, SiteType, SourceName
from app.sources.base import SourceError
from app.sources.http import get_json, make_client, next_link

ITEMS = (
    "https://weaver-api.newmexicowaterdata.org"
    "/collections/nm_waterlevels_timeseries/items"
)
# What Weaver calls our sources. The site IDs are the same.
AGENCIES = {SourceName.USGS: "USGS-NWIS", SourceName.OCOTILLO: "NMBGMR"}
# Weaver's largest page. The longest record we use is a few hundred levels.
LIMIT = 10_000


def fetch_bureau_levels() -> dict[str, dict[datetime, float]]:
    """Every Bureau well's depths to water in feet, by the well's ID."""
    levels: dict[str, dict[datetime, float]] = {}
    url: str | None = ITEMS
    params: dict | None = {
        "f": "json",
        "source": AGENCIES[SourceName.OCOTILLO],
        "limit": LIMIT,
        "skipGeometry": "true",
    }
    with make_client() as client:
        while url:
            page = get_json(client, url, params)
            url, params = next_link(page), None
            for feature in page["features"]:
                level = feature["properties"]
                if level["datetime"] and level["parameter_value"] is not None:
                    at = datetime.fromisoformat(level["datetime"])
                    levels.setdefault(level["id"], {})[at] = level["parameter_value"]
    return levels


def fetch_levels(
    site: Site, client: httpx.Client | None = None
) -> list[tuple[datetime, float]]:
    """A well's depth to water in feet, oldest first."""
    agency = AGENCIES.get(site.source)
    if site.site_type != SiteType.GROUNDWATER_WELL or agency is None:
        return []
    params = {
        "f": "json",
        "source": agency,
        "id": site.source_id,
        "limit": LIMIT,
        "skipGeometry": "true",
    }
    # Someone is waiting for this one, so don't retry.
    with client or make_client() as client:
        try:
            response = client.get(ITEMS, params=params, timeout=15)
            response.raise_for_status()
            features = response.json()["features"]
        except (httpx.HTTPError, ValueError, KeyError) as error:
            raise SourceError(f"Weaver: {error}") from error
    levels = {}
    for feature in features:
        level = feature["properties"]
        if level["datetime"] and level["parameter_value"] is not None:
            levels[datetime.fromisoformat(level["datetime"])] = level["parameter_value"]
    return sorted(levels.items())
