"""Games and finished seasons as files anyone can analyze, listed in the STAC API.

    python -m app.exports

Writes GeoParquet and CSV to EXPORT_URL, a bucket or a folder, and records them in
pgSTAC if the database has it (see stac/). The ingest worker runs it after each pass.

A game is one past week: what every site measured and earned. A season is the lineup
and bets one player made over several games. Seasons don't say whose they are.
"""

import csv
import io
import json
import logging
import struct
from collections.abc import Iterable
from dataclasses import dataclass
from datetime import UTC, date
from itertools import groupby
from typing import Any

import pyarrow as pa
import pyarrow.parquet as pq
from pyarrow import fs
from sqlalchemy import func, select, text
from sqlalchemy.orm import Session

from app.db import get_engine
from app.models import Replay, ReplayBet, ReplayPick, Site, SiteWeek
from app.outlook import readings_of
from app.replays import week_of
from app.scoring import change, game_starting, points
from app.settings import get_settings

logger = logging.getLogger(__name__)

PARQUET = "application/vnd.apache.parquet"
TABLE_EXTENSION = "https://stac-extensions.github.io/table/v1.2.0/schema.json"

SITE_FIELDS = [
    ("source", pa.string(), "Who measures the site"),
    ("source_id", pa.string(), "The source's ID for the site"),
    ("site_type", pa.string(), "stream_gauge, groundwater_well or rain_gauge"),
    ("name", pa.string(), "The source's name for the site"),
    ("url", pa.string(), "The site's page at the source"),
]
GAME_FIELDS = [
    ("week", pa.date32(), "The Monday the game started, at 5 PM Mountain Time"),
    *SITE_FIELDS,
    ("unit", pa.string(), "Unit of the measurements"),
    ("first", pa.float64(), "First reading"),
    ("lowest", pa.float64(), "Lowest reading"),
    ("highest", pa.float64(), "Highest reading"),
    ("total", pa.float64(), "Sum of the readings, which only means something for rain"),
    ("change", pa.float64(), "Feet the water rose, or inches of rain"),
    ("points", pa.float64(), "Points earned"),
    (
        "slots",
        pa.list_(pa.float64()),
        "The 40 three-hour steps: the highest water in each, or the rain that fell",
    ),
]
SEASON_FIELDS = [
    ("turn", pa.int32(), "The week of the season, from 1"),
    ("week", pa.date32(), "The Monday the game started, at 5 PM Mountain Time"),
    *SITE_FIELDS,
    (
        "in_lineup",
        pa.bool_(),
        "Whether the site was in the lineup, so its points count",
    ),
    ("points", pa.float64(), "Points the site earned. Null if it had no readings"),
    (
        "bet_over",
        pa.bool_(),
        "The bet on the site: over its line, or under. Null if none",
    ),
    ("bet_line", pa.float64(), "The bet's line, in points"),
]

COLLECTIONS = {
    "games": (
        "Games",
        "One past week each. What every New Mexico stream gauge, well and rain gauge in"
        " Fantasy Water League measured from Monday 5 PM to Saturday 5 PM, and the"
        " points it earned.",
    ),
    "seasons": (
        "Seasons",
        "One finished season each: the sites a player had in their lineup every week,"
        " the points those earned, and the bets. Players aren't identified.",
    ),
}


@dataclass(frozen=True)
class Export:
    """A table to write, and what the catalog says about it."""

    collection: str
    id: str
    title: str
    first_week: date
    last_week: date
    fields: list[tuple[str, pa.DataType, str]]
    # Each with its values by column, and "lon" and "lat".
    rows: list[dict[str, Any]]


def games(session: Session) -> Iterable[Export]:
    query = (
        select(SiteWeek, Site, func.ST_X(Site.geom), func.ST_Y(Site.geom))
        .join(Site, Site.id == SiteWeek.site_id)
        .order_by(SiteWeek.week, Site.source, Site.source_id, Site.site_type)
    )
    for week, found in groupby(session.execute(query), lambda row: row[0].week):
        rows = []
        for measured, site, lon, lat in found:
            readings = readings_of(measured)
            rows.append(
                {
                    **_site_values(site, lon, lat),
                    "week": week,
                    "unit": site.unit,
                    "first": measured.first,
                    "lowest": measured.lowest,
                    "highest": measured.highest,
                    "total": measured.total,
                    "change": round(change(site.site_type, readings), 4),
                    "points": round(points(site.site_type, readings), 2),
                    "slots": measured.slots,
                }
            )
        title = f"Week of {week:%B} {week.day}, {week.year}"
        yield Export("games", f"game-{week}", title, week, week, GAME_FIELDS, rows)


def seasons(session: Session) -> Iterable[Export]:
    finished = session.scalars(
        select(Replay).where(Replay.turn == Replay.turns).order_by(Replay.id)
    )
    for replay in finished:
        picked = {
            (turn, site_id)
            for turn, site_id in session.execute(
                select(ReplayPick.turn, ReplayPick.site_id).where(
                    ReplayPick.replay_id == replay.id
                )
            )
        }
        bets = {
            (bet.turn, bet.site_id): bet
            for bet in session.scalars(
                select(ReplayBet).where(ReplayBet.replay_id == replay.id)
            )
        }
        site_ids = {site_id for _, site_id in picked | bets.keys()}
        sites = {
            site.id: (site, lon, lat)
            for site, lon, lat in session.execute(
                select(Site, func.ST_X(Site.geom), func.ST_Y(Site.geom)).where(
                    Site.id.in_(site_ids)
                )
            )
        }
        last_week = week_of(replay, replay.turns)
        earned = {
            (measured.week, measured.site_id): points(
                sites[measured.site_id][0].site_type, readings_of(measured)
            )
            for measured in session.scalars(
                select(SiteWeek).where(
                    SiteWeek.site_id.in_(site_ids),
                    SiteWeek.week.between(replay.first_week, last_week),
                )
            )
        }
        rows = []
        for turn, site_id in sorted(picked | bets.keys()):
            week = week_of(replay, turn)
            bet = bets.get((turn, site_id))
            score = earned.get((week, site_id))
            rows.append(
                {
                    **_site_values(*sites[site_id]),
                    "turn": turn,
                    "week": week,
                    "in_lineup": (turn, site_id) in picked,
                    "points": None if score is None else round(score, 2),
                    "bet_over": bet and bet.over,
                    "bet_line": bet and bet.line,
                }
            )
        first = replay.first_week
        yield Export(
            "seasons",
            f"season-{replay.id}",
            f"{replay.turns} weeks from {first:%B} {first.day}, {first.year}",
            first,
            last_week,
            SEASON_FIELDS,
            rows,
        )


def _site_values(site: Site, lon: float, lat: float) -> dict[str, Any]:
    return {
        "source": site.source.value,
        "source_id": site.source_id,
        "site_type": site.site_type.value,
        "name": site.name,
        "url": site.url,
        "lon": lon,
        "lat": lat,
    }


# Files


def to_parquet(export: Export) -> bytes:
    """GeoParquet 1.1, with each site's position as a WKB point."""
    schema = pa.schema(
        [
            *(
                pa.field(name, kind, metadata={"description": description})
                for name, kind, description in export.fields
            ),
            pa.field("geometry", pa.binary()),
        ],
        metadata={
            "geo": json.dumps(
                {
                    "version": "1.1.0",
                    "primary_column": "geometry",
                    # Without a CRS it is longitude and latitude, WGS 84.
                    "columns": {
                        "geometry": {
                            "encoding": "WKB",
                            "geometry_types": ["Point"],
                            "bbox": _bbox(export.rows),
                        }
                    },
                }
            )
        },
    )
    rows = [
        {**row, "geometry": struct.pack("<BIdd", 1, 1, row["lon"], row["lat"])}
        for row in export.rows
    ]
    buffer = io.BytesIO()
    pq.write_table(pa.Table.from_pylist(rows, schema), buffer, compression="zstd")
    return buffer.getvalue()


def to_csv(export: Export) -> bytes:
    columns = [*(name for name, _, _ in export.fields), "lon", "lat"]
    buffer = io.StringIO()
    writer = csv.DictWriter(buffer, columns, lineterminator="\n")
    writer.writeheader()
    for row in export.rows:
        slots = row.get("slots")
        if slots is not None:
            joined = "|".join("" if slot is None else str(slot) for slot in slots)
            row = {**row, "slots": joined}
        writer.writerow(row)
    return buffer.getvalue().encode()


# Catalog


def collection_record(name: str, items: list[dict[str, Any]]) -> dict[str, Any]:
    """The collection, as far as its items reach."""
    title, description = COLLECTIONS[name]
    return {
        "type": "Collection",
        "stac_version": "1.1.0",
        "id": name,
        "title": title,
        "description": description,
        "keywords": ["New Mexico", "streamflow", "groundwater", "precipitation"],
        # The sources are USGS, public domain, and CoCoRaHS, whose terms differ.
        "license": "other",
        "providers": [
            {
                "name": "New Mexico Bureau of Geology and Mineral Resources",
                "roles": ["processor", "host"],
                "url": "https://geoinfo.nmt.edu",
            },
            {
                "name": "U.S. Geological Survey",
                "roles": ["producer"],
                "url": "https://waterdata.usgs.gov",
            },
            {
                "name": "CoCoRaHS",
                "roles": ["producer"],
                "url": "https://www.cocorahs.org",
            },
        ],
        "extent": {
            "spatial": {"bbox": [_around([item["bbox"] for item in items])]},
            "temporal": {
                "interval": [
                    [
                        min(item["properties"]["start_datetime"] for item in items),
                        max(item["properties"]["end_datetime"] for item in items),
                    ]
                ]
            },
        },
        "links": [],
    }


def item_record(export: Export, href: str) -> dict[str, Any]:
    west, south, east, north = bbox = _bbox(export.rows)
    ring = [[west, south], [east, south], [east, north], [west, north], [west, south]]
    return {
        "type": "Feature",
        "stac_version": "1.1.0",
        "stac_extensions": [TABLE_EXTENSION],
        "id": export.id,
        "collection": export.collection,
        "bbox": bbox,
        "geometry": {"type": "Polygon", "coordinates": [ring]},
        "properties": {
            "title": export.title,
            "datetime": None,
            "start_datetime": _utc(game_starting(export.first_week).start),
            "end_datetime": _utc(game_starting(export.last_week).end),
            "table:row_count": len(export.rows),
            "table:primary_geometry": "geometry",
            "table:columns": [
                {"name": name, "type": str(kind), "description": description}
                for name, kind, description in export.fields
            ],
        },
        "assets": {
            "geoparquet": {
                "href": f"{href}.parquet",
                "type": PARQUET,
                "title": "GeoParquet",
                "roles": ["data"],
            },
            "csv": {
                "href": f"{href}.csv",
                "type": "text/csv",
                "title": "CSV",
                "roles": ["data"],
            },
        },
        "links": [],
    }


def _utc(at) -> str:
    return at.astimezone(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")


def _bbox(rows: list[dict[str, Any]]) -> list[float]:
    lons, lats = [row["lon"] for row in rows], [row["lat"] for row in rows]
    return [min(lons), min(lats), max(lons), max(lats)]


def _around(boxes: list[list[float]]) -> list[float]:
    wests, souths, easts, norths = zip(*boxes, strict=True)
    return [min(wests), min(souths), max(easts), max(norths)]


def export_games(session: Session) -> int:
    """Write every file and record. Returns how many tables there were."""
    settings = get_settings()
    if not settings.export_url:
        return 0
    files, root = fs.FileSystem.from_uri(settings.export_url)
    base = (settings.export_href or settings.export_url).rstrip("/")
    items = []
    # It rewrites them all, so a correction to a past week or a new column reaches old
    # files. With thousands of seasons, skip the ones already there.
    for export in (*games(session), *seasons(session)):
        path = f"{export.collection}/{export.id}"
        if files.type_name == "local":  # Buckets have no folders to make.
            files.create_dir(f"{root}/{export.collection}", recursive=True)
        for suffix, content in (
            ("parquet", to_parquet(export)),
            ("csv", to_csv(export)),
        ):
            with files.open_output_stream(f"{root}/{path}.{suffix}") as stream:
                stream.write(content)
        items.append(item_record(export, f"{base}/{path}"))
    _catalog(session, items)
    logger.info("exports: %d tables", len(items))
    return len(items)


def _catalog(session: Session, items: list[dict[str, Any]]) -> None:
    if not session.scalar(text("SELECT to_regnamespace('pgstac') IS NOT NULL")):
        logger.info("exports: the database has no pgSTAC, so nothing was cataloged")
        return
    # Both last until the commit.
    session.execute(text("SET LOCAL ROLE pgstac_ingest"))
    session.execute(text("SET LOCAL search_path TO pgstac, public"))
    for name in COLLECTIONS:
        if found := [item for item in items if item["collection"] == name]:
            _upsert(session, "collection", collection_record(name, found))
    for item in items:
        _upsert(session, "item", item)
    session.commit()


def _upsert(session: Session, kind: str, record: dict[str, Any]) -> None:
    session.execute(
        text(f"SELECT pgstac.upsert_{kind}(CAST(:record AS jsonb))"),
        {"record": json.dumps(record)},
    )


def main() -> None:
    logging.basicConfig(
        level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s"
    )
    if not get_settings().export_url:
        raise SystemExit("Set EXPORT_URL to a bucket (gs://name) or a folder")
    with Session(get_engine(), expire_on_commit=False) as session:
        export_games(session)


if __name__ == "__main__":
    main()
