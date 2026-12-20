"""Basins, aquifers and drought maps, and the sites in them."""

import json
from datetime import date

import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app import areas, exports, records
from app.models import AreaKind, Site, SiteType, SourceName

WEEK = date(2026, 12, 15)


def square(west: float, south: float, size: float) -> dict:
    east, north = west + size, south + size
    ring = [[west, south], [east, south], [east, north], [west, north], [west, south]]
    return {"type": "Polygon", "coordinates": [ring]}


def feature(shape: dict, **properties) -> dict:
    return {"type": "Feature", "geometry": shape, "properties": properties}


def agencies(request: httpx.Request) -> httpx.Response:
    path = request.url.path
    if "Surface_Water" in path:
        # One basin in two pieces.
        found = [
            feature(square(-106, 35, 1), BSN_LBL="Pecos"),
            feature(square(-105, 35, 1), BSN_LBL="Pecos "),
        ]
    elif "Groundwater" in path:
        found = [feature(square(-104, 33, 1), Basin="Roswell")]
    elif "Aquifers" in path:
        found = [feature(square(-106, 35, 2), Code_descr="Sand, and gravel")]
    else:
        assert path.endswith(f"usdm_{WEEK:%Y%m%d}.json")
        found = [
            feature(square(-110, 30, 10), DM=0),
            feature(square(-105.5, 35, 1), DM=2),
            # Far from New Mexico.
            feature(square(-90, 40, 1), DM=4),
        ]
    return httpx.Response(200, json={"features": found})


@pytest.fixture
def site(session: Session, monkeypatch: pytest.MonkeyPatch) -> Site:
    monkeypatch.setattr(areas, "FIRST_MAP", WEEK)
    site = Site(
        source=SourceName.USGS,
        source_id="USGS-1",
        site_type=SiteType.STREAM_GAUGE,
        name="PECOS R NR PECOS, NM",
        geom="SRID=4326;POINT(-105.2 35.5)",
        unit="ft",
        url="https://example.org",
        is_active=True,
    )
    session.add(site)
    session.commit()
    # As if it were the Thursday the map came out.
    monkeypatch.setattr(areas, "datetime", Thursday)
    areas.refresh_maps(session, httpx.Client(transport=httpx.MockTransport(agencies)))
    return site


class Thursday(areas.datetime):
    @classmethod
    def now(cls, tz=None):
        return cls(2026, 12, 17, 18, tzinfo=tz)


def test_what_a_site_is_in(session: Session, site: Site) -> None:
    assert areas.site_areas(session) == {
        site.id: {
            AreaKind.RIVER_BASIN: "Pecos",
            AreaKind.AQUIFER: "Sand, and gravel",
        }
    }
    assert areas.drought_weeks(session) == [WEEK]
    # The worst level there counts, and the far one was left out.
    assert areas.site_drought(session, WEEK) == {site.id: 2}


def test_drought_over_http(client: TestClient, site: Site) -> None:
    found = client.get("/api/v1/drought").json()
    assert found["week"] == "2026-12-15"
    assert [one["properties"]["level"] for one in found["features"]] == [0, 2]
    assert found["features"][1]["properties"]["name"] == "Severe drought"
    assert client.get("/api/v1/drought?week=2026-12-08").status_code == 404


def test_a_site_record_says_where_it_is(session: Session, site: Site) -> None:
    (record,) = records.load_sites(session)
    about = record["properties"]
    assert about["river_basin"] == "Pecos"
    assert about["aquifer"] == "Sand, and gravel"
    assert about["drought"] == "Severe drought"
    assert "groundwater_basin" not in about or about["groundwater_basin"] is None


def test_area_records(session: Session, site: Site) -> None:
    found = {
        one["properties"]["title"]: one for one in records.load_area_records(session)
    }
    assert {name: one["properties"]["sites"] for name, one in found.items()} == {
        "Pecos": 1,
        "Roswell": 0,
        "Sand, and gravel": 1,
    }
    assert found["Pecos"]["geometry"]["type"] in ("Polygon", "MultiPolygon")


def test_drought_files(session: Session, site: Site) -> None:
    (export,) = exports.drought(session)
    assert export.id == "drought-2026-12-15"
    assert [(row["level"], row["drought"]) for row in export.rows] == [
        (2, "Severe drought")
    ]
    table = exports.pq.read_table(exports.io.BytesIO(export.shapes))
    assert table["level"].to_pylist() == [0, 2]
    geo = json.loads(table.schema.metadata[b"geo"])
    assert geo["columns"]["geometry"]["geometry_types"] == ["MultiPolygon"]


def test_asks_for_each_map_once(session: Session, site: Site) -> None:
    def down(request: httpx.Request) -> httpx.Response:
        raise AssertionError("asked again for a map it has")

    areas.refresh_maps(session, httpx.Client(transport=httpx.MockTransport(down)))
