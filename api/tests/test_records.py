"""The catalog, through pygeoapi, as anyone would ask for it."""

from collections.abc import Iterator
from datetime import date

import httpx
import pytest
from fastapi.testclient import TestClient

from app import records
from app.main import app
from app.models import Site, SiteType, SourceName
from app.names import readable_name

ITEMS = "/ogcapi/collections/{}/items"
GAME = {
    "id": "game-2026-07-06",
    "collection": "games",
    "geometry": {
        "type": "Polygon",
        "coordinates": [[[-109, 32], [-103, 32], [-103, 37], [-109, 37], [-109, 32]]],
    },
    "properties": {
        "title": "Week of July 6, 2026",
        "start_datetime": "2026-07-06T23:00:00Z",
        "end_datetime": "2026-07-11T23:00:00Z",
        "table:row_count": 814,
    },
    "assets": {
        "geoparquet": {
            "href": "https://files.test/game.parquet",
            "title": "GeoParquet",
            "type": "application/vnd.apache.parquet",
        }
    },
    "links": [{"rel": "self", "href": "https://stac.test/items/game-2026-07-06"}],
}


def site(source_id: str, name: str, lon: float, lat: float, **more) -> Site:
    return Site(
        **{
            "source": SourceName.USGS,
            "source_id": source_id,
            "site_type": SiteType.STREAM_GAUGE,
            "name": name,
            "geom": f"SRID=4326;POINT({lon} {lat})",
            "unit": "ft",
            "url": "https://example.org",
            "is_active": True,
            **more,
        }
    )


@pytest.fixture
def catalog(session, monkeypatch) -> Iterator[TestClient]:
    session.add_all(
        [
            site(
                "USGS-1",
                "PECOS R ABV SANTA ROSA, NM",
                -104.7,
                34.95,
                measured_since=date(2007, 10, 1),
            ),
            site("USGS-2", "RIO PUEBLO DE TAOS, NM", -105.6, 36.4),
            site("USGS-3", "GONE, NM", -105.6, 36.4, is_active=False),
            site(
                "NM-1",
                "Taos 1.2 N",
                -105.57,
                36.42,
                source=SourceName.COCORAHS,
                site_type=SiteType.RAIN_GAUGE,
                unit="in",
            ),
        ]
    )
    session.flush()
    monkeypatch.setattr(
        records,
        "_load_sites",
        lambda: records.add_files(records.load_sites(session)),
    )
    monkeypatch.setattr(
        records, "load_site_files", lambda: {PECOS: records._file_links(GAME)}
    )
    monkeypatch.setattr(records, "load_files", lambda: [records.file_record(GAME)])
    records.forget()
    yield TestClient(app)
    records.forget()


def found(catalog: TestClient, collection: str = "sites", **params) -> set[str]:
    response = catalog.get(ITEMS.format(collection), params=params)
    assert response.status_code == 200, response.text
    page = response.json()
    assert page["numberMatched"] == len(page["features"])
    return {record["id"] for record in page["features"]}


PECOS = "usgs-USGS-1-stream_gauge"
PUEBLO = "usgs-USGS-2-stream_gauge"
RAIN = "cocorahs-NM-1-rain_gauge"


@pytest.mark.parametrize(
    ("params", "expected"),
    [
        ({}, {PECOS, PUEBLO, RAIN}),
        ({"q": "taos"}, {PUEBLO, RAIN}),
        # Words must be together and in order, and commas mean or.
        ({"q": "pecos river  above"}, {PECOS}),
        ({"q": "above pecos"}, set()),
        ({"q": "pecos,volunteer,NM-1"}, {PECOS, RAIN}),
        ({"q": "taos", "type": "stream_gauge"}, {PUEBLO}),
        ({"type": "rain_gauge,stream_gauge"}, {PECOS, PUEBLO, RAIN}),
        ({"ids": f"{PECOS},{RAIN}"}, {PECOS, RAIN}),
        ({"externalIds": "usgs:USGS-1"}, {PECOS}),
        ({"externalIds": "cocorahs:USGS-1,NM-1"}, {RAIN}),
        ({"provider": "CoCoRaHS"}, {RAIN}),
        ({"bbox": "-105,34,-104,35"}, {PECOS}),
        # Without a known start, a site can't match a time.
        ({"datetime": "2007-10-01"}, {PECOS}),
        ({"datetime": "../2007-09-30"}, set()),
        ({"datetime": "2020-01-01T00:00:00Z/.."}, {PECOS}),
    ],
)
def test_search(catalog, params, expected) -> None:
    assert found(catalog, **params) == expected


def test_site_record(catalog) -> None:
    record = catalog.get(f"{ITEMS.format('sites')}/{PECOS}").json()
    about = record["properties"]
    assert about["title"] == "Pecos River above Santa Rosa"
    assert "Pecos River" in about["keywords"]
    assert "Santa Rosa, New Mexico" in about["description"]
    assert about["provider"] == "U.S. Geological Survey"
    assert about["parameter"] == "Gage height"
    assert record["time"] == {"interval": ["2007-10-01", ".."]}
    links = {link["rel"]: link["href"] for link in record["links"]}
    assert links["about"] == "https://example.org"
    assert links["enclosure"] == "https://files.test/game.parquet"


def test_pages_and_order(catalog) -> None:
    params = {"limit": 1, "offset": 1, "sortby": "-title"}
    page = catalog.get(ITEMS.format("sites"), params=params).json()
    assert page["numberMatched"] == 3
    assert [record["id"] for record in page["features"]] == [PUEBLO]


def test_games_lead_to_their_files(catalog) -> None:
    (record,) = catalog.get(ITEMS.format("games")).json()["features"]
    assert record["properties"]["type"] == "dataset"
    assert [(link["rel"], link["href"]) for link in record["links"][:2]] == [
        ("describedby", "https://stac.test/items/game-2026-07-06"),
        ("enclosure", "https://files.test/game.parquet"),
    ]
    assert found(catalog, "games", datetime="2026-07-08") == {"game-2026-07-06"}
    assert found(catalog, "games", datetime="2026-08-01/..") == set()
    assert found(catalog, "seasons") == set()


def test_says_so_when_stac_is_down(catalog, monkeypatch) -> None:
    def fail() -> list:
        raise httpx.ConnectError("down")

    monkeypatch.setattr(records, "load_files", fail)
    monkeypatch.setattr(records, "load_site_files", fail)
    assert catalog.get(ITEMS.format("games")).status_code == 500
    assert found(catalog, q="pecos") == {PECOS}


def test_refuses_what_it_cannot_do(catalog) -> None:
    assert catalog.get(f"{ITEMS.format('sites')}/nope").status_code == 404
    params = {"filter": "type='rain_gauge'"}
    assert catalog.get(ITEMS.format("sites"), params=params).status_code == 400
    assert catalog.get(ITEMS.format("sites"), params={"f": "csv"}).status_code == 400


def test_web_pages(catalog) -> None:
    for path in ("", "/collections/sites", "/collections/sites/items", "/openapi"):
        response = catalog.get(f"/ogcapi{path}", params={"f": "html"})
        assert response.status_code == 200
        assert "text/html" in response.headers["content-type"]


@pytest.mark.parametrize(
    ("name", "readable"),
    [
        (
            "PECOS R ABV CANON DEL UTA NR COLONIAS, NM",
            "Pecos River above Canon del Uta near Colonias",
        ),
        ("CONCHAS LAKE AT CONCHAS DAM N. MEX.", "Conchas Lake at Conchas Dam"),
        ("MBOWN-36 - 23S.01E.23.244D (LC-3D)", "MBOWN-36 - 23S.01E.23.244D (LC-3D)"),
        ("Corrales 0.8 ESE", "Corrales 0.8 ESE"),
    ],
)
def test_readable_name(name, readable) -> None:
    assert readable_name(name) == readable
