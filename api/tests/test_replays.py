from datetime import UTC, date, datetime, timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app import history
from app.auth import User, current_user
from app.history import summarize
from app.main import app
from app.models import Site, SiteType, SiteWeek, SourceName
from app.scoring import GameReadings, game_starting
from app.sources.base import Reading

MONDAY = date(2020, 6, 1)
URL = "/api/v1/replays"


def test_summarize_keeps_only_readings_from_the_game() -> None:
    window = game_starting(MONDAY)
    hour = timedelta(hours=1)
    readings = [
        Reading(1, window.start + 2 * hour, 5.0),
        Reading(1, window.start + hour, 4.0),
        Reading(1, window.start + 3 * hour, 3.0),
        Reading(1, window.start, 9.0),
        Reading(1, window.end + hour, 9.0),
        Reading(2, window.end + hour, 9.0),
    ]
    expected = GameReadings(first=4.0, lowest=3.0, highest=5.0, total=12.0)
    assert summarize(readings, window) == {1: expected}


class Season:
    """Three loaded weeks. Streams earn their index, plus 10 in the last week."""

    def __init__(self, session: Session):
        self.session = session
        self.streams = [self.add(SiteType.STREAM_GAUGE, n) for n in range(8)]
        self.wells = [self.add(SiteType.GROUNDWATER_WELL, n) for n in range(4)]
        self.rain = [self.add(SiteType.RAIN_GAUGE, n) for n in range(4)]
        self.quiet = self.add(SiteType.STREAM_GAUGE, 99, weeks=[2])
        session.commit()
        self.lineup = [*self.streams[:6], *self.wells[:3], *self.rain[:3]]

    def add(self, site_type: SiteType, number: int, weeks=(0, 1, 2)) -> int:
        site = Site(
            source=SourceName.USGS,
            source_id=f"test-{number}",
            site_type=site_type,
            name=f"Test {number}",
            geom="SRID=4326;POINT(-106 36)",
            unit="ft",
            url="https://example.org",
        )
        self.session.add(site)
        self.session.flush()
        for week in weeks:
            rise = 0
            if site_type == SiteType.STREAM_GAUGE:
                rise = number + (10 if week == 2 else 0)
            self.session.add(
                SiteWeek(
                    site_id=site.id,
                    week=MONDAY + timedelta(weeks=week),
                    first=100,
                    lowest=100,
                    highest=100 + rise,
                    total=0,
                )
            )
        return site.id


@pytest.fixture
def season(session: Session) -> Season:
    return Season(session)


def start(client: TestClient, site_ids: list[int], week: date | None = None):
    first_week = str(week or MONDAY + timedelta(weeks=1))
    body = {"first_week": first_week, "site_ids": site_ids}
    return client.post(URL, json=body)


def trade(drop: int, add: int) -> dict:
    return {"drop": drop, "add": add}


@pytest.mark.db
def test_a_whole_replay(season: Season, client: TestClient) -> None:
    second_week = MONDAY + timedelta(weeks=1)
    assert client.get(f"{URL}/options").json() == {
        "starts": [
            {"week": str(second_week), "turns": 2},
            {"week": str(second_week + timedelta(weeks=1)), "turns": 1},
        ],
        "lineup": {"stream_gauge": 6, "groundwater_well": 3, "rain_gauge": 3},
        "max_trades": 2,
    }
    pool = client.get(f"{URL}/pool", params={"start": str(second_week)}).json()
    assert {"site_id": season.streams[7], "points": 7.0} in pool
    assert season.quiet not in {site["site_id"] for site in pool}

    response = start(client, season.lineup)
    assert response.status_code == 201
    replay = response.json()
    assert (replay["turn"], replay["turns"], replay["points"]) == (1, 2, 15.0)

    trades = [
        trade(season.streams[0], season.streams[6]),
        trade(season.streams[1], season.streams[7]),
    ]
    url = f"{URL}/{replay['id']}"
    body = {"turn": 2, "trades": trades}
    done = client.post(f"{url}/turns", json=body).json()
    assert [turn["points"] for turn in done["history"]] == [15.0, 87.0]
    assert done["points"] == 102.0
    assert client.get(url).json() == done
    assert client.get(URL).json() == [done]

    after = client.post(f"{url}/turns", json={"turn": 3})
    assert after.status_code == 422
    assert after.json()["detail"] == "This replay is finished"


@pytest.mark.db
def test_trading_is_optional(season: Season, client: TestClient) -> None:
    replay = start(client, season.lineup).json()
    url = f"{URL}/{replay['id']}/turns"
    played = client.post(url, json={"turn": 2}).json()
    assert played["turn"] == 2
    assert played["history"][0]["points"] + 60 == played["history"][1]["points"]


@pytest.mark.db
def test_bad_lineups_are_refused(season: Season, client: TestClient) -> None:
    streams, wells, rain = season.streams, season.wells, season.rain
    for site_ids in (
        [],
        season.lineup[:-1],
        [*streams[:7], *wells[:2], *rain[:3]],
        [*season.lineup, season.lineup[0]],
        [season.quiet, *streams[:5], *wells[:3], *rain[:3]],
    ):
        assert start(client, site_ids).status_code == 422
    assert start(client, season.lineup, week=MONDAY).status_code == 422
    assert client.get(URL).json() == []


@pytest.mark.db
def test_bad_trades_are_refused(season: Season, client: TestClient) -> None:
    replay = start(client, season.lineup).json()
    url = f"{URL}/{replay['id']}/turns"
    streams = season.streams
    for trades in (
        [
            trade(streams[0], streams[6]),
            trade(streams[1], streams[7]),
            trade(season.wells[0], season.wells[3]),
        ],
        [trade(streams[0], season.wells[3])],
        [trade(streams[7], streams[6])],
        [trade(streams[0], streams[1])],
        [trade(streams[0], streams[6]), trade(streams[0], streams[7])],
        [trade(streams[0], streams[6]), trade(streams[1], streams[6])],
        [trade(streams[0], season.quiet)],
    ):
        response = client.post(url, json={"turn": 2, "trades": trades})
        assert response.status_code == 422, trades
    assert client.post(url, json={"turn": 1}).status_code == 422
    assert client.get(f"{URL}/{replay['id']}").json() == replay


@pytest.mark.db
def test_players_see_only_their_own_replays(season: Season, client: TestClient) -> None:
    replay = start(client, season.lineup).json()
    app.dependency_overrides[current_user] = lambda: User("someone-else", "Other")
    url = f"{URL}/{replay['id']}"
    assert client.get(URL).json() == []
    assert client.get(url).status_code == 404
    assert client.get(f"{url}/pool").status_code == 404
    assert client.post(f"{url}/turns", json={"turn": 2}).status_code == 404


@pytest.mark.db
def test_history_goes_through_the_file(
    season: Season, session: Session, tmp_path
) -> None:
    week = date(2020, 7, 6)
    site_id = season.streams[0]
    path = tmp_path / "data" / "history.csv"

    class Past:
        name = SourceName.USGS

        def fetch_history(self, sites, start: datetime, end: datetime):
            assert site_id in {site.id for site in sites}
            assert start.astimezone(UTC).date() == week
            yield [Reading(site_id, start + timedelta(hours=1), 2.0)]
            yield [Reading(site_id, start + timedelta(hours=2), 3.0)]

    rows = history.fetch_week(session, Past(), week)
    unknown = {**rows[0], "source_id": "not-in-the-catalog"}
    history._append(path, [*rows, unknown])

    assert history.load_history(session, path) == 1
    assert history.load_history(session, path) == 0
    row = session.get(SiteWeek, (site_id, week))
    assert (row.first, row.lowest, row.highest, row.total) == (2.0, 2.0, 3.0, 5.0)
