"""USGS Water Data OGC APIs. https://api.waterdata.usgs.gov/docs/ogcapi/

The state filter works on the observation collections, so one paged request covers
every New Mexico site of a type.
"""

import logging
from collections.abc import Iterator, Sequence
from datetime import UTC, datetime, timedelta
from itertools import batched

import httpx

from app.models import SiteType, SourceName
from app.sources.base import Reading, SiteRecord, SiteRef
from app.sources.http import get_json, make_client, next_link

COLLECTIONS = "https://api.waterdata.usgs.gov/ogcapi/v1/collections"
STATE = "New Mexico"
PAGE_SIZE = 20_000
PARAMETER_CODES = {
    SiteType.STREAM_GAUGE: "00065",  # gage height, ft
    SiteType.GROUNDWATER_WELL: "72019",  # depth to water below land surface, ft
    SiteType.RAIN_GAUGE: "00045",  # rain since the previous reading, in
}
UNITS = {
    SiteType.STREAM_GAUGE: "ft",
    SiteType.GROUNDWATER_WELL: "ft",
    SiteType.RAIN_GAUGE: "in",
}
# Gauge faults show up as impossible bursts (15.77 in. in five minutes, December 2026).
# More than this between two readings is not rain.
MAX_RAIN_PER_READING = 3.0
# 13 sites reporting every five minutes for a game just fit on one page.
SERIES_PER_REQUEST = 13
# A site whose newest reading is older than this is not reporting.
STALE_AFTER = timedelta(days=30)
# A gauge that is off for the season or for good, unlike a passing ICE or EQUIP flag.
OFF_QUALIFIERS = {"SEASONAL", "DISCONTINUED"}


logger = logging.getLogger(__name__)


class UsgsSource:
    name = SourceName.USGS
    initial_lookback = timedelta(days=7)
    overlap = timedelta(hours=6)

    def __init__(self, api_key: str | None = None, client: httpx.Client | None = None):
        self.client = client or make_client({"X-Api-Key": api_key} if api_key else None)

    def _features(self, collection: str, params: dict) -> Iterator[list[dict]]:
        url: str | None = f"{COLLECTIONS}/{collection}/items"
        query: dict | None = {"f": "json", **params}
        while url:
            page = get_json(self.client, url, query)
            yield page["features"]
            # The next link already carries the query.
            url, query = next_link(page), None

    def fetch_sites(self) -> list[SiteRecord]:
        cutoff = datetime.now(UTC) - STALE_AFTER
        newest: dict[tuple[str, SiteType], dict] = {}
        for site_type, code in PARAMETER_CODES.items():
            params = {"state_name": STATE, "parameter_code": code, "limit": PAGE_SIZE}
            for page in self._features("latest-continuous", params):
                for feature in page:
                    if not _is_reporting(feature, cutoff):
                        continue
                    key = (feature["properties"]["monitoring_location_id"], site_type)
                    # A few locations carry a second, backup series. Keep the one
                    # with the newest reading, and the same one on a tie.
                    if key not in newest or _rank(feature) > _rank(newest[key]):
                        newest[key] = feature

        names = self._properties(
            "monitoring-locations",
            sorted({source_id for source_id, _ in newest}),
            "monitoring_location_name",
        )
        begins = self._properties(
            "time-series-metadata",
            sorted(
                feature["properties"]["time_series_id"] for feature in newest.values()
            ),
            "begin",
        )
        return [
            SiteRecord(
                source_id=source_id,
                site_type=site_type,
                name=names.get(source_id, source_id),
                longitude=feature["geometry"]["coordinates"][0],
                latitude=feature["geometry"]["coordinates"][1],
                unit=UNITS[site_type],
                url=f"https://waterdata.usgs.gov/monitoring-location/{source_id}/",
                series_id=(series := feature["properties"]["time_series_id"]),
                measured_since=(
                    datetime.fromisoformat(begins[series]).date()
                    if begins.get(series)
                    else None
                ),
            )
            for (source_id, site_type), feature in newest.items()
        ]

    def _properties(self, collection: str, ids: list[str], name: str) -> dict[str, str]:
        """One property of many features, by feature ID."""
        values = {}
        for chunk in batched(ids, 100):
            params = {
                "id": ",".join(chunk),
                "properties": name,
                "skipGeometry": "true",
                "limit": len(chunk),
            }
            for page in self._features(collection, params):
                for feature in page:
                    values[feature["id"]] = feature["properties"][name]
        return values

    def fetch_readings(
        self, sites: Sequence[SiteRef], since: datetime
    ) -> Iterator[list[Reading]]:
        for code in PARAMETER_CODES.values():
            where = {"state_name": STATE, "parameter_code": code}
            yield from self._readings(sites, f"{_utc(since)}/..", where)

    def fetch_history(
        self, sites: Sequence[SiteRef], start: datetime, end: datetime
    ) -> Iterator[list[Reading]]:
        # For old readings, asking by series is many times faster than by state.
        interval = f"{_utc(start)}/{_utc(end)}"
        for chunk in batched(sites, SERIES_PER_REQUEST):
            where = {"time_series_id": ",".join(site.series_id for site in chunk)}
            yield from self._readings(chunk, interval, where)

    def _readings(
        self, sites: Sequence[SiteRef], interval: str, where: dict[str, str]
    ) -> Iterator[list[Reading]]:
        by_series = {site.series_id: site for site in sites}
        params = {
            **where,
            "datetime": interval,
            "properties": "time_series_id,time,value,qualifier",
            "skipGeometry": "true",
            "limit": PAGE_SIZE,
        }
        for page in self._features("continuous", params):
            yield [
                Reading(
                    site_id=site.id,
                    observed_at=datetime.fromisoformat(reading["time"]),
                    value=float(reading["value"]),
                    qualifier=",".join(reading["qualifier"] or []) or None,
                )
                for reading in (feature["properties"] for feature in page)
                if (site := by_series.get(reading["time_series_id"]))
                and reading["value"] is not None
                and _is_plausible(site.site_type, reading)
            ]


def _utc(at: datetime) -> str:
    return f"{at.astimezone(UTC):%Y-%m-%dT%H:%M:%SZ}"


def _is_reporting(feature: dict, cutoff: datetime) -> bool:
    latest = feature["properties"]
    return (
        feature["geometry"] is not None
        and datetime.fromisoformat(latest["time"]) >= cutoff
        and not OFF_QUALIFIERS.intersection(latest["qualifier"] or [])
    )


def _is_plausible(site_type: SiteType, reading: dict) -> bool:
    if site_type != SiteType.RAIN_GAUGE:
        return True
    if 0 <= float(reading["value"]) <= MAX_RAIN_PER_READING:
        return True
    logger.warning("usgs: skipped impossible rain reading %s", reading)
    return False


def _rank(feature: dict) -> tuple[str, str]:
    return feature["properties"]["time"], feature["properties"]["time_series_id"]
