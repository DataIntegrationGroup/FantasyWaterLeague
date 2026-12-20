"""Maps laid over the sites: basins, aquifers and drought. PostGIS says what is in what.

    python -m app.areas     load what is missing

The ingest worker does the same after each pass.
"""

import json
import logging
from collections import defaultdict
from datetime import UTC, date, datetime, timedelta
from typing import Any

import httpx
from sqlalchemy import func, select, text
from sqlalchemy.orm import Session

from app.db import get_engine
from app.history import WEEKS
from app.models import Area, AreaKind, DroughtArea
from app.sources.base import SourceError
from app.sources.http import get_json, make_client

logger = logging.getLogger(__name__)

# The Office of the State Engineer's public maps.
OSE_URL = (
    "https://services2.arcgis.com/qXZbWTdPDbTjl7Dy/arcgis/rest/services"
    "/{}/FeatureServer/0/query"
)
OSE_LAYERS = {
    AreaKind.RIVER_BASIN: ("Surface_Water_Basins", "BSN_LBL"),
    AreaKind.GROUNDWATER_BASIN: ("DeclaredGroundwaterBasins", "Basin"),
    AreaKind.AQUIFER: ("NM_Aquifers_Simplified", "Code_descr"),
}
# The maps rarely change.
AREA_REFRESH = timedelta(days=30)
DROUGHT_URL = "https://droughtmonitor.unl.edu/data/json/usdm_{:%Y%m%d}.json"
DROUGHT_LEVELS = {
    0: "Abnormally dry",
    1: "Moderate drought",
    2: "Severe drought",
    3: "Extreme drought",
    4: "Exceptional drought",
}
# The Tuesday map players could have seen before the first past week.
FIRST_MAP = WEEKS[0] - timedelta(days=6)
# New Mexico, and a little around it. The national map is 14 MB.
BOX = "ST_MakeEnvelope(-109.3, 31.1, -102.7, 37.3, 4326)"

SAVE_AREA = text("""
    INSERT INTO area (kind, name, geom)
    SELECT :kind, :name, ST_Multi(ST_CollectionExtract(ST_UnaryUnion(ST_Collect(
        ST_MakeValid(ST_SetSRID(ST_GeomFromGeoJSON(part), 4326)))), 3))
    FROM unnest(CAST(:parts AS text[])) AS part
    ON CONFLICT (kind, name) DO UPDATE SET geom = excluded.geom, updated_at = now()
    """)
SAVE_DROUGHT = text(f"""
    INSERT INTO drought_area (week, level, geom)
    SELECT :week, :level, geom FROM (
        SELECT ST_Multi(ST_CollectionExtract(ST_MakeValid(ST_ClipByBox2D(
            ST_SetSRID(ST_GeomFromGeoJSON(:shape), 4326), {BOX})), 3)) AS geom
    ) AS clipped
    WHERE NOT ST_IsEmpty(geom)
    ON CONFLICT DO NOTHING
    """)


def refresh_maps(session: Session, client: httpx.Client | None = None) -> None:
    with client or make_client() as client:
        updated = session.scalar(select(func.min(Area.updated_at)))
        if updated is None or datetime.now(UTC) - updated >= AREA_REFRESH:
            load_areas(session, client)
        load_drought(session, client)


def load_areas(session: Session, client: httpx.Client) -> None:
    for kind, (layer, name) in OSE_LAYERS.items():
        found = get_json(
            client,
            OSE_URL.format(layer),
            {
                "where": "1=1",
                "outFields": name,
                "outSR": 4326,
                "f": "geojson",
                # Within about 200 meters, which is finer than the maps are.
                "maxAllowableOffset": 0.002,
                "geometryPrecision": 4,
            },
        )
        # One basin can be several shapes.
        parts = defaultdict(list)
        for feature in found["features"]:
            if feature["geometry"]:
                parts[feature["properties"][name].strip()].append(
                    json.dumps(feature["geometry"])
                )
        if not parts:
            raise SourceError(f"{layer} has no areas")
        for title, shapes in parts.items():
            session.execute(
                SAVE_AREA, {"kind": kind.value, "name": title, "parts": shapes}
            )
        session.commit()
        logger.info("areas: %d of %s", len(parts), kind)


def load_drought(session: Session, client: httpx.Client) -> None:
    """Add the weekly maps we don't have, the newest first."""
    have = set(session.scalars(select(DroughtArea.week).distinct()))
    today = datetime.now(UTC).date()
    week = today - timedelta(days=(today.weekday() - 1) % 7)
    # A map comes out two days after the Tuesday it describes.
    if today - week < timedelta(days=2):
        week -= timedelta(days=7)
    while week >= FIRST_MAP:
        if week not in have:
            _load_map(session, client, week)
        week -= timedelta(days=7)


def _load_map(session: Session, client: httpx.Client, week: date) -> None:
    found = get_json(client, DROUGHT_URL.format(week))
    for feature in found["features"]:
        session.execute(
            SAVE_DROUGHT,
            {
                "week": week,
                "level": feature["properties"]["DM"],
                "shape": json.dumps(feature["geometry"]),
            },
        )
    session.commit()
    logger.info("drought: map of %s", week)


# What is where


def site_areas(session: Session) -> dict[int, dict[AreaKind, str]]:
    """The areas each active site is in, by the site's ID."""
    found: dict[int, dict[AreaKind, str]] = defaultdict(dict)
    for site_id, kind, name in session.execute(text("""
            SELECT site.id, area.kind, area.name
            FROM site JOIN area ON ST_Covers(area.geom, site.geom)
            WHERE site.is_active
            ORDER BY area.name
            """)):
        found[site_id].setdefault(AreaKind(kind), name)
    return found


def site_drought(session: Session, week: date) -> dict[int, int]:
    """The drought level at each active site on one map. Sites without one are out."""
    rows = session.execute(
        text("""
            SELECT site.id, max(level)
            FROM site JOIN drought_area ON ST_Covers(drought_area.geom, site.geom)
            WHERE site.is_active AND week = :week
            GROUP BY site.id
            """),
        {"week": week},
    )
    return {site_id: level for site_id, level in rows}


def drought_weeks(session: Session) -> list[date]:
    """The maps we have, oldest first."""
    weeks = select(DroughtArea.week).distinct().order_by(DroughtArea.week)
    return list(session.scalars(weeks))


def drought_map(session: Session, week: date) -> dict[str, Any]:
    """One map as GeoJSON, the mildest level first."""
    rows = session.execute(
        select(DroughtArea.level, func.ST_AsGeoJSON(DroughtArea.geom, 4))
        .where(DroughtArea.week == week)
        .order_by(DroughtArea.level)
    )
    return {
        "type": "FeatureCollection",
        "week": week,
        "features": [
            {
                "type": "Feature",
                "geometry": json.loads(shape),
                "properties": {"level": level, "name": DROUGHT_LEVELS[level]},
            }
            for level, shape in rows
        ],
    }


def main() -> None:
    logging.basicConfig(
        level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s"
    )
    logging.getLogger("httpx").setLevel(logging.WARNING)
    with Session(get_engine()) as session:
        refresh_maps(session)


if __name__ == "__main__":
    main()
