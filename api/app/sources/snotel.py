"""Snowpack from SNOTEL, the NRCS network of automatic mountain stations.

Each one weighs the snow on it, which says how much water it holds.
https://wcc.sc.egov.usda.gov/awdbRestApi/swagger-ui/index.html
"""

from collections.abc import Iterator, Sequence
from datetime import UTC, date, datetime, timedelta, timezone
from itertools import batched

import httpx

from app.models import SiteType, SourceName
from app.sources.base import Reading, SiteRecord, SiteRef
from app.sources.http import get_json, make_client

BASE_URL = "https://wcc.sc.egov.usda.gov/awdbRestApi/services/v1"
PAGE_URL = "https://wcc.sc.egov.usda.gov/nwcc/site?sitenum="
WATER = "WTEQ"
STATIONS_PER_REQUEST = 10


class SnotelSource:
    name = SourceName.SNOTEL
    # Enough winters to tell a good one from a bad one.
    initial_lookback = timedelta(days=3660)
    # NRCS edits the last few days after a look at them.
    overlap = timedelta(days=14)

    def __init__(self, client: httpx.Client | None = None):
        self.client = client or make_client()

    def fetch_sites(self) -> list[SiteRecord]:
        stations = get_json(
            self.client,
            f"{BASE_URL}/stations",
            {"stationTriplets": "*:NM:SNTL", "elements": WATER, "activeOnly": "true"},
        )
        return [
            SiteRecord(
                source_id=station["stationTriplet"],
                site_type=SiteType.SNOW_STATION,
                name=station["name"],
                longitude=station["longitude"],
                latitude=station["latitude"],
                unit="in",
                url=f"{PAGE_URL}{station['stationId']}",
                # Times are in the station's own offset, which never changes.
                series_id=str(station["dataTimeZone"]),
                measured_since=date.fromisoformat(station["beginDate"][:10]),
            )
            for station in stations
        ]

    def fetch_readings(
        self, sites: Sequence[SiteRef], since: datetime
    ) -> Iterator[list[Reading]]:
        for batch in batched(sites, STATIONS_PER_REQUEST):
            by_id = {site.source_id: site for site in batch}
            found = get_json(
                self.client,
                f"{BASE_URL}/data",
                {
                    "stationTriplets": ",".join(by_id),
                    "elements": WATER,
                    "duration": "DAILY",
                    "beginDate": f"{since:%Y-%m-%d}",
                    "endDate": f"{datetime.now(UTC):%Y-%m-%d}",
                },
            )
            readings = []
            for station in found:
                site = by_id[station["stationTriplet"]]
                offset = timezone(timedelta(hours=float(site.series_id or -8)))
                for series in station["data"]:
                    readings += [
                        # A day's value is the one at its first midnight.
                        Reading(
                            site.id,
                            datetime.fromisoformat(day["date"]).replace(tzinfo=offset),
                            day["value"],
                        )
                        for day in series["values"]
                        if day.get("value") is not None
                    ]
            yield readings
