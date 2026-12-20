"""Sites, games, seasons and drought maps as files, listed in the STAC API.

    python -m app.exports

Writes GeoParquet and CSV to EXPORT_URL, a bucket or a folder, and records them in
pgSTAC if the database has it (see stac/). The ingest worker runs it after each pass.

A site's file has every reading the league holds, and for a well its long record of hand
measurements. One more file lists all the sites. A game is one past week: what every
site measured and earned. A season is the lineup and bets one player made over several
games. Seasons don't say whose they are. A drought map has the level at every site, and
a second file of the map itself.
"""

import csv
import io
import json
import logging
import struct
from collections.abc import Iterable
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from datetime import UTC, date, datetime, time, timedelta
from itertools import batched, chain, groupby
from typing import Any
from zoneinfo import ZoneInfo

import pyarrow as pa
import pyarrow.parquet as pq
from pyarrow import fs
from sqlalchemy import func, select, text
from sqlalchemy.orm import Session

from app.areas import DROUGHT_LEVELS, drought_weeks, site_areas, site_drought
from app.db import get_engine
from app.models import (
    AreaKind,
    DroughtArea,
    Observation,
    Replay,
    ReplayBet,
    ReplayPick,
    Site,
    SiteType,
    SiteWeek,
    SourceName,
)
from app.names import readable_name
from app.outlook import readings_of
from app.replays import week_of
from app.scoring import change, game_starting, points
from app.settings import get_settings
from app.sources import weaver
from app.sources.base import SourceError
from app.wells import well_records

logger = logging.getLogger(__name__)

PARQUET = "application/vnd.apache.parquet"
WRITERS = 16
TABLE_EXTENSION = "https://stac-extensions.github.io/table/v1.2.0/schema.json"

SITE_FIELDS = [
    ("source", pa.string(), "Who measures the site"),
    ("source_id", pa.string(), "The source's ID for the site"),
    (
        "site_type",
        pa.string(),
        "stream_gauge, groundwater_well, rain_gauge, snow_station or reservoir",
    ),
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
HISTORY_FIELDS = [
    ("time", pa.timestamp("ms", "UTC"), "When it was measured"),
    (
        "value",
        pa.float64(),
        "Gage height or depth to water in feet, rain in inches, water in the snow in"
        " inches, or water stored in acre-feet",
    ),
    ("unit", pa.string(), "Unit of the value"),
    (
        "kind",
        pa.string(),
        "reading: as the source sent it. by_hand: a well measured by a person, from"
        " Weaver. three_hours: the highest water, or the total rain, in the three"
        " hours from this time",
    ),
    ("qualifier", pa.string(), "The source's remarks on the reading, if any"),
    *SITE_FIELDS,
]
SITE_LIST_FIELDS = [
    ("id", pa.string(), "The site's ID in this catalog and in its record"),
    *SITE_FIELDS,
    ("unit", pa.string(), "Unit of the measurements"),
    (
        "measured_since",
        pa.date32(),
        "When the source's online readings, or a well's hand measurements, begin."
        " Null if the source doesn't say",
    ),
    ("well_depth", pa.float64(), "Feet to the bottom of the well, if known"),
    ("aquifer", pa.string(), "What the well draws from, if known"),
    ("river_basin", pa.string(), "The State Engineer's river basin it is in"),
    ("groundwater_basin", pa.string(), "The declared groundwater basin it is in"),
    ("mapped_aquifer", pa.string(), "What the state's aquifer map shows there"),
    ("rows", pa.int64(), "Rows in the site's own file"),
    ("first_time", pa.timestamp("ms", "UTC"), "The earliest time in its file"),
    ("last_time", pa.timestamp("ms", "UTC"), "The latest time in its file"),
    ("geoparquet", pa.string(), "The site's own file"),
]
DROUGHT_FIELDS = [
    ("week", pa.date32(), "The Tuesday the map describes"),
    *SITE_FIELDS,
    (
        "level",
        pa.int32(),
        "0, abnormally dry, to 4, exceptional drought. Null if neither",
    ),
    ("drought", pa.string(), "The level's name, or None"),
]
DROUGHT_MAP_FIELDS = [
    ("week", pa.date32(), "The Tuesday the map describes"),
    ("level", pa.int32(), "0, abnormally dry, to 4, exceptional drought"),
    ("drought", pa.string(), "The level's name"),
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
    "sites": (
        "Sites",
        "One file for each New Mexico stream gauge, well and rain gauge in Fantasy"
        " Water League, with the readings the league has: recent ones, three-hour steps"
        " for the past weeks it plays, and decades of hand measurements for wells."
        " Readings are provisional. The item all-sites lists every site in one file.",
    ),
    "drought": (
        "Drought maps",
        "One week of the U.S. Drought Monitor each, around New Mexico: the map, and the"
        " level it shows at every site in Fantasy Water League. The U.S. Drought"
        " Monitor is jointly produced by the National Drought Mitigation Center at the"
        " University of Nebraska-Lincoln, the United States Department of Agriculture"
        " and the National Oceanic and Atmospheric Administration. Map courtesy of"
        " NDMC.",
    ),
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
    start: datetime
    end: datetime
    fields: list[tuple[str, pa.DataType, str]]
    # Each with its values by column, and "lon" and "lat".
    rows: list[dict[str, Any]]
    # A second file: areas, as GeoParquet.
    shapes: bytes | None = None


MOUNTAIN = ZoneInfo("America/Denver")
ALL_SITES = "all-sites"


def sites(session: Session, base: str) -> Iterable[Export]:
    """Each active site's readings, then the list of sites. `base` is where files go."""
    try:
        by_hand = weaver.fetch_bureau_levels()
    except (SourceError, KeyError, ValueError) as error:
        # A file without its long record would replace a better one.
        logger.warning("exports: left the wells' files as they were. %s", error)
        by_hand = None
    listed = []
    complete = True
    inside = site_areas(session)
    found = session.execute(
        select(Site, func.ST_X(Site.geom), func.ST_Y(Site.geom))
        .where(Site.is_active)
        .order_by(Site.source, Site.source_id, Site.site_type)
    ).all()
    for site, lon, lat in found:
        is_well = site.site_type == SiteType.GROUNDWATER_WELL
        levels: dict[datetime, float] = {}
        if is_well:
            try:
                if by_hand is None:
                    raise SourceError("Weaver isn't answering")
                if site.source == SourceName.OCOTILLO:
                    levels = by_hand.get(site.source_id, {})
                else:
                    levels = dict(weaver.fetch_levels(site))
            except SourceError as error:
                logger.warning("exports: skipped %s. %s", site.public_id, error)
                complete = False
                continue
        history = _history(session, site, levels)
        if not history:
            continue
        place = _site_values(site, lon, lat)
        start, end = history[0]["time"], history[-1]["time"]
        yield Export(
            "sites",
            site.public_id,
            readable_name(site.name),
            start,
            end,
            HISTORY_FIELDS,
            [{**row, "unit": site.unit, **place} for row in history],
        )
        well = well_records().get((site.source, site.source_id)) if is_well else None
        begins = [site.measured_since, well and well.first_measured]
        listed.append(
            {
                "id": site.public_id,
                **place,
                "unit": site.unit,
                "measured_since": min(filter(None, begins), default=None),
                "well_depth": well and well.well_depth,
                "aquifer": well and well.aquifer,
                "river_basin": inside[site.id].get(AreaKind.RIVER_BASIN),
                "groundwater_basin": inside[site.id].get(AreaKind.GROUNDWATER_BASIN),
                "mapped_aquifer": inside[site.id].get(AreaKind.AQUIFER),
                "rows": len(history),
                "first_time": start,
                "last_time": end,
                "geoparquet": f"{base}/sites/{site.public_id}.parquet",
            }
        )
    if listed and complete:
        yield Export(
            "sites",
            ALL_SITES,
            "All sites",
            min(row["first_time"] for row in listed),
            max(row["last_time"] for row in listed),
            SITE_LIST_FIELDS,
            listed,
        )


def _history(
    session: Session, site: Site, by_hand: dict[datetime, float]
) -> list[dict[str, Any]]:
    """Everything known about a site's water or rain, oldest first."""
    rows = [
        {"time": at, "value": depth, "kind": "by_hand"} for at, depth in by_hand.items()
    ]
    # The Bureau's readings are hand measurements too, and Weaver has most of them. It
    # only knows their day, so match on that.
    days = (
        {at.date() for at in by_hand} if site.source == SourceName.OCOTILLO else set()
    )
    kind = "by_hand" if site.source == SourceName.OCOTILLO else "reading"
    for at, value, qualifier in session.execute(
        select(Observation.observed_at, Observation.value, Observation.qualifier).where(
            Observation.site_id == site.id
        )
    ):
        if at.astimezone(MOUNTAIN).date() not in days:
            rows.append(
                {"time": at, "value": value, "kind": kind, "qualifier": qualifier}
            )
    for week, slots in session.execute(
        select(SiteWeek.week, SiteWeek.slots).where(SiteWeek.site_id == site.id)
    ):
        start = game_starting(week).start
        rows += [
            {
                "time": (start + timedelta(hours=3 * step)).astimezone(UTC),
                "value": value,
                "kind": "three_hours",
            }
            for step, value in enumerate(slots)
            if value is not None
        ]
    return sorted(rows, key=lambda row: row["time"])


def drought(session: Session) -> Iterable[Export]:
    """What each drought map shows at the sites, and the map."""
    found = session.execute(
        select(Site, func.ST_X(Site.geom), func.ST_Y(Site.geom))
        .where(Site.is_active)
        .order_by(Site.source, Site.source_id, Site.site_type)
    ).all()
    if not found:
        return
    for week in drought_weeks(session):
        levels = site_drought(session, week)
        rows = []
        for site, lon, lat in found:
            level = levels.get(site.id)
            rows.append(
                {
                    **_site_values(site, lon, lat),
                    "week": week,
                    "level": level,
                    "drought": DROUGHT_LEVELS.get(level, "None"),
                }
            )
        start = datetime.combine(week, time(12), UTC)
        yield Export(
            "drought",
            f"drought-{week}",
            f"Drought map for {week:%B} {week.day}, {week.year}",
            start,
            start + timedelta(days=7),
            DROUGHT_FIELDS,
            rows,
            shapes=_drought_shapes(session, week),
        )


def _drought_shapes(session: Session, week: date) -> bytes:
    areas = session.execute(
        select(
            DroughtArea.level,
            func.ST_AsBinary(DroughtArea.geom),
            func.ST_XMin(DroughtArea.geom),
            func.ST_YMin(DroughtArea.geom),
            func.ST_XMax(DroughtArea.geom),
            func.ST_YMax(DroughtArea.geom),
        )
        .where(DroughtArea.week == week)
        .order_by(DroughtArea.level)
    ).all()
    rows = [
        {
            "week": week,
            "level": level,
            "drought": DROUGHT_LEVELS[level],
            "geometry": bytes(shape),
        }
        for level, shape, *_ in areas
    ]
    box = _around([list(area[2:]) for area in areas])
    return _geoparquet(DROUGHT_MAP_FIELDS, rows, "MultiPolygon", box)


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
        game = game_starting(week)
        yield Export(
            "games", f"game-{week}", title, game.start, game.end, GAME_FIELDS, rows
        )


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
            game_starting(first).start,
            game_starting(last_week).end,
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
    rows = [
        {**row, "geometry": struct.pack("<BIdd", 1, 1, row["lon"], row["lat"])}
        for row in export.rows
    ]
    return _geoparquet(export.fields, rows, "Point", _bbox(export.rows))


def _geoparquet(
    fields: list[tuple], rows: list[dict[str, Any]], shape: str, box: list[float]
) -> bytes:
    schema = pa.schema(
        [
            *(
                pa.field(name, kind, metadata={"description": description})
                for name, kind, description in fields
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
                            "geometry_types": [shape],
                            "bbox": box,
                        }
                    },
                }
            )
        },
    )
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
            {
                "name": "National Weather Service",
                "roles": ["producer"],
                "url": "https://www.weather.gov",
            },
            {
                "name": "Natural Resources Conservation Service",
                "roles": ["producer"],
                "url": "https://www.nrcs.usda.gov",
            },
            {
                "name": "Bureau of Reclamation",
                "roles": ["producer"],
                "url": "https://www.usbr.gov",
            },
            {
                "name": "U.S. Army Corps of Engineers",
                "roles": ["producer"],
                "url": "https://www.usace.army.mil",
            },
            {
                "name": "U.S. Drought Monitor",
                "roles": ["producer"],
                "url": "https://droughtmonitor.unl.edu",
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
    geometry = {"type": "Polygon", "coordinates": [ring]}
    if (west, south) == (east, north):
        geometry = {"type": "Point", "coordinates": [west, south]}
    return {
        "type": "Feature",
        "stac_version": "1.1.0",
        "stac_extensions": [TABLE_EXTENSION],
        "id": export.id,
        "collection": export.collection,
        "bbox": bbox,
        "geometry": geometry,
        "properties": {
            "title": export.title,
            "datetime": None,
            "start_datetime": _utc(export.start),
            "end_datetime": _utc(export.end),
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
            **(
                {
                    "map": {
                        "href": f"{href}-map.parquet",
                        "type": PARQUET,
                        "title": "Map as GeoParquet",
                        "roles": ["data"],
                    }
                }
                if export.shapes
                else {}
            ),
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


def export_all(session: Session) -> int:
    """Write every file and record. Returns how many tables there were."""
    settings = get_settings()
    if not settings.export_url:
        return 0
    files, root = fs.FileSystem.from_uri(settings.export_url)
    base = (settings.export_href or settings.export_url).rstrip("/")
    for collection in COLLECTIONS:
        if files.type_name == "local":  # Buckets have no folders to make.
            files.create_dir(f"{root}/{collection}", recursive=True)

    def write(path: str, content: bytes) -> None:
        with files.open_output_stream(f"{root}/{path}") as stream:
            stream.write(content)

    items = []
    # It rewrites them all, so a correction to a past week or a new column reaches old
    # files. With thousands of seasons, or years of readings, skip the unchanged ones.
    exports = chain(
        sites(session, base), games(session), seasons(session), drought(session)
    )
    with ThreadPoolExecutor(WRITERS) as pool:
        for batch in batched(exports, WRITERS):
            writes = []
            for export in batch:
                path = f"{export.collection}/{export.id}"
                items.append(item_record(export, f"{base}/{path}"))
                contents = {
                    f"{path}.parquet": to_parquet(export),
                    f"{path}.csv": to_csv(export),
                }
                if export.shapes:
                    contents[f"{path}-map.parquet"] = export.shapes
                writes += [pool.submit(write, *file) for file in contents.items()]
            for done in writes:
                done.result()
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
    for batch in batched(items, 500):
        _upsert(session, "items", batch)
    session.commit()


def _upsert(session: Session, kind: str, record: Any) -> None:
    session.execute(
        text(f"SELECT pgstac.upsert_{kind}(CAST(:record AS jsonb))"),
        {"record": json.dumps(record)},
    )


def main() -> None:
    logging.basicConfig(
        level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s"
    )
    # httpx logs every request URL at INFO.
    logging.getLogger("httpx").setLevel(logging.WARNING)
    if not get_settings().export_url:
        raise SystemExit("Set EXPORT_URL to a bucket (gs://name) or a folder")
    with Session(get_engine(), expire_on_commit=False) as session:
        export_all(session)


if __name__ == "__main__":
    main()
