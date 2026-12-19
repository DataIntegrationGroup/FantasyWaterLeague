from datetime import UTC, date, datetime

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app import wells
from app.models import Site, SiteType, SourceName
from app.routers import sites


def test_every_well_in_the_file_makes_sense():
    records = wells.well_records().values()
    assert records
    for record in records:
        assert record.first_measured <= record.last_measured
        assert record.well_depth is None or record.well_depth > 0


def test_aquifers_are_named_where_usgs_knows_the_code():
    names = {"110ALVM": "Quaternary Alluvium", "112SNTF": "Santa Fe Group"}
    assert wells._aquifer("110ALVM", names) == "Quaternary Alluvium"
    both = wells._aquifer("110ALVM/112SNTF", names)
    assert both == "Quaternary Alluvium and Santa Fe Group"
    assert wells._aquifer("112QTBF/112SNTF", names) == "Santa Fe Group"
    assert wells._aquifer("112QTBF", names) is None
    assert wells._aquifer(None, names) is None


def test_wells_to_watch(
    client: TestClient, session: Session, monkeypatch: pytest.MonkeyPatch
):
    def record(name: str, first: int, measurements: int) -> wells.WellRecord:
        return wells.WellRecord(
            "usgs",
            name,
            date(first, 1, 1),
            date(2026, 1, 1),
            measurements,
            10,
            12.5,
            80,
            "Santa Fe Group",
        )

    records = {
        ("usgs", "new"): record("new", 2010, 40),
        ("usgs", "old"): record("old", 1984, 400),
        ("usgs", "few"): record("few", 1960, 3),
    }
    monkeypatch.setattr(sites, "well_records", lambda: records)
    found = {}
    for name in ("new", "old", "few", "unknown"):
        site = Site(
            source=SourceName.USGS,
            source_id=name,
            site_type=SiteType.GROUNDWATER_WELL,
            name=name,
            geom="SRID=4326;POINT(-106 34)",
            unit="ft",
            url="https://example.org",
        )
        session.add(site)
        session.flush()
        found[name] = site.id

    listed = client.get("/api/v1/sites/wells").json()
    assert [well["site_id"] for well in listed] == [found["old"], found["new"]]
    assert listed[0]["drop"] == 2.5

    monkeypatch.setattr(
        sites.weaver,
        "fetch_levels",
        lambda site: [(datetime(1984, 1, 1, tzinfo=UTC), 10.0)],
    )
    history = client.get(f"/api/v1/sites/{found['old']}/history").json()
    assert history["well_depth"] == 80
    assert history["aquifer"] == "Santa Fe Group"
    assert [level["depth"] for level in history["levels"]] == [10.0]
    unknown = client.get(f"/api/v1/sites/{found['unknown']}/history").json()
    assert unknown["well_depth"] is None
