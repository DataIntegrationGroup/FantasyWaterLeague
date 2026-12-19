"""What is known about each well: its long record, from Weaver, and how it was built.

Scavenger hunts ask about this, and the pictures of wells use it. The facts are kept in
a file, so a hunt works while Weaver is down. To refresh it:

    python -m app.wells
"""

import csv
import logging
from collections.abc import Iterator
from dataclasses import asdict, dataclass, fields
from datetime import date
from functools import lru_cache
from itertools import batched
from pathlib import Path

import httpx
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db import get_engine
from app.models import Site, SiteType, SourceName
from app.sources import ocotillo, usgs
from app.sources.http import get_json, make_client, next_link
from app.sources.weaver import AGENCIES, LIMIT

logger = logging.getLogger(__name__)

FILE = Path(__file__).parent / "data" / "wells.csv"
SUMMARY = (
    "https://weaver-api.newmexicowaterdata.org"
    "/collections/nm_waterlevels_summary/items"
)


@dataclass(frozen=True)
class WellRecord:
    source: str
    source_id: str
    first_measured: date
    last_measured: date
    measurements: int
    # Feet down to the water, the first time and the last.
    first_depth: float
    last_depth: float
    # Feet to the bottom of the well, and the rock or sediment it draws from. None where
    # the source does not say.
    well_depth: float | None = None
    aquifer: str | None = None

    @property
    def years(self) -> int:
        return (self.last_measured - self.first_measured).days // 365

    @property
    def drop(self) -> float:
        """Feet the water has fallen. Below zero if it rose."""
        return self.last_depth - self.first_depth


@lru_cache
def well_records() -> dict[tuple[str, str], WellRecord]:
    """By source and the source's ID."""
    with FILE.open(newline="") as file:
        return {
            (row["source"], row["source_id"]): WellRecord(
                source=row["source"],
                source_id=row["source_id"],
                first_measured=date.fromisoformat(row["first_measured"]),
                last_measured=date.fromisoformat(row["last_measured"]),
                measurements=int(row["measurements"]),
                first_depth=float(row["first_depth"]),
                last_depth=float(row["last_depth"]),
                well_depth=float(row["well_depth"]) if row["well_depth"] else None,
                aquifer=row["aquifer"] or None,
            )
            for row in csv.DictReader(file)
        }


def fetch_records(session: Session) -> list[WellRecord]:
    """The record of every active well in the catalog that Weaver has."""
    wells = {
        (site.source, site.source_id)
        for site in session.scalars(
            select(Site).where(
                Site.site_type == SiteType.GROUNDWATER_WELL, Site.is_active
            )
        )
    }
    records = []
    with make_client() as client:
        built = _fetch_construction(client, wells)
        for source, agency in AGENCIES.items():
            url: str | None = SUMMARY
            params = {
                "f": "json",
                "source": agency,
                "limit": LIMIT,
                "skipGeometry": "true",
            }
            while url:
                page = get_json(client, url, params)
                # The next page's link has them already.
                params = None
                url = next_link(page)
                for feature in page["features"]:
                    well = feature["properties"]
                    if (source, well["id"]) in wells:
                        records.append(
                            WellRecord(
                                source=source.value,
                                source_id=well["id"],
                                first_measured=date.fromisoformat(
                                    well["earliest_date"]
                                ),
                                last_measured=date.fromisoformat(well["latest_date"]),
                                measurements=well["nrecords"],
                                first_depth=round(well["earliest_value"], 2),
                                last_depth=round(well["latest_value"], 2),
                                **built.get((source, well["id"]), {}),
                            )
                        )
    return sorted(records, key=lambda record: (record.source, record.source_id))


def _fetch_construction(
    client: httpx.Client, wells: set[tuple[SourceName, str]]
) -> dict[tuple[SourceName, str], dict]:
    """Each well's depth and aquifer, from the agency that measures it."""
    names = {
        code["id"]: code["aquifer_name"]
        for code in _properties(client, f"{usgs.COLLECTIONS}/aquifer-codes/items")
    }
    built = {}
    usgs_ids = sorted(id_ for source, id_ in wells if source == SourceName.USGS)
    for ids in batched(usgs_ids, 50):
        for well in _properties(
            client,
            f"{usgs.COLLECTIONS}/monitoring-locations/items",
            id=",".join(ids),
        ):
            built[SourceName.USGS, well["id"]] = {
                "well_depth": well["well_constructed_depth"],
                "aquifer": _aquifer(well["aquifer_code"], names),
            }
    for well in _properties(
        client, f"{ocotillo.BASE_URL}/collections/actively_monitored_wells/items"
    ):
        built[SourceName.OCOTILLO, str(well["id"])] = {
            "well_depth": well["well_depth"],
            "aquifer": _aquifer(well["formation_zone"], names),
        }
    return built


def _properties(client: httpx.Client, url: str, **params: str) -> Iterator[dict]:
    query: dict | None = {"f": "json", "limit": 1000, **params}
    link: str | None = url
    while link:
        page = get_json(client, link, query)
        query = None
        link = next_link(page)
        yield from (feature["properties"] for feature in page["features"])


def _aquifer(codes: str | None, names: dict[str, str]) -> str | None:
    """Names for codes like 110ALVM/112SNTF. The Bureau has some that USGS doesn't."""
    known = [names[code] for code in (codes or "").split("/") if code in names]
    return " and ".join(known) or None


def main() -> None:
    logging.basicConfig(level=logging.INFO)
    with Session(get_engine()) as session:
        records = fetch_records(session)
    with FILE.open("w", newline="") as file:
        writer = csv.DictWriter(
            file, [field.name for field in fields(WellRecord)], lineterminator="\n"
        )
        writer.writeheader()
        writer.writerows(asdict(record) for record in records)
    logger.info("%d wells", len(records))


if __name__ == "__main__":
    main()
