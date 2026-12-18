"""Bureau wells from Ocotillo's public OGC APIs.

Only hand-measured water levels are public, usually one or two a year per well.
Continuous (transducer) levels sit behind a login.
"""

from collections.abc import Iterator, Sequence
from datetime import UTC, datetime, timedelta

import httpx

from app.models import SiteType, SourceName
from app.sources.base import Reading, SiteRecord, SiteRef
from app.sources.http import get_json, make_client, next_link

BASE_URL = "https://ocotillo-api.newmexicowaterdata.org/ogcapi"
WELL_URL = "https://ocotillo.newmexicowaterdata.org/ocotillo/well/show"
NEW_MEXICO_BBOX = "-109.14,30.83,-103.00,37.89"
DEPTH = "groundwater level below ground surface"
REASON = "groundwater level reason"
# Long enough to keep a well that is measured once a year.
STALE_AFTER = timedelta(days=400)


class OcotilloSource:
    name = SourceName.OCOTILLO
    initial_lookback = timedelta(days=730)
    # Field crews enter measurements days or weeks after the visit.
    overlap = timedelta(days=60)

    def __init__(self, base_url: str = BASE_URL, client: httpx.Client | None = None):
        self.collections = f"{base_url}/collections"
        self.client = client or make_client()

    def fetch_sites(self) -> list[SiteRecord]:
        cutoff = datetime.now(UTC) - STALE_AFTER
        sites = []
        url: str | None = f"{self.collections}/actively_monitored_wells/items"
        params: dict | None = {"f": "json", "limit": 1000}
        while url:
            page = get_json(self.client, url, params)
            for feature in page["features"]:
                well = feature["properties"]
                measured_at = well["last_water_level_datetime"]
                if not measured_at or datetime.fromisoformat(measured_at) < cutoff:
                    continue
                longitude, latitude = feature["geometry"]["coordinates"][:2]
                sites.append(
                    SiteRecord(
                        source_id=str(feature["id"]),
                        site_type=SiteType.GROUNDWATER_WELL,
                        name=well["name"],
                        longitude=longitude,
                        latitude=latitude,
                        unit="ft",
                        url=f"{WELL_URL}/{feature['id']}",
                    )
                )
            url, params = next_link(page), None
        return sites

    def fetch_readings(
        self, sites: Sequence[SiteRef], since: datetime
    ) -> Iterator[list[Reading]]:
        site_ids = {site.source_id: site.id for site in sites}
        params = {
            "f": "json",
            "bbox": NEW_MEXICO_BBOX,
            "datetime": f"{since.astimezone(UTC):%Y-%m-%dT%H:%M:%SZ}/..",
        }
        url = f"{self.collections}/manual_waterlevels/cube"
        readings = []
        for coverage in get_json(self.client, url, params)["coverages"]:
            site_id = site_ids.get(coverage["id"])
            if site_id is None:
                continue
            times = coverage["domain"]["axes"]["t"]["values"]
            depths = coverage["ranges"][DEPTH]["values"]
            reasons = coverage["ranges"].get(REASON, {}).get("values")
            for time, depth, reason in zip(
                times, depths, reasons or [None] * len(times), strict=True
            ):
                if depth is not None:
                    observed_at = datetime.fromisoformat(time)
                    readings.append(Reading(site_id, observed_at, depth, reason))
        yield readings
