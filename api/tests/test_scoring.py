from datetime import UTC, datetime, timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.models import Observation, Site, SiteType, SourceName
from app.scoring import MOUNTAIN, GameReadings, game_window, points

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
