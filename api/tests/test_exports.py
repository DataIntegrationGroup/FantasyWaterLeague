import json
import struct
from datetime import UTC, date, datetime, timedelta
from io import BytesIO
from pathlib import Path

import pyarrow.parquet as pq
import pytest
from sqlalchemy.orm import Session

from app import exports
from app.models import (
    Observation,
    Replay,
    ReplayBet,
    ReplayPick,
    Site,
    SiteType,
    SiteWeek,
    SourceName,
)
from app.settings import get_settings
from app.sources import weaver
from app.sources.base import SourceError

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


def test_a_site_has_all_its_history(
    session: Session, site_id: int, monkeypatch: pytest.MonkeyPatch
):
    well = Site(
        source=SourceName.OCOTILLO,
        source_id="7",
        site_type=SiteType.GROUNDWATER_WELL,
        name="MG-030",
        geom="SRID=4326;POINT(-107 34)",
        unit="ft",
        url="https://example.org",
    )
    session.add(well)
    session.flush()
    noon = datetime(2026, 7, 6, 18, tzinfo=UTC)
    session.add_all(
        [
            Observation(site_id=site_id, observed_at=noon, value=3.5),
            # Weaver has the first of these, without its time of day.
            Observation(site_id=well.id, observed_at=noon, value=50),
            Observation(
                site_id=well.id, observed_at=noon + timedelta(days=9), value=49
            ),
        ]
    )
    session.commit()
    levels = {
        datetime(1980, 1, 2, tzinfo=UTC): 40.0,
        datetime(2026, 7, 6, tzinfo=UTC): 50.0,
    }
    monkeypatch.setattr(weaver, "fetch_bureau_levels", lambda: {"7": levels})

    bureau, stream, listed = exports.sites(session, "https://files.test")
    assert bureau.id == "ocotillo-7-groundwater_well"
    assert [row["value"] for row in bureau.rows] == [40, 50, 49]
    assert {row["kind"] for row in bureau.rows} == {"by_hand"}
    # A reading at noon, then the steps of a week that started at 5 PM.
    assert [(row["kind"], row["value"]) for row in stream.rows] == [
        ("reading", 3.5),
        ("three_hours", 4),
        ("three_hours", 5),
    ]
    assert stream.rows[-1]["time"] == datetime(2026, 7, 7, 5, tzinfo=UTC)
    assert [(row["id"], row["rows"]) for row in listed.rows] == [
        (bureau.id, 3),
        (stream.id, 3),
    ]
    assert (
        listed.rows[0]["geoparquet"] == f"https://files.test/sites/{bureau.id}.parquet"
    )
    for export in (bureau, stream, listed):
        table = pq.read_table(BytesIO(exports.to_parquet(export)))
        assert table.num_rows == len(export.rows)
    item = exports.item_record(stream, "https://files.test/x")
    assert item["geometry"] == {"type": "Point", "coordinates": [-106, 36]}

    def fail() -> dict:
        raise SourceError("down")

    # The wells' files stay as they were, and so does the list.
    monkeypatch.setattr(weaver, "fetch_bureau_levels", fail)
    assert [export.id for export in exports.sites(session, "")] == [stream.id]


def test_exporting_to_a_folder(
    session: Session, site_id: int, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
):
    finish_season(session, site_id)
    monkeypatch.setattr(weaver, "fetch_bureau_levels", dict)
    assert exports.export_all(session) == 0

    monkeypatch.setattr(get_settings(), "export_url", f"file://{tmp_path}")
    assert exports.export_all(session) == 4
    assert (tmp_path / "games" / "game-2026-07-06.parquet").exists()
    assert (tmp_path / "sites" / "usgs-USGS-1-stream_gauge.parquet").exists()
    assert (tmp_path / "sites" / "all-sites.csv").exists()
    assert len(list((tmp_path / "seasons").iterdir())) == 2
