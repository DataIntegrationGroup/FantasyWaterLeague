from datetime import date
from random import Random

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app import hunts
from app.auth import User, current_user
from app.main import app
from app.models import Site, SiteType, SiteWeek, SourceName
from app.wells import WellRecord

URL = "/api/v1/hunts"
WEEK = date(2026, 8, 3)
SOCORRO = hunts.TOWNS["Socorro"]


class World:
    """Gauges down the Pecos, wells and rain gauges around Socorro."""

    def __init__(self, session: Session):
        self.session = session
        self.pecos = [
            self.add(SiteType.STREAM_GAUGE, f"PECOS RIVER NO {n}", -104.4, 35 - n / 2)
            for n in range(4)
        ]
        self.wells = [self.add(SiteType.GROUNDWATER_WELL, f"W{n}") for n in range(8)]
        self.rain = [
            self.add(SiteType.RAIN_GAUGE, f"R{n}", rain=n / 10) for n in range(9)
        ]
        session.commit()

    def add(self, site_type, name, lon=SOCORRO[0], lat=SOCORRO[1], rain=None) -> int:
        site = Site(
            source=SourceName.USGS,
            source_id=name,
            site_type=site_type,
            name=name,
            geom=f"SRID=4326;POINT({lon} {lat})",
            unit="ft",
            url="https://example.org",
        )
        self.session.add(site)
        self.session.flush()
        if rain is not None:
            self.session.add(
                SiteWeek(
                    site_id=site.id,
                    week=WEEK,
                    first=0,
                    lowest=0,
                    highest=rain,
                    total=rain,
                    slots=[None] * 40,
                )
            )
        return site.id


@pytest.fixture
def world(session: Session, monkeypatch: pytest.MonkeyPatch) -> World:
    # W0 is the one with the long record, the deep water and the drop.
    records = {
        ("usgs", f"W{n}"): WellRecord(
            "usgs",
            f"W{n}",
            date(1960 if n == 0 else 2015, 1, 1),
            date(2026, 1, 1),
            10,
            100,
            550 if n == 0 else 90,
        )
        for n in range(8)
    }
    monkeypatch.setattr(hunts, "well_records", lambda: records)
    return World(session)


def clue_of(session: Session, kind: str) -> hunts.Clue:
    for seed in range(50):
        for clue in hunts.make_clues(session, Random(seed)):
            if clue.kind == kind:
                return clue
    raise AssertionError(f"no {kind} clue")


def test_a_hunt_has_five_different_clues(session: Session, world: World):
    for seed in range(20):
        clues = hunts.make_clues(session, Random(seed))
        assert len({clue.text for clue in clues}) == 5
        assert [hunts.area_of(clue) for clue in clues] == [
            None,
            None,
            "Socorro",
            "Socorro",
            "Socorro",
        ]
        for clue in clues:
            assert clue.example in clue.answers
            assert len(clue.answers) <= hunts.MAX_ANSWERS


def test_the_same_seed_makes_the_same_hunt(session: Session, world: World):
    assert hunts.make_clues(session, Random("a")) == hunts.make_clues(
        session, Random("a")
    )


def test_a_hint_circle_holds_an_answer(session: Session, world: World):
    for seed in range(20):
        for clue in hunts.make_clues(session, Random(seed)):
            places = {place.id: place for place in hunts.find_places(session)}
            hunts.TOWNS["center"] = clue.hint["coordinates"]
            miles = hunts.miles_to(places[clue.example], "center")
            del hunts.TOWNS["center"]
            assert miles <= clue.hint["miles"]


def test_river_clues(session: Session, world: World):
    clue = clue_of(session, "river")
    down = "downstream" in clue.text
    assert clue.answers == [world.pecos[-1 if down else 0]]
    other = world.pecos[1]
    assert "There's a gauge farther" in hunts.explain(session, clue, other)
    assert hunts.explain(session, clue, world.rain[0]) == "That's a rain gauge."


@pytest.mark.parametrize(
    "name, river, matches",
    [
        ("PECOS R ABV CANON DEL UTA", "Pecos River", True),
        ("PECOS RIVER NEAR ACME, NM", "Pecos River", True),
        ("RIO GRANDE DEL RANCHO NEAR TALPA, NM", "Rio Grande", False),
        ("RIO GRANDE AT EMBUDO, NM", "Rio Grande", True),
        ("W FORK GILA RIVER", "Gila River", False),
    ],
)
def test_river_names(name: str, river: str, matches: bool):
    place = hunts.Place(1, SiteType.STREAM_GAUGE, name, 0, 0, None)
    assert bool(hunts.on_river([place], hunts._river(river))) == matches


@pytest.mark.parametrize(
    "kind, right, wrong",
    [
        (
            "record",
            "It was measured from 1960 to 2026, which is 66 years.",
            "It was measured from 2015 to 2026, which is 11 years.",
        ),
        ("depth", "The water is 550 feet down.", "The water is 90 feet down."),
        (
            "drop",
            "The water has dropped 450.0 feet since 1960.",
            "The water has risen 10.0 feet since 2015.",
        ),
    ],
)
def test_well_clues(session: Session, world: World, kind: str, right: str, wrong: str):
    clue = clue_of(session, kind)
    assert clue.answers == [world.wells[0]]
    assert hunts.explain(session, clue, world.wells[0]) == right
    assert hunts.explain(session, clue, world.wells[1]) == wrong


def test_top_week_clues(session: Session, world: World):
    clue = clue_of(session, "top_week")
    assert sorted(clue.answers) == world.rain[-3:]
    assert hunts.explain(session, clue, world.rain[1]) == (
        "It caught 0.10 inches of rain that week. The top 3 had 0.60 or more."
    )


def act(client: TestClient, hunt: dict, kind: str, site_id: int | None = None) -> dict:
    clue = len(hunt["clues"]) - 1
    body = {"clue": clue, "kind": kind, "site_id": site_id}
    response = client.post(f"{URL}/{hunt['id']}/moves", json=body)
    assert response.status_code == 200, response.text
    return response.json()


def answer_to(session: Session, hunt: dict, number: int) -> hunts.Clue:
    return hunts.clues_of(session.get(hunts.Hunt, hunt["id"]))[number]


def test_playing_a_hunt(client: TestClient, session: Session, world: World):
    [hunt] = client.get(URL).json()
    assert hunt["week"] is not None
    assert len(hunt["clues"]) == 1
    assert hunt["clues"][0]["points"] == 20
    assert "answers" not in hunt["clues"][0]

    first = answer_to(session, hunt, 0)
    wrong = next(
        place.id
        for place in hunts.find_places(session)
        if place.id not in first.answers
    )
    hunt = act(client, hunt, "guess", wrong)
    # A double click costs nothing more.
    hunt = act(client, hunt, "guess", wrong)
    hunt = act(client, hunt, "hint")
    assert hunt["clues"][0]["points"] == 10
    assert hunt["clues"][0]["hint"]["miles"] == 8
    hunt = act(client, hunt, "guess", first.example)
    assert hunt["clues"][0]["status"] == "solved"
    assert hunt["points"] == 10

    # Giving up shows an answer and earns nothing.
    hunt = act(client, hunt, "reveal")
    assert hunt["clues"][1]["revealed"]["correct"]
    assert hunt["points"] == 10

    for number in range(2, 5):
        hunt = act(client, hunt, "guess", answer_to(session, hunt, number).example)
    assert hunt["finished"]
    assert hunt["points"] == 70

    over = {"clue": 4, "kind": "hint"}
    assert client.post(f"{URL}/{hunt['id']}/moves", json=over).status_code == 422


def test_points_never_go_below_zero(session: Session, world: World):
    clue = hunts.make_clues(session, Random(1))[0]
    wrong = [hunts.HuntMove(kind="guess", site_id=-n) for n in range(1, 8)]
    assert hunts.progress(clue, wrong).points == 0


def test_hunts_of_ones_own(client: TestClient, world: World):
    own = client.post(URL).json()
    assert own["week"] is None
    weekly, listed = client.get(URL).json()
    assert listed["id"] == own["id"]

    app.dependency_overrides[current_user] = lambda: User(sub="other", name="Other")
    assert [hunt["id"] for hunt in client.get(URL).json()] == [weekly["id"]]
    assert client.get(f"{URL}/{own['id']}").status_code == 404


def test_no_sites_means_no_hunt(client: TestClient):
    assert client.get(URL).json() == []
    assert client.post(URL).status_code == 422


def test_looking_up_a_site(client: TestClient, world: World):
    site = client.get(f"{URL}/sites/{world.rain[3]}").json()
    assert site == {"record": None, "weeks": [{"week": "2026-08-03", "change": 0.3}]}
    assert client.get(f"{URL}/sites/0").status_code == 404


def test_the_leaderboard(client: TestClient, session: Session, world: World):
    board = client.get("/api/v1/leaderboard").json()
    assert (board["seasons"], board["hunt"]) == ([], [])

    [hunt] = client.get(URL).json()
    act(client, hunt, "guess", answer_to(session, hunt, 0).example)
    app.dependency_overrides[current_user] = lambda: User(sub="other", name="Other")
    client.post(
        "/api/v1/team", json={"name": "Owls", "color": "plum", "emblem": "bird"}
    )
    act(client, hunt, "hint")

    board = client.get("/api/v1/leaderboard").json()
    first, second = board["hunt"]
    assert (first["rank"], first["points"], first["solved"]) == (1, 20, 1)
    assert first["team"] is None and not first["is_you"]
    assert (second["rank"], second["points"]) == (2, 0)
    assert second["team"]["name"] == "Owls" and second["is_you"]
    # Nobody's login or name gets out.
    assert "Local developer" not in str(board) and "local-developer" not in str(board)
