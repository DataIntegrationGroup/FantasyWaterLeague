"""Past weeks for replays, kept in app/data/history.csv.

    python -m app.history load     copy the file into the database
    python -m app.history fetch    add missing weeks to the file, from the sources

The ingest worker loads the file after each pass. Fetching is for developers: a season
is a few hundred slow requests, too many for every new database to repeat.

NWS is left out because it keeps only a week of readings, and Ocotillo because its wells
are measured once or twice a year.
"""

import argparse
import csv
import logging
from collections.abc import Iterable
from dataclasses import asdict
from datetime import date, datetime, timedelta
from pathlib import Path

from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from app.db import get_engine
from app.models import Site, SiteWeek, SourceName
from app.scoring import GameReadings, GameWindow, game_starting
from app.sources import SOURCES
from app.sources.base import HistorySource, Reading, SiteRef

logger = logging.getLogger(__name__)

PATH = Path(__file__).parent / "data" / "history.csv"
SOURCE_NAMES = (SourceName.USGS, SourceName.COCORAHS)
SITE_COLUMNS = ("source", "source_id", "site_type")
VALUE_COLUMNS = ("first", "lowest", "highest", "total")
COLUMNS = ("week", *SITE_COLUMNS, *VALUE_COLUMNS)
# The 2026 monsoon, plus the week before it for players to study.
WEEKS = [date(2026, 6, 29) + timedelta(weeks=number) for number in range(11)]


def load_history(session: Session, path: Path = PATH) -> int:
    """Add the file's weeks for every site in the catalog. Returns the rows added."""
    sites = {
        (site.source, site.source_id, site.site_type): site.id
        for site in session.scalars(select(Site))
    }
    rows = [
        {
            "site_id": site_id,
            "week": date.fromisoformat(row["week"]),
            **{column: float(row[column]) for column in VALUE_COLUMNS},
        }
        for row in _read(path)
        if (site_id := sites.get(tuple(row[column] for column in SITE_COLUMNS)))
    ]
    if not rows:
        return 0
    statement = insert(SiteWeek).on_conflict_do_nothing().returning(SiteWeek.site_id)
    added = len(session.scalars(statement, rows).all())
    session.commit()
    return added


def fetch_history(session: Session, path: Path = PATH) -> None:
    """Add the weeks the file doesn't have yet."""
    done = {(row["source"], row["week"]) for row in _read(path)}
    for name in SOURCE_NAMES:
        source = SOURCES[name]()
        for week in WEEKS:
            if (name, week.isoformat()) not in done:
                rows = fetch_week(session, source, week)
                _append(path, rows)
                logger.info("%s: week of %s, %d sites", name, week, len(rows))


def fetch_week(session: Session, source: HistorySource, week: date) -> list[dict]:
    sites = {
        site.id: site
        for site in session.scalars(
            select(Site).where(Site.source == source.name, Site.is_active)
        )
    }
    window = game_starting(week)
    refs = [
        SiteRef(site.id, site.source_id, site.site_type, site.series_id)
        for site in sites.values()
    ]
    batches = source.fetch_history(refs, window.start, window.end)
    summaries = summarize((reading for batch in batches for reading in batch), window)
    return [
        {
            "week": week.isoformat(),
            "source": source.name.value,
            "source_id": sites[site_id].source_id,
            "site_type": sites[site_id].site_type.value,
            **{key: round(value, 4) for key, value in asdict(readings).items()},
        }
        for site_id, readings in sorted(summaries.items())
    ]


def summarize(
    readings: Iterable[Reading], window: GameWindow
) -> dict[int, GameReadings]:
    """Each site's readings in a game, boiled down to what scoring needs."""
    by_site: dict[int, dict[datetime, float]] = {}
    for reading in readings:
        if window.start < reading.observed_at <= window.end:
            by_site.setdefault(reading.site_id, {})[reading.observed_at] = reading.value
    return {
        site_id: GameReadings(
            first=values[min(values)],
            lowest=min(values.values()),
            highest=max(values.values()),
            total=sum(values.values()),
        )
        for site_id, values in by_site.items()
    }


def _read(path: Path) -> list[dict[str, str]]:
    if not path.exists():
        return []
    with path.open(newline="") as file:
        return list(csv.DictReader(file))


def _append(path: Path, rows: list[dict]) -> None:
    is_new = not path.exists()
    path.parent.mkdir(exist_ok=True)
    with path.open("a", newline="") as file:
        writer = csv.DictWriter(file, COLUMNS, lineterminator="\n")
        if is_new:
            writer.writeheader()
        writer.writerows(rows)


def main() -> None:
    parser = argparse.ArgumentParser(prog="python -m app.history", description=__doc__)
    parser.formatter_class = argparse.RawDescriptionHelpFormatter
    parser.add_argument("action", choices=["load", "fetch"])
    action = parser.parse_args().action
    logging.basicConfig(
        level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s"
    )
    logging.getLogger("httpx").setLevel(logging.WARNING)
    with Session(get_engine(), expire_on_commit=False) as session:
        if action == "fetch":
            fetch_history(session)
        else:
            logger.info("%d rows added", load_history(session))


if __name__ == "__main__":
    main()
