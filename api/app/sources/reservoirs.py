"""Water stored in New Mexico's big reservoirs, once a day.

The Bureau of Reclamation runs most of them and publishes them in RISE. The Army Corps
of Engineers runs Abiquiu, and publishes it in its water management system.
https://data.usbr.gov/rise/api
https://cwms-data.usace.army.mil/cwms-data/swagger-ui.html
"""

from collections.abc import Iterator, Sequence
from datetime import UTC, date, datetime, timedelta

import httpx

from app.models import SiteType, SourceName
from app.sources.base import Reading, SiteRecord, SiteRef
from app.sources.http import get_json, make_client

RISE_URL = "https://data.usbr.gov/rise/api/result"
RISE_PAGE = "https://data.usbr.gov/location"
CWMS_URL = "https://cwms-data.usace.army.mil/cwms-data/timeseries"
CWMS_PAGE = "https://water.usace.army.mil/overview/spa/locations"
PAGE = 10_000
UNIT = "acre-ft"


def _reservoir(
    source_id: str,
    name: str,
    position: tuple[float, float],
    series_id: str,
    since: date,
    page: str,
) -> SiteRecord:
    return SiteRecord(
        source_id=source_id,
        site_type=SiteType.RESERVOIR,
        name=f"{name} Reservoir",
        longitude=position[0],
        latitude=position[1],
        unit=UNIT,
        url=f"{page}/{source_id}",
        series_id=series_id,
        measured_since=since,
    )


# There are only a few, and neither agency lists its reservoirs by state. The series is
# the daily storage at that place.
USBR_RESERVOIRS = [
    _reservoir(source_id, name, position, series_id, since, RISE_PAGE)
    for source_id, name, position, series_id, since in (
        ("286", "Caballo", (-107.29932, 32.92443), "209", date(1938, 2, 8)),
        ("323", "Elephant Butte", (-107.17589, 33.22488), "329", date(1915, 3, 21)),
        ("324", "El Vado", (-106.7366, 36.5948), "335", date(1974, 12, 31)),
        ("365", "Heron", (-106.6992, 36.6973), "420", date(1974, 12, 31)),
        ("423", "Navajo", (-107.53047, 36.85932), "613", date(1962, 7, 1)),
    )
]
USACE_RESERVOIRS = [
    _reservoir(
        "abiquiu",
        "Abiquiu",
        (-106.4287, 36.2401),
        "Abiquiu.Stor.Inst.~1Day.0.MRS",
        date(2011, 1, 2),
        CWMS_PAGE,
    )
]


class UsbrSource:
    name = SourceName.USBR
    # All of it, back to when Elephant Butte first filled.
    initial_lookback = timedelta(days=41_000)
    overlap = timedelta(days=30)

    def __init__(self, client: httpx.Client | None = None):
        self.client = client or make_client({"Accept": "application/vnd.api+json"})

    def fetch_sites(self) -> list[SiteRecord]:
        return USBR_RESERVOIRS

    def fetch_readings(
        self, sites: Sequence[SiteRef], since: datetime
    ) -> Iterator[list[Reading]]:
        for site in sites:
            number, pages = 1, 1
            while number <= pages:
                page = get_json(
                    self.client,
                    RISE_URL,
                    {
                        "itemId": site.series_id,
                        "dateTime[after]": f"{since:%Y-%m-%d}",
                        "order[dateTime]": "ASC",
                        "itemsPerPage": PAGE,
                        "page": number,
                    },
                )
                pages = -(-page["meta"]["totalItems"] // PAGE)
                number += 1
                results = [result["attributes"] for result in page["data"]]
                yield [
                    Reading(
                        site.id, datetime.fromisoformat(day["dateTime"]), day["result"]
                    )
                    for day in results
                    if day["result"] is not None
                ]


class UsaceSource:
    name = SourceName.USACE
    initial_lookback = timedelta(days=6_000)
    overlap = timedelta(days=30)

    def __init__(self, client: httpx.Client | None = None):
        self.client = client or make_client({"Accept": "application/json;version=2"})

    def fetch_sites(self) -> list[SiteRecord]:
        return USACE_RESERVOIRS

    def fetch_readings(
        self, sites: Sequence[SiteRef], since: datetime
    ) -> Iterator[list[Reading]]:
        for site in sites:
            series = get_json(
                self.client,
                CWMS_URL,
                {
                    "office": "SPA",
                    "name": site.series_id,
                    "unit": "ac-ft",
                    "begin": f"{since.astimezone(UTC):%Y-%m-%dT%H:%M:%SZ}",
                    "end": f"{datetime.now(UTC):%Y-%m-%dT%H:%M:%SZ}",
                    "page-size": PAGE,
                },
            )
            yield [
                Reading(site.id, datetime.fromtimestamp(at / 1000, UTC), round(value))
                for at, value, _ in series["values"]
                if value is not None
            ]
