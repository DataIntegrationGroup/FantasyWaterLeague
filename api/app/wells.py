"""How long each well has been measured by hand, and how its water moved, from Weaver.

Scavenger hunts ask about this. The facts are kept in a file, so a hunt works while
Weaver is down. To refresh it:

    python -m app.wells
"""

import csv
import logging
from dataclasses import asdict, dataclass, fields
from datetime import date
from functools import lru_cache
from pathlib import Path

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db import get_engine
from app.models import Site, SiteType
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
                            )
                        )
    return sorted(records, key=lambda record: (record.source, record.source_id))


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
