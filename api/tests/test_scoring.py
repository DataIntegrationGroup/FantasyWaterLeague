from datetime import UTC, datetime, timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.models import Observation, Site, SiteType, SourceName
from app.scoring import (
    MOUNTAIN,
    SLOTS,
    GameReadings,
    game_window,
    points,
    running_points,
)
from app.scoring import summarize as summarize_game
from app.sources.base import Reading

STREAM, WELL, RAIN = (
    SiteType.STREAM_GAUGE,
    SiteType.GROUNDWATER_WELL,
    SiteType.RAIN_GAUGE,
)


def summarize(*values: float) -> GameReadings:
    return GameReadings(values[0], min(values), max(values), sum(values))


@pytest.mark.parametrize(
    ("site_type", "values", "expected"),
    [
        (STREAM, [4.0, 5.0, 4.5], 25),
        (STREAM, [4.0, 3.0], 0),
        (SiteType.RESERVOIR, [400_000, 410_000], 2.5),
        # Snow that melts doesn't cost anything.
        (SiteType.SNOW_STATION, [2.0, 3.5], 15),
        (SiteType.SNOW_STATION, [2.0, 0.5], 0),
        # Pecos River below Sumner Dam, the week of 14 December 2026.
        (STREAM, [0.07, 0.06, 0.52], 45),
        (STREAM, [-0.03, 0.17], 20),
        (STREAM, [0.0, 0.0], 0),
        # Rio Grande del Rancho near Talpa, the same week: most likely a bad sensor.
        (STREAM, [4.31, 17.22, 4.4], 100),
        (WELL, [50.0, 49.0, 49.5], 2),
        (WELL, [50.0, 51.0], 0),
        (RAIN, [0.0, 0.11, 0.2], 3.1),
        (RAIN, [0.0], 0),
        (RAIN, [4.0, 8.0], 100),
    ],
)
def test_points(site_type, values, expected) -> None:
    assert points(site_type, summarize(*values)) == pytest.approx(expected)


@pytest.mark.parametrize(
    ("at", "start"),
    [
        ((2026, 12, 14, 17, 0), (2026, 12, 14, 17)),
        ((2026, 12, 14, 16, 59), (2026, 12, 7, 17)),
        ((2026, 12, 18, 12, 0), (2026, 12, 14, 17)),
        ((2026, 12, 20, 23, 0), (2026, 12, 14, 17)),
    ],
    ids=["kickoff", "just-before", "midweek", "between-games"],
)
def test_game_window(at, start) -> None:
    window = game_window(datetime(*at, tzinfo=MOUNTAIN))
    assert window.start == datetime(*start, tzinfo=MOUNTAIN)
    assert window.end == window.start + timedelta(days=5)


def test_game_window_uses_mountain_time() -> None:
    # 5 PM on Monday in New Mexico is already Tuesday in UTC.
    window = game_window(datetime(2026, 12, 15, 0, tzinfo=UTC))
    assert window.start == datetime(2026, 12, 14, 17, tzinfo=MOUNTAIN)


def test_games_start_at_5_pm_after_the_clocks_change() -> None:
    # Clocks go back on Sunday 1 November 2026.
    window = game_window(datetime(2026, 11, 2, 16, tzinfo=MOUNTAIN))
    assert window.start == datetime(2026, 10, 26, 17, tzinfo=MOUNTAIN)
    after = game_window(datetime(2026, 11, 2, 18, tzinfo=MOUNTAIN))
    assert after.start.astimezone(UTC).hour == 0


@pytest.mark.db
def test_api_scores_only_readings_from_the_game(
    session: Session, client: TestClient
) -> None:
    kickoff = datetime(2020, 1, 6, 17, tzinfo=MOUNTAIN)

    def add_site(site_type: SiteType, readings: dict[float, float]) -> int:
        site = Site(
            source=SourceName.USGS,
            source_id=f"test-{site_type}",
            site_type=site_type,
            name="Test",
            geom="SRID=4326;POINT(-106 36)",
            unit="ft",
            url="https://example.org",
        )
        session.add(site)
        session.flush()
        for hours, value in readings.items():
            at = kickoff + timedelta(hours=hours)
            session.add(Observation(site_id=site.id, observed_at=at, value=value))
        session.commit()
        return site.id

    stream = add_site(STREAM, {-1: 9.0, 1: 4.0, 2: 5.0, 3: 4.2, 121: 9.0})
    rain = add_site(RAIN, {0: 1.0, 1: 0.2, 120: 0.1, 121: 1.0})
    add_site(WELL, {-1: 50.0})

    body = client.get("/api/v1/scores", params={"at": "2020-01-08T12:00:00Z"}).json()
    assert datetime.fromisoformat(body["start"]) == kickoff
    assert body["scores"] == [
        {"site_id": stream, "points": 25.0},
        {"site_id": rain, "points": 3.0},
    ]


def test_a_game_in_steps_adds_up_to_its_points() -> None:
    window = game_window(datetime(2026, 7, 8, tzinfo=UTC))
    hour = timedelta(hours=1)
    readings = [
        Reading(1, window.start + 4 * hour, 6.0),
        Reading(1, window.start + hour, 5.0),
        # The end of a step belongs to it.
        Reading(1, window.start + 3 * hour, 4.0),
        Reading(1, window.end, 5.5),
        # Outside the game.
        Reading(1, window.start, 9.0),
        Reading(1, window.end + hour, 9.0),
    ]
    quiet = [None] * (SLOTS - 3)
    stream = summarize_game(STREAM, readings, window)
    assert stream.readings == GameReadings(5.0, 4.0, 6.0, 20.5)
    assert stream.slots == [5.0, 6.0, *quiet, 5.5]
    assert summarize_game(WELL, readings, window).slots == [4.0, 6.0, *quiet, 5.5]
    assert summarize_game(RAIN, readings, window).slots == [9.0, 6.0, *quiet, 5.5]
    assert summarize_game(RAIN, readings[-2:], window) is None

    earned = running_points(STREAM, 5.0, stream.slots)
    assert earned == [0.0, *[20.0] * (SLOTS - 1)]
    assert earned[-1] == points(STREAM, stream.readings)


@pytest.mark.db
def test_the_outlook_compares_weeks_and_follows_the_game(
    session: Session, client: TestClient
) -> None:
    site = Site(
        source=SourceName.USGS,
        source_id="test-outlook",
        site_type=STREAM,
        name="Test",
        geom="SRID=4326;POINT(-106 36)",
        unit="ft",
        url="https://example.org",
    )
    session.add(site)
    session.flush()
    window = game_window(datetime.now(UTC))
    for weeks_ago, rise in ((0, 0.5), (1, 1.0), (2, 3.0), (3, 2.0)):
        start = window.start - timedelta(weeks=weeks_ago)
        for hours, value in ((1, 10.0), (2, 10.0 + rise)):
            at = start + timedelta(hours=hours)
            session.add(Observation(site_id=site.id, observed_at=at, value=value))
    session.commit()

    outlook = client.get(f"/api/v1/sites/{site.id}/outlook").json()

    assert [week["points"] for week in outlook["weeks"]] == [20.0, 30.0, 10.0]
    assert outlook["usual"] == {"points": 20.0, "change": 2.0}
    assert outlook["forecast"] is None
    assert outlook["game"]["slots"][0] == 10.5
    assert outlook["game"]["points"][-1] == 5.0


def test_summarize_makes_every_number_a_float() -> None:
    # Reservoirs send 400000 one day and 400000.5 the next. Postgres takes one kind.
    window = game_window(datetime(2026, 12, 16, tzinfo=UTC))
    days = [window.start + timedelta(days=1), window.start + timedelta(days=2)]
    readings = [Reading(1, days[0], 400_000), Reading(1, days[1], 400_000.5)]
    summary = summarize_game(SiteType.RESERVOIR, readings, window)
    assert {type(slot) for slot in summary.slots if slot} == {float}
