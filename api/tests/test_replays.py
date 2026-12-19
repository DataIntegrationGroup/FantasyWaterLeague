from datetime import UTC, date, datetime, timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app import history, replays
from app.auth import User, current_user
from app.main import app
from app.models import Site, SiteForecast, SiteType, SiteWeek, SourceName
from app.scoring import SLOTS
from app.sources.base import Reading

MONDAY = date(2020, 6, 1)
URL = "/api/v1/replays"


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
                    slots=[100, *[None] * (SLOTS - 2), 100 + rise],
                )
            )
        return site.id

    def forecast(self, site_id: int, week: int, rise: float) -> None:
        self.session.add(
            SiteForecast(
                site_id=site_id,
                week=MONDAY + timedelta(weeks=week),
                first=100,
                lowest=100,
                highest=100 + rise,
                total=0,
                slots=[100 + rise] * SLOTS,
            )
        )
        self.session.commit()


@pytest.fixture
def season(session: Session, monkeypatch: pytest.MonkeyPatch) -> Season:
    monkeypatch.setattr(replays, "MIN_STUDY_WEEKS", 1)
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
        "max_bets": 3,
        "bet_points": 10,
    }
    pool = client.get(f"{URL}/pool", params={"start": str(second_week)}).json()
    assert pool["bets"] == []
    sites = {site["site_id"]: site for site in pool["sites"]}
    assert season.quiet not in sites
    assert sites[season.streams[7]] == {
        "site_id": season.streams[7],
        "weeks": [{"week": str(MONDAY), "points": 7.0, "change": 7.0}],
        "usual": {"points": 7.0, "change": 7.0},
        "forecast": None,
    }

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

    assert history.load_history(session, path.parent) == 1
    assert history.load_history(session, path.parent) == 0
    row = session.get(SiteWeek, (site_id, week))
    assert (row.first, row.lowest, row.highest, row.total) == (2.0, 2.0, 3.0, 5.0)
    assert row.slots == [3.0, *[None] * (SLOTS - 1)]


@pytest.mark.db
def test_bets_pay_for_beating_the_forecast(season: Season, client: TestClient) -> None:
    # They rise 5, 6 and 7 every week, so the lines are halfway from there.
    winner, loser, under = season.streams[5:8]
    for site_id, line in ((winner, 4), (loser, 9), (under, 8)):
        season.forecast(site_id, 1, line)
    # Its line would be too low to bet on.
    season.forecast(season.streams[1], 1, 0.5)
    week = str(MONDAY + timedelta(weeks=1))
    pool = client.get(f"{URL}/pool", params={"start": week}).json()
    lines = {bet["site_id"]: bet["line"] for bet in pool["bets"]}
    assert lines == {winner: 4.5, loser: 7.5, under: 7.5}

    body = {
        "first_week": week,
        "site_ids": season.lineup,
        "bets": [
            {"site_id": winner, "over": True},
            {"site_id": loser, "over": True},
            {"site_id": under, "over": False},
        ],
    }
    replay = client.post(URL, json=body).json()
    [turn] = replay["history"]
    assert {bet["site_id"]: bet["won"] for bet in turn["bets"]} == {
        winner: True,
        loser: False,
        under: True,
    }
    assert replay["points"] == 15 + 2 * replays.BET_POINTS

    run = client.get(f"{URL}/{replay['id']}/turns/1").json()
    assert {site["site_id"] for site in run["sites"]} == {*season.lineup, loser, under}
    watched = {site["site_id"]: site for site in run["sites"]}[winner]
    assert watched["points"] == [0.0] * (SLOTS - 1) + [5.0]
    assert watched["forecast"] == [104.0] * SLOTS
    assert client.get(f"{URL}/{replay['id']}/turns/2").status_code == 404


@pytest.mark.db
def test_bad_bets_are_refused(season: Season, client: TestClient) -> None:
    for site_id in season.streams[:3]:
        season.forecast(site_id, 1, 5)
    offered = season.streams[0]
    week = str(MONDAY + timedelta(weeks=1))
    for site_ids in ([offered, offered], [season.streams[4]], season.streams[:4]):
        bets = [{"site_id": site_id, "over": True} for site_id in site_ids]
        body = {"first_week": week, "site_ids": season.lineup, "bets": bets}
        assert client.post(URL, json=body).status_code == 422, site_ids
    assert client.get(URL).json() == []
