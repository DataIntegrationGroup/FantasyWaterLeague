import json
import struct
from datetime import date
from io import BytesIO
from pathlib import Path

import pyarrow.parquet as pq
import pytest
from sqlalchemy.orm import Session

from app import exports
from app.models import (
    Replay,
    ReplayBet,
    ReplayPick,
    Site,
    SiteType,
    SiteWeek,
    SourceName,
)
from app.settings import get_settings

WEEK = date(2026, 7, 6)


@pytest.fixture
def site_id(session: Session) -> int:
    site = Site(
        source=SourceName.USGS,
        source_id="USGS-1",
        site_type=SiteType.STREAM_GAUGE,
        name="RIO GRANDE AT EMBUDO, NM",
        geom="SRID=4326;POINT(-106 36)",
        unit="ft",
        url="https://example.org",
    )
    session.add(site)
    session.flush()
    session.add(
        SiteWeek(
            site_id=site.id,
            week=WEEK,
            first=4,
            lowest=4,
            highest=5,
            total=9,
            slots=[4, None, 5],
        )
    )
    session.commit()
    return site.id


def finish_season(session: Session, site_id: int) -> None:
    replay = Replay(player_sub="secret-sub", first_week=WEEK, turns=1, turn=1)
    session.add(replay)
    session.flush()
    session.add(ReplayPick(replay_id=replay.id, turn=1, site_id=site_id))
    session.add(
        ReplayBet(replay_id=replay.id, turn=1, site_id=site_id, over=True, line=6.5)
    )
    # Still being played, so it stays out.
    session.add(Replay(player_sub="other", first_week=WEEK, turns=2, turn=1))
    session.commit()


def test_a_game_is_geoparquet(session: Session, site_id: int):
    [game] = exports.games(session)
    table = pq.read_table(BytesIO(exports.to_parquet(game)))
    [row] = table.to_pylist()
    assert row["points"] == 25
    assert row["slots"] == [4, None, 5]
    assert struct.unpack("<BIdd", row["geometry"]) == (1, 1, -106, 36)
    geo = json.loads(table.schema.metadata[b"geo"])
    assert geo["columns"][geo["primary_column"]]["encoding"] == "WKB"


def test_a_game_is_csv(session: Session, site_id: int):
    [game] = exports.games(session)
    header, row = exports.to_csv(game).decode().splitlines()
    assert header.endswith("slots,lon,lat")
    assert row.endswith("4.0||5.0,-106.0,36.0")


def test_seasons_leave_out_the_player(session: Session, site_id: int):
    finish_season(session, site_id)
    [season] = exports.seasons(session)
    [row] = season.rows
    assert (row["in_lineup"], row["points"]) == (True, 25)
    assert (row["bet_over"], row["bet_line"]) == (True, 6.5)
    assert "secret-sub" not in str(season)


def test_the_catalog_entries(session: Session, site_id: int):
    [game] = exports.games(session)
    item = exports.item_record(game, "https://files.example/games/game-2026-07-06")
    assert item["properties"]["start_datetime"] == "2026-07-06T23:00:00Z"
    assert item["properties"]["end_datetime"] == "2026-07-11T23:00:00Z"
    assert item["assets"]["csv"]["href"].endswith("game-2026-07-06.csv")
    extent = exports.collection_record("games", [item])["extent"]
    assert extent["spatial"]["bbox"] == [[-106, 36, -106, 36]]


def test_exporting_to_a_folder(
    session: Session, site_id: int, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
):
    finish_season(session, site_id)
    assert exports.export_games(session) == 0

    monkeypatch.setattr(get_settings(), "export_url", f"file://{tmp_path}")
    assert exports.export_games(session) == 2
    assert (tmp_path / "games" / "game-2026-07-06.parquet").exists()
    assert len(list((tmp_path / "seasons").iterdir())) == 2
