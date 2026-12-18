from collections.abc import Iterator, Sequence
from datetime import UTC, datetime, timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from app.ingest import pull_observations, run_source, save_readings, sync_sites
from app.models import (
    IngestionRun,
    Observation,
    RunKind,
    RunStatus,
    Site,
    SiteType,
    SourceName,
)
from app.sources.base import Reading, SiteRecord, SiteRef, SourceError

pytestmark = pytest.mark.db

NOON = datetime(2026, 12, 17, 12, tzinfo=UTC)


def record(source_id: str, name: str = "Site") -> SiteRecord:
    return SiteRecord(
        source_id=source_id,
        site_type=SiteType.STREAM_GAUGE,
        name=name,
        longitude=-105.96,
        latitude=36.21,
        unit="ft",
        url="https://example.org",
    )


class FakeSource:
    name = SourceName.USGS
    initial_lookback = timedelta(days=7)
    overlap = timedelta(hours=6)

    def __init__(self, records: list[SiteRecord]):
        self.records = records
        self.values: list[float] = []
        self.fail = False
        self.since: datetime | None = None

    def fetch_sites(self) -> list[SiteRecord]:
        return self.records

    def fetch_readings(
        self, sites: Sequence[SiteRef], since: datetime
    ) -> Iterator[list[Reading]]:
        self.since = since
        yield [
            Reading(site.id, NOON + timedelta(hours=hour), value)
            for site in sites
            for hour, value in enumerate(self.values)
        ]
        if self.fail:
            raise SourceError("upstream broke")


@pytest.fixture
def source(session: Session) -> FakeSource:
    # Start from nothing, even on a database that already holds real data. The
    # session fixture rolls this back.
    session.execute(delete(Observation))
    session.execute(delete(Site))
    session.execute(delete(IngestionRun))
    session.commit()
    return FakeSource([record("A", "Alpha"), record("B", "Beta")])


def sites(session: Session) -> dict[str, Site]:
    session.expire_all()
    return {site.source_id: site for site in session.scalars(select(Site))}


def test_sync_updates_in_place_and_retires_missing_sites(
    session: Session, source: FakeSource
) -> None:
    assert sync_sites(session, source) == 2
    before = sites(session)["A"].id

    source.records = [record("A", "Alpha, renamed")]
    assert sync_sites(session, source) == 1
    after = sites(session)
    assert (after["A"].id, after["A"].name) == (before, "Alpha, renamed")
    assert not after["B"].is_active

    source.records = [record("A"), record("B")]
    sync_sites(session, source)
    assert sites(session)["B"].is_active


def test_sync_leaves_other_sources_alone(session: Session, source: FakeSource) -> None:
    sync_sites(session, source)
    other = FakeSource([record("C")])
    other.name = SourceName.OCOTILLO
    sync_sites(session, other)
    assert all(site.is_active for site in sites(session).values())


def test_an_empty_listing_does_not_retire_every_site(
    session: Session, source: FakeSource
) -> None:
    sync_sites(session, source)
    source.records = []
    with pytest.raises(SourceError):
        sync_sites(session, source)
    assert all(site.is_active for site in sites(session).values())


def test_save_readings_counts_only_changes(
    session: Session, source: FakeSource
) -> None:
    sync_sites(session, source)
    site_id = sites(session)["A"].id
    one, two = Reading(site_id, NOON, 1.0), Reading(site_id, NOON, 2.0, "ICE")
    assert save_readings(session, [one]) == 1
    assert save_readings(session, [one]) == 0
    # Two readings for one time in a batch: the last one wins.
    assert save_readings(session, [one, two]) == 1
    saved = session.scalars(select(Observation)).one()
    assert (saved.value, saved.qualifier) == (2.0, "ICE")


def test_pulls_start_from_the_last_good_one(
    session: Session, source: FakeSource
) -> None:
    def start_of(kind: RunKind = RunKind.OBSERVATIONS) -> datetime:
        return session.scalars(
            select(IngestionRun.started_at)
            .where(IngestionRun.kind == kind)
            .order_by(IngestionRun.id.desc())
        ).first()

    sync_sites(session, source)
    source.values = [3.32]
    pull_observations(session, source)
    first = start_of()
    assert source.since == first - source.initial_lookback

    source.fail = True
    with pytest.raises(SourceError):
        pull_observations(session, source)
    assert source.since == first - source.overlap

    source.fail = False
    pull_observations(session, source)
    # The failed pull did not move the starting point.
    assert source.since == first - source.overlap

    pull_observations(session, source, lookback=timedelta(days=30))
    assert source.since == start_of() - timedelta(days=30)


def test_a_failed_pull_keeps_what_it_saved_and_records_why(
    session: Session, source: FakeSource
) -> None:
    source.values, source.fail = [3.32, 3.35], True
    assert run_source(session, source) is False
    assert len(session.scalars(select(Observation)).all()) == 4
    run = session.scalars(
        select(IngestionRun).where(IngestionRun.kind == RunKind.OBSERVATIONS)
    ).one()
    assert (run.status, run.row_count) == (RunStatus.FAILED, 4)
    assert run.error == "SourceError: upstream broke"


def test_api_serves_sites_and_readings(
    session: Session, source: FakeSource, client: TestClient
) -> None:
    source.values = [3.32, 3.35]
    assert run_source(session, source)
    source.records = [record("A", "Alpha")]
    sync_sites(session, source)

    collection = client.get("/api/v1/sites").json()
    (feature,) = collection["features"]
    assert collection["type"] == "FeatureCollection"
    assert feature["geometry"] == {"type": "Point", "coordinates": [-105.96, 36.21]}
    assert feature["properties"]["name"] == "Alpha"
    assert feature["properties"]["latest_value"] == 3.35
    assert feature["properties"]["latest_at"] == "2026-12-17T13:00:00Z"

    everything = client.get("/api/v1/sites", params={"include_inactive": True}).json()
    assert len(everything["features"]) == 2
    none = client.get("/api/v1/sites", params={"site_type": "rain_gauge"}).json()
    assert none["features"] == []

    url = f"/api/v1/sites/{feature['id']}"
    assert client.get(url).json() == feature
    window = {"start": "2026-12-17T00:00:00Z", "end": "2026-12-17T12:30:00Z"}
    readings = client.get(f"{url}/observations", params=window).json()
    assert readings == [
        {"observed_at": "2026-12-17T12:00:00Z", "value": 3.32, "qualifier": None}
    ]

    status = client.get("/api/v1/ingestion/status").json()
    assert {(run["kind"], run["status"]) for run in status} == {
        ("sites", "succeeded"),
        ("observations", "succeeded"),
    }


def test_api_unknown_site_is_404(client: TestClient) -> None:
    assert client.get("/api/v1/sites/0").status_code == 404
    assert client.get("/api/v1/sites/0/observations").status_code == 404
