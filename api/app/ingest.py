"""Pull sites and observations from every source.

    python -m app.ingest                      one pass over every source
    python -m app.ingest --every 60           keep going, once an hour
    python -m app.ingest --source usgs --days 14    backfill one source

The site catalog refreshes once a day; readings refresh on every pass, and
forecasts every three hours.
"""

import argparse
import logging
import time
from collections.abc import Callable, Iterable, Iterator
from contextlib import contextmanager
from datetime import UTC, datetime, timedelta

from sqlalchemy import func, select, text, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session, sessionmaker

from app.areas import refresh_maps
from app.db import get_engine
from app.exports import export_all
from app.history import load_history, refresh_forecasts
from app.models import IngestionRun, RunKind, RunStatus, Site, SourceName
from app.observability import get_posthog, report
from app.sources import SOURCES
from app.sources.base import Reading, SiteRecord, SiteRef, Source, SourceError

logger = logging.getLogger(__name__)

SITE_REFRESH = timedelta(days=1)
FORECAST_SECONDS = 3 * 60 * 60

UPSERT_OBSERVATIONS = text("""
    INSERT INTO observation (site_id, observed_at, value, qualifier)
    SELECT * FROM unnest(
        CAST(:site_ids AS integer[]),
        CAST(:times AS timestamptz[]),
        CAST(:values AS double precision[]),
        CAST(:qualifiers AS varchar[])
    )
    ON CONFLICT (site_id, observed_at) DO UPDATE
    SET value = excluded.value, qualifier = excluded.qualifier
    WHERE (observation.value, observation.qualifier)
        IS DISTINCT FROM (excluded.value, excluded.qualifier)
    """)


def sync_sites(session: Session, source: Source) -> int:
    """Add and update the source's sites, and retire the ones it stopped listing."""
    return _record(
        session, source, RunKind.SITES, lambda _: _sync_sites(session, source)
    )


def pull_observations(
    session: Session, source: Source, lookback: timedelta | None = None
) -> int:
    """Save new and changed readings since the last good pull, or over `lookback`."""

    def work(run: IngestionRun) -> int:
        since = _pull_start(session, source, run.started_at, lookback)
        sites = [
            SiteRef(site.id, site.source_id, site.site_type, site.series_id)
            for site in session.scalars(
                select(Site).where(Site.source == source.name, Site.is_active)
            )
        ]
        for batch in source.fetch_readings(sites, since):
            run.row_count += save_readings(session, batch)
            session.commit()
        return run.row_count

    return _record(session, source, RunKind.OBSERVATIONS, work)


def save_readings(session: Session, readings: Iterable[Reading]) -> int:
    """Upsert a batch. Returns how many rows were new or changed."""
    # Postgres refuses to update one row twice in a statement; the last reading wins.
    unique = {(reading.site_id, reading.observed_at): reading for reading in readings}
    if not unique:
        return 0
    rows = list(unique.values())
    result = session.execute(
        UPSERT_OBSERVATIONS,
        {
            "site_ids": [row.site_id for row in rows],
            "times": [row.observed_at for row in rows],
            # Some sources send whole numbers as integers. An array is one or the other.
            "values": [float(row.value) for row in rows],
            "qualifiers": [row.qualifier for row in rows],
        },
    )
    return result.rowcount


def run_source(
    session: Session,
    source: Source,
    lookback: timedelta | None = None,
    refresh_sites: bool = False,
) -> bool:
    """One pass over one source. Returns False if any part of it failed."""
    try:
        if refresh_sites or _sites_are_due(session, source):
            sync_sites(session, source)
        pull_observations(session, source, lookback)
    except Exception as error:
        # Logged with its traceback, recorded on the run, and sent to PostHog. The
        # other sources still get their turn.
        logger.exception("%s: ingestion failed", source.name)
        report(error)
        return False
    return True


def _sync_sites(session: Session, source: Source) -> int:
    records = source.fetch_sites()
    if not records:
        # More likely an upstream problem than every site closing at once.
        raise SourceError("the source listed no sites")
    statement = insert(Site).values([_site_row(source, record) for record in records])
    statement = statement.on_conflict_do_update(
        index_elements=[Site.source, Site.source_id, Site.site_type],
        set_={
            **{
                column: statement.excluded[column]
                for column in (
                    "series_id",
                    "measured_since",
                    "name",
                    "geom",
                    "unit",
                    "url",
                    "is_active",
                )
            },
            "updated_at": func.now(),
        },
    )
    listed = session.scalars(statement.returning(Site.id)).all()
    session.execute(
        update(Site)
        .where(Site.source == source.name, Site.is_active, Site.id.not_in(listed))
        .values(is_active=False)
        .execution_options(synchronize_session=False)
    )
    return len(listed)


def _site_row(source: Source, record: SiteRecord) -> dict:
    return {
        "source": source.name,
        "source_id": record.source_id,
        "series_id": record.series_id,
        "measured_since": record.measured_since,
        "site_type": record.site_type,
        "name": record.name,
        "geom": f"SRID=4326;POINT({record.longitude} {record.latitude})",
        "unit": record.unit,
        "url": record.url,
        "is_active": True,
    }


def _record(
    session: Session,
    source: Source,
    kind: RunKind,
    work: Callable[[IngestionRun], int],
) -> int:
    """Run `work` and keep a row saying how it went."""
    run = IngestionRun(
        source=source.name,
        kind=kind,
        status=RunStatus.RUNNING,
        started_at=datetime.now(UTC),
        row_count=0,
    )
    session.add(run)
    session.commit()
    try:
        run.row_count = work(run)
    except Exception as error:
        session.rollback()
        run.status = RunStatus.FAILED
        run.error = f"{type(error).__name__}: {error}"[:1000]
        raise
    else:
        run.status = RunStatus.SUCCEEDED
    finally:
        run.finished_at = datetime.now(UTC)
        session.commit()
    logger.info("%s: %s, %d rows", source.name, kind, run.row_count)
    return run.row_count


def _last_success(session: Session, source: Source, kind: RunKind) -> datetime | None:
    return session.scalar(
        select(func.max(IngestionRun.started_at)).where(
            IngestionRun.source == source.name,
            IngestionRun.kind == kind,
            IngestionRun.status == RunStatus.SUCCEEDED,
        )
    )


def _sites_are_due(session: Session, source: Source) -> bool:
    last = _last_success(session, source, RunKind.SITES)
    return last is None or datetime.now(UTC) - last >= SITE_REFRESH


def _pull_start(
    session: Session, source: Source, now: datetime, lookback: timedelta | None
) -> datetime:
    if lookback is not None:
        return now - lookback
    last = _last_success(session, source, RunKind.OBSERVATIONS)
    if last is None:
        return now - source.initial_lookback
    return last - source.overlap


@contextmanager
def _source_lock(name: SourceName) -> Iterator[bool]:
    """Keep a manual pull and the hourly worker off the same source at once."""
    with get_engine().connect() as connection:
        key = func.hashtext(f"ingest:{name}")
        held = connection.scalar(select(func.pg_try_advisory_lock(key)))
        # End the transaction; the lock belongs to the connection, not to it.
        connection.commit()
        try:
            yield held
        finally:
            if held:
                connection.execute(select(func.pg_advisory_unlock(key)))
                connection.commit()


def run_pass(
    names: list[SourceName], lookback: timedelta | None, refresh_sites: bool
) -> bool:
    factory = sessionmaker(bind=get_engine(), expire_on_commit=False)
    succeeded = True
    for name in names:
        with _source_lock(name) as held:
            if not held:
                logger.warning("%s: another pull is running, skipped", name)
                succeeded = False
                continue
            with factory() as session:
                source = SOURCES[name]()
                succeeded &= run_source(session, source, lookback, refresh_sites)
    return succeeded


def main() -> int:
    parser = argparse.ArgumentParser(prog="python -m app.ingest", description=__doc__)
    parser.formatter_class = argparse.RawDescriptionHelpFormatter
    parser.add_argument(
        "--source",
        action="append",
        type=SourceName,
        choices=list(SourceName),
        help="pull only this source; repeat for more than one",
    )
    parser.add_argument(
        "--days", type=float, help="pull this many days instead of since the last pull"
    )
    parser.add_argument(
        "--refresh-sites", action="store_true", help="refresh the site catalog now"
    )
    parser.add_argument(
        "--every", type=float, metavar="MINUTES", help="repeat until stopped"
    )
    args = parser.parse_args()

    logging.basicConfig(
        level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s"
    )
    # httpx logs every request URL at INFO.
    logging.getLogger("httpx").setLevel(logging.WARNING)
    get_posthog()  # Starts watching for uncaught errors.

    names = args.source or list(SourceName)
    lookback = timedelta(days=args.days) if args.days else None
    forecast_at: float | None = None
    while True:
        started = time.monotonic()
        try:
            succeeded = run_pass(names, lookback, args.refresh_sites)
            with Session(get_engine()) as session:
                load_history(session)
                try:
                    refresh_maps(session)
                except SourceError as error:
                    # The game doesn't need them.
                    logger.exception("maps: refresh failed")
                    session.rollback()
                    report(error)
                if forecast_at is None or started - forecast_at >= FORECAST_SECONDS:
                    refresh_forecasts(session)
                    forecast_at = started
                export_all(session)
        except Exception as error:
            # The database went away. The next pass tries again.
            if not args.every:
                raise
            logger.exception("ingestion pass failed")
            report(error)
            succeeded = False
        if not args.every:
            return 0 if succeeded else 1
        time.sleep(max(0.0, args.every * 60 - (time.monotonic() - started)))


if __name__ == "__main__":
    raise SystemExit(main())
