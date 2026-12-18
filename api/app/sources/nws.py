"""Airport weather stations from the National Weather Service API.

https://www.weather.gov/documentation/services-web-api

New Mexico has about a thousand NWS-listed stations, but most are mesonet feeds that
never report rain here. The pool is the airport stations whose METAR reports say they
have a working precipitation sensor.
"""

import logging
import re
from collections.abc import Iterator, Sequence
from datetime import UTC, datetime, timedelta

import httpx

from app.models import SiteType, SourceName
from app.sources.base import Reading, SiteRecord, SiteRef, SourceError
from app.sources.http import get_json, make_client

logger = logging.getLogger(__name__)

BASE_URL = "https://api.weather.gov"
AIRPORT_ID = re.compile(r"K[A-Z0-9]{3}")
MM_PER_INCH = 25.4


class NwsSource:
    name = SourceName.NWS
    # NWS keeps about a week of observations.
    initial_lookback = timedelta(days=7)
    overlap = timedelta(hours=6)

    def __init__(self, client: httpx.Client | None = None):
        self.client = client or make_client()

    def _features(self, path: str, params: dict) -> Iterator[dict]:
        url: str | None = f"{BASE_URL}{path}"
        query: dict | None = {**params, "limit": 500}
        while url:
            page = get_json(self.client, url, query)
            # The API hands out a next link even after the last page.
            if not page["features"]:
                return
            yield from page["features"]
            url, query = (page.get("pagination") or {}).get("next"), None

    def _observations(self, station: str, since: datetime) -> Iterator[dict]:
        start = f"{since.astimezone(UTC):%Y-%m-%dT%H:%M:%SZ}"
        path = f"/stations/{station}/observations"
        for feature in self._features(path, {"start": start}):
            yield feature["properties"]

    def fetch_sites(self) -> list[SiteRecord]:
        since = datetime.now(UTC) - timedelta(days=3)
        sites = []
        for feature in self._features("/stations", {"state": "NM"}):
            station = feature["properties"]["stationIdentifier"]
            if not AIRPORT_ID.fullmatch(station):
                continue
            if not any(
                _has_rain_sensor(report)
                for report in self._observations(station, since)
            ):
                logger.info("nws: %s has no working rain sensor, skipped", station)
                continue
            longitude, latitude = feature["geometry"]["coordinates"][:2]
            sites.append(
                SiteRecord(
                    source_id=station,
                    site_type=SiteType.RAIN_GAUGE,
                    name=feature["properties"]["name"],
                    longitude=longitude,
                    latitude=latitude,
                    unit="in",
                    url=f"https://www.weather.gov/wrh/timeseries?site={station}",
                )
            )
        return sites

    def fetch_readings(
        self, sites: Sequence[SiteRef], since: datetime
    ) -> Iterator[list[Reading]]:
        # Start on the hour, so an hour is never rebuilt from only its last reports.
        since = since.replace(minute=0, second=0, microsecond=0)
        failures = []
        for site in sites:
            try:
                hours = hourly_rain(self._observations(site.source_id, since))
            except SourceError as error:
                # One broken station should not cost the others their readings.
                logger.warning("nws: %s", error)
                failures.append(site.source_id)
                continue
            yield [
                Reading(site.id, hour, round(mm / MM_PER_INCH, 2))
                for hour, mm in hours.items()
            ]
        if failures:
            raise SourceError(f"no readings from {', '.join(failures)}")


def hourly_rain(observations: Iterator[dict]) -> dict[datetime, float]:
    """Rain per clock hour, in mm.

    "Last hour" precipitation counts up from the routine report near the end of each
    hour, and special reports in between repeat the running total. So the rain for an
    hour is the largest value reported in it, not the sum.
    """
    hours: dict[datetime, float] = {}
    for observation in observations:
        mm = _last_hour_mm(observation)
        if mm is None:
            continue
        hour = datetime.fromisoformat(observation["timestamp"]).replace(
            minute=0, second=0, microsecond=0
        )
        hours[hour] = max(mm, hours.get(hour, 0.0))
    return hours


def _last_hour_mm(observation: dict) -> float | None:
    rain = observation.get("precipitationLastHour") or {}
    # X: failed the automated quality checks.
    if rain.get("value") is not None and rain.get("qualityControl") != "X":
        return rain["value"]
    # A METAR leaves the rain group out when none fell.
    if rain.get("value") is None and _has_rain_sensor(observation):
        return 0.0
    return None


def _has_rain_sensor(observation: dict) -> bool:
    """AO2 means the station detects precipitation; PNO means its gauge is down."""
    report = (observation.get("rawMessage") or "").split()
    return "AO2" in report and "PNO" not in report
