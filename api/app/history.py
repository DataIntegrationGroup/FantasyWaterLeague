"""Past weeks for replays, measured and forecast, kept in app/data.

    python -m app.history load     copy the files into the database
    python -m app.history fetch    add missing weeks to the files, from the sources

The ingest worker loads the files after each pass. Fetching is for developers: a season
is a few hundred slow requests, too many for every new database to repeat.

NWS is left out because it keeps only a week of readings, and Ocotillo because its wells
are measured once or twice a year.
"""

import argparse
import csv
import logging
from collections.abc import Iterable, Sequence
from dataclasses import asdict
from datetime import UTC, date, datetime, timedelta
from pathlib import Path

from sqlalchemy import exists, func, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from app.db import get_engine
from app.models import Site, SiteForecast, SiteType, SiteWeek, SourceName
from app.outlook import upcoming_week
from app.scoring import game_starting, summarize
from app.sources import SOURCES
from app.sources.base import HistorySource, Reading, SiteRef
from app.sources.forecasts import (
    ForecastSite,
    live_rain,
    live_rivers,
    past_rain,
    past_rivers,
)

logger = logging.getLogger(__name__)

DATA = Path(__file__).parent / "data"
MEASURED = DATA / "history.csv"
FORECAST = DATA / "forecasts.csv"
SOURCE_NAMES = (SourceName.USGS, SourceName.COCORAHS)
SITE_COLUMNS = ("source", "source_id", "site_type")
VALUE_COLUMNS = ("first", "lowest", "highest", "total")
COLUMNS = ("week", *SITE_COLUMNS, *VALUE_COLUMNS, "slots")
# The 2026 monsoon, plus eight weeks before it for players to study.
WEEKS = [date(2026, 5, 4) + timedelta(weeks=number) for number in range(19)]


def load_history(session: Session, data: Path = DATA) -> int:
    """Add the files' weeks for every site in the catalog. Returns the rows added."""
    added = _load(session, SiteWeek, data / MEASURED.name)
    added += _load(session, SiteForecast, data / FORECAST.name)
    session.commit()
    return added


def _load(
    session: Session, model: type[SiteWeek] | type[SiteForecast], path: Path
) -> int:
    sites = {
        (site.source, site.source_id, site.site_type): site.id
        for site in session.scalars(select(Site))
    }
    rows = [
        {
            "site_id": site_id,
            "week": date.fromisoformat(row["week"]),
            **{column: float(row[column]) for column in VALUE_COLUMNS},
            "slots": _parse_slots(row["slots"]),
        }
        for row in _read(path)
        if (site_id := sites.get(tuple(row[column] for column in SITE_COLUMNS)))
    ]
    if not rows:
        return 0
    statement = insert(model).on_conflict_do_nothing().returning(model.site_id)
    return len(session.scalars(statement, rows).all())


def fetch_history(session: Session) -> None:
    """Add the weeks the files don't have yet."""
    done = {row["week"] for row in _read(FORECAST)}
    for week in WEEKS:
        if week.isoformat() not in done:
            rows = fetch_forecasts(session, week)
            _append(FORECAST, rows)
            logger.info("forecasts: week of %s, %d sites", week, len(rows))

    measured = {(row["source"], row["week"]) for row in _read(MEASURED)}
    for name in SOURCE_NAMES:
        source = SOURCES[name]()
        for week in WEEKS:
            if (name, week.isoformat()) not in measured:
                rows = fetch_week(session, source, week)
                _append(MEASURED, rows)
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
    readings = (reading for batch in batches for reading in batch)
    return _file_rows(sites, week, readings)


def fetch_forecasts(session: Session, week: date) -> list[dict]:
    """What was forecast when the week's game started."""
    window = game_starting(week)
    sites = forecast_sites(session, SOURCE_NAMES)
    readings = [*past_rivers(sites, window), *past_rain(sites, window)]
    by_id = {site.id: site for site in session.scalars(select(Site))}
    return _file_rows(by_id, week, readings)


def forecast_sites(
    session: Session, sources: Sequence[SourceName]
) -> list[ForecastSite]:
    """Active sites that something could be forecast for, with their positions."""
    rows = session.execute(
        select(
            Site.id,
            Site.source,
            Site.source_id,
            Site.site_type,
            func.ST_X(Site.geom),
            func.ST_Y(Site.geom),
        ).where(
            Site.is_active,
            Site.source.in_(sources),
            Site.site_type != SiteType.GROUNDWATER_WELL,
        )
    )
    return [ForecastSite(*row) for row in rows]


def refresh_forecasts(session: Session) -> int:
    """Save the newest forecasts for the next game.

    Once a game starts its forecast stays as it was, so it can be held against what
    happened. A database that missed the start gets one for the rest of the game.
    """
    week = upcoming_week()
    window = game_starting(week)
    started = datetime.now(UTC) >= window.start
    if started and session.scalar(select(exists().where(SiteForecast.week == week))):
        return 0
    sites = forecast_sites(session, list(SourceName))
    by_id = {site.id: site for site in sites}
    rows = [
        {
            "site_id": site_id,
            "week": week,
            **asdict(summary.readings),
            "slots": summary.slots,
        }
        for site_id, found in _by_site([*live_rivers(sites), *live_rain(sites, window)])
        if (summary := summarize(by_id[site_id].site_type, found, window))
    ]
    if rows:
        statement = insert(SiteForecast)
        columns = (*VALUE_COLUMNS, "slots")
        session.execute(
            statement.on_conflict_do_update(
                index_elements=[SiteForecast.site_id, SiteForecast.week],
                set_={column: statement.excluded[column] for column in columns},
            ),
            rows,
        )
        session.commit()
    logger.info("forecasts: week of %s, %d sites", week, len(rows))
    return len(rows)


def _by_site(readings: Iterable[Reading]) -> list[tuple[int, list[Reading]]]:
    by_site: dict[int, list[Reading]] = {}
    for reading in readings:
        by_site.setdefault(reading.site_id, []).append(reading)
    return sorted(by_site.items())


def _file_rows(
    sites: dict[int, Site], week: date, readings: Iterable[Reading]
) -> list[dict]:
    rows = []
    for site_id, found in _by_site(readings):
        site = sites[site_id]
        summary = summarize(site.site_type, found, game_starting(week))
        if summary:
            values = asdict(summary.readings)
            rows.append(
                {
                    "week": week.isoformat(),
                    "source": site.source.value,
                    "source_id": site.source_id,
                    "site_type": site.site_type.value,
                    **{column: round(value, 4) for column, value in values.items()},
                    "slots": _format_slots(summary.slots),
                }
            )
    return rows


def _format_slots(slots: list[float | None]) -> str:
    return "|".join(
        "" if slot is None else str(round(slot, 4)).removesuffix(".0") for slot in slots
    )


def _parse_slots(text: str) -> list[float | None]:
    return [float(slot) if slot else None for slot in text.split("|")]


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
