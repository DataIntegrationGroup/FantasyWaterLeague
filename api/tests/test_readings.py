"""Readings over OGC API - Environmental Data Retrieval."""

from collections.abc import Iterator
from contextlib import nullcontext
from datetime import UTC, date, datetime

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app import readings
from app.main import app
from app.models import Observation, Site, SiteType, SourceName

RESERVOIRS = "/ogcapi/collections/reservoirs"
LAKE = "usbr-323-reservoir"


@pytest.fixture
def lakes(session: Session, monkeypatch: pytest.MonkeyPatch) -> Iterator[TestClient]:
    for source_id, name, lon, lat in (
        ("323", "Elephant Butte Reservoir", -107.2, 33.2),
        ("423", "Navajo Reservoir", -107.5, 36.9),
    ):
        site = Site(
            source=SourceName.USBR,
            source_id=source_id,
            site_type=SiteType.RESERVOIR,
            name=name,
            geom=f"SRID=4326;POINT({lon} {lat})",
            unit="acre-ft",
            url="https://example.org",
            measured_since=date(1915, 3, 21),
            is_active=True,
        )
        session.add(site)
        session.flush()
        session.add_all(
            Observation(
                site_id=site.id,
                observed_at=datetime(2026, 12, day, 7, tzinfo=UTC),
                value=400_000 + day,
            )
            for day in (1, 2, 3)
        )
    session.flush()
    monkeypatch.setattr(readings, "Session", lambda engine: nullcontext(session))
    monkeypatch.setattr(readings, "get_engine", lambda: None)
    yield TestClient(app)


def test_collection(lakes: TestClient) -> None:
    found = lakes.get(RESERVOIRS).json()
    assert set(found["data_queries"]) >= {"locations", "cube", "area"}
    assert "storage" in found["parameter_names"]


def test_locations(lakes: TestClient) -> None:
    found = lakes.get(f"{RESERVOIRS}/locations").json()
    assert [one["id"] for one in found["features"]] == [LAKE, "usbr-423-reservoir"]


@pytest.mark.parametrize(
    ("when", "values"),
    [
        (None, [400_001, 400_002, 400_003]),
        ("2026-12-02/..", [400_002, 400_003]),
        ("../2026-12-02", [400_001, 400_002]),
        ("2026-12-02", [400_002]),
    ],
)
def test_one_place(lakes: TestClient, when: str | None, values: list[int]) -> None:
    params = {"datetime": when} if when else {}
    found = lakes.get(f"{RESERVOIRS}/locations/{LAKE}", params=params).json()
    assert found["ranges"]["storage"]["values"] == values
    assert len(found["domain"]["axes"]["t"]["values"]) == len(values)


def test_places_in_a_shape(lakes: TestClient) -> None:
    box = lakes.get(f"{RESERVOIRS}/cube", params={"bbox": "-108,36,-107,37"}).json()
    assert [one["id"] for one in box["coverages"]] == ["usbr-423-reservoir"]
    shape = "POLYGON((-108 33,-107 33,-107 34,-108 34,-108 33))"
    area = lakes.get(f"{RESERVOIRS}/area", params={"coords": shape}).json()
    assert [one["id"] for one in area["coverages"]] == [LAKE]


def test_refuses_what_it_cannot_do(
    lakes: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    place = f"{RESERVOIRS}/locations/{LAKE}"
    assert lakes.get(f"{RESERVOIRS}/locations/nope").status_code == 404
    assert lakes.get(place, params={"datetime": "soon"}).status_code == 400
    monkeypatch.setattr(readings, "MAX_READINGS", 2)
    assert lakes.get(place).status_code == 400
