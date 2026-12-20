"""The league's catalog: OGC API - Records of its sites, basins and data files.

pygeoapi serves it (see ogcapi.py), and this is the plugin it reads from.
https://docs.ogc.org/is/20-004r1/20-004r1.html

Records of sites and areas come from our database. Records of games, seasons and drought
maps come from the STAC API, and so do the links from a site to its file, so each leads
to a file that exists. There are few enough of all of them to keep in memory and search
there.
"""

import json
import logging
import re
import time
from collections import Counter
from collections.abc import Callable, Iterator
from datetime import UTC, date, datetime
from typing import Any
from urllib.parse import quote, urlencode

import httpx
from pygeoapi.provider.base import (
    BaseProvider,
    ProviderConnectionError,
    ProviderInvalidQueryError,
    ProviderItemNotFoundError,
)
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.areas import DROUGHT_LEVELS, drought_weeks, site_areas, site_drought
from app.db import get_engine
from app.hunts import RIVERS, TOWNS, TYPE_NAMES, Place, miles_to, on_river
from app.models import Area, AreaKind, Site, SiteType, SourceName
from app.names import readable_name
from app.readings import SERIES
from app.settings import get_settings
from app.sources import weaver
from app.sources.http import make_client, next_link
from app.wells import well_records

logger = logging.getLogger(__name__)

Record = dict[str, Any]
STAC_ERRORS = (httpx.HTTPError, ValueError, KeyError, StopIteration)

PARAMETERS = {
    SiteType.STREAM_GAUGE: "Gage height",
    SiteType.GROUNDWATER_WELL: "Depth to water",
    SiteType.RAIN_GAUGE: "Precipitation",
    SiteType.SNOW_STATION: "Snow water equivalent",
    SiteType.RESERVOIR: "Storage",
}
PROVIDERS = {
    SourceName.USGS: ("U.S. Geological Survey", "https://waterdata.usgs.gov"),
    SourceName.OCOTILLO: (
        "New Mexico Bureau of Geology and Mineral Resources",
        "https://geoinfo.nmt.edu",
    ),
    SourceName.NWS: ("National Weather Service", "https://www.weather.gov"),
    SourceName.COCORAHS: ("CoCoRaHS", "https://www.cocorahs.org"),
    SourceName.SNOTEL: (
        "Natural Resources Conservation Service",
        "https://www.nrcs.usda.gov/wps/portal/wcc/home/",
    ),
    SourceName.USACE: ("U.S. Army Corps of Engineers", "https://www.usace.army.mil"),
    SourceName.USBR: ("Bureau of Reclamation", "https://www.usbr.gov"),
}
# The most one page can have (see ogcapi.py), which is more than there are.
MAX_SITES = 2000
TEXT = {"type": "string"}
FIELDS = {
    "q": TEXT,
    "ids": TEXT,
    "externalIds": TEXT,
    "type": TEXT,
    "title": TEXT,
    "description": TEXT,
    "keywords": TEXT,
}
AREA_NAMES = {
    AreaKind.RIVER_BASIN: "River basin",
    AreaKind.GROUNDWATER_BASIN: "Groundwater basin",
    AreaKind.AQUIFER: "Aquifer",
}
SITE_FIELDS = {
    **FIELDS,
    **{name: TEXT for name in ("parameter", "unit", "provider", "drought", *AreaKind)},
}
STATE_ENGINEER = {
    "organization": "New Mexico Office of the State Engineer",
    "roles": ["provider"],
    "links": [
        {"rel": "about", "type": "text/html", "href": "https://www.ose.nm.gov"},
    ],
}


# Making records


def load_sites(session: Session) -> list[Record]:
    """A record of every site the league can use now."""
    rows = session.execute(
        select(Site, func.ST_X(Site.geom), func.ST_Y(Site.geom))
        .where(Site.is_active)
        .order_by(Site.name, Site.id)
    ).all()
    places = [
        Place(site.id, site.site_type, site.name, lon, lat, None)
        for site, lon, lat in rows
    ]
    rivers = {
        place.id: river.name for river in RIVERS for place in on_river(places, river)
    }
    inside = site_areas(session)
    weeks = drought_weeks(session)
    dry = site_drought(session, weeks[-1]) if weeks else {}
    return [
        site_record(
            site,
            place,
            rivers.get(site.id),
            inside.get(site.id, {}),
            # Without a map, nobody can say that it isn't dry.
            DROUGHT_LEVELS.get(dry.get(site.id), "None") if weeks else None,
        )
        for (site, _, _), place in zip(rows, places, strict=True)
    ]


def site_record(
    site: Site,
    place: Place,
    river: str | None,
    areas: dict[AreaKind, str],
    drought: str | None,
) -> Record:
    kind = TYPE_NAMES[site.site_type]
    provider, homepage = PROVIDERS[site.source]
    parameter = PARAMETERS[site.site_type]
    town = min(TOWNS, key=lambda town: miles_to(place, town))
    miles = round(miles_to(place, town))
    description = (
        f"{kind.capitalize()} {'in' if miles < 1 else f'{_miles(miles)} from'} {town},"
        f" New Mexico. {provider} measures {parameter.lower()} here."
    )
    links = [
        {
            "rel": "about",
            "type": "text/html",
            "title": f"This site at {provider}",
            "href": site.url,
        },
        {
            "rel": "related",
            "type": "application/vnd.cov+json",
            "title": "Its readings, from OGC API - Environmental Data Retrieval",
            "href": f"{_collections()}/{SERIES[site.site_type].id}"
            f"/locations/{quote(site.public_id)}",
        },
    ]
    began = site.measured_since
    well = well_records().get((site.source, site.source_id))
    if site.site_type == SiteType.GROUNDWATER_WELL and well:
        began = min(filter(None, (began, well.first_measured)))
        query = {
            "f": "json",
            "source": weaver.AGENCIES[site.source],
            "id": site.source_id,
        }
        links.append(
            {
                "rel": "related",
                "type": "application/geo+json",
                "title": "Hand measurements in Weaver",
                "href": f"{weaver.ITEMS}?{urlencode(query)}",
            }
        )
    return {
        "type": "Feature",
        "id": site.public_id,
        "geometry": {"type": "Point", "coordinates": [place.lon, place.lat]},
        "time": {"interval": [f"{began:%Y-%m-%d}", ".."]} if began else None,
        "properties": {
            "type": site.site_type.value,
            "title": readable_name(site.name),
            "description": description,
            "keywords": [
                kind,
                parameter,
                "New Mexico",
                *filter(None, (river, well and well.aquifer, *areas.values())),
            ],
            "language": {"code": "en"},
            "created": _utc(site.created_at),
            "updated": _utc(site.updated_at),
            "externalIds": [{"scheme": site.source.value, "value": site.source_id}],
            "contacts": [
                {
                    "organization": provider,
                    "roles": ["provider"],
                    "links": [
                        {"rel": "about", "type": "text/html", "href": homepage},
                    ],
                }
            ],
            "parameter": parameter,
            "unit": site.unit,
            "provider": provider,
            **{kind.value: name for kind, name in areas.items()},
            **({"drought": drought} if drought else {}),
        },
        "links": links,
    }


def load_area_records(session: Session) -> list[Record]:
    """A record of every basin and aquifer, with how many sites are in it."""
    inside = Counter(
        (kind, name)
        for areas in site_areas(session).values()
        for kind, name in areas.items()
    )
    rows = session.execute(
        select(Area, func.ST_AsGeoJSON(Area.geom, 4)).order_by(Area.kind, Area.name)
    )
    return [
        area_record(area, json.loads(shape), inside[area.kind, area.name])
        for area, shape in rows
    ]


def area_record(area: Area, geometry: dict[str, Any], sites: int) -> Record:
    kind = AREA_NAMES[area.kind]
    query = urlencode({area.kind.value: area.name, "limit": MAX_SITES}, quote_via=quote)
    return {
        "type": "Feature",
        "id": f"{area.kind.value}-{re.sub(r'[^a-z0-9]+', '-', area.name.lower())}",
        "geometry": geometry,
        "time": None,
        "properties": {
            "type": area.kind.value,
            "title": area.name,
            "description": f"{kind} in New Mexico. {sites:,}"
            f" {'site' if sites == 1 else 'sites'} in Fantasy Water League"
            f" {'is' if sites == 1 else 'are'} in it.",
            "keywords": [kind.lower(), "New Mexico"],
            "language": {"code": "en"},
            "created": _utc(area.created_at),
            "updated": _utc(area.updated_at),
            "contacts": [STATE_ENGINEER],
            "sites": sites,
        },
        "links": [
            {
                "rel": "related",
                "type": "application/geo+json",
                "title": "The sites in it",
                "href": f"{_collections()}/sites/items?{query}",
            }
        ],
    }


def _collections() -> str:
    return f"{get_settings().ogcapi_url.rstrip('/')}/collections"


def load_files() -> list[Record]:
    """A record of every game, season and drought map, newest first."""
    items = _stac_items(
        collections="games,seasons,drought", sortby="-datetime", limit=100
    )
    return [file_record(item) for item in items]


def load_site_files() -> dict[str, list[dict[str, str]]]:
    """Links to each site's own file, by the site's record ID."""
    items = _stac_items(
        collections="sites", fields="id,links,assets,-geometry,-properties", limit=1000
    )
    return {item["id"]: _file_links(item) for item in items}


def _stac_items(**query: str | int) -> Iterator[dict[str, Any]]:
    url: str | None = f"{get_settings().stac_url.rstrip('/')}/search"
    params: dict | None = query
    with make_client() as client:
        while url:
            response = client.get(url, params=params, timeout=15)
            response.raise_for_status()
            page = response.json()
            yield from page["features"]
            url, params = next_link(page), None


def _file_links(item: dict[str, Any]) -> list[dict[str, str]]:
    item_url = next(link["href"] for link in item["links"] if link["rel"] == "self")
    return [
        {
            "rel": "describedby",
            "type": "application/geo+json",
            "title": "The STAC item for this file",
            "href": item_url,
        },
        *(
            {
                "rel": "enclosure",
                "type": asset["type"],
                "title": f"Download as {asset['title']}",
                "href": asset["href"],
            }
            for asset in item["assets"].values()
        ),
    ]


def file_record(item: dict[str, Any]) -> Record:
    about = item["properties"]
    title, rows = about["title"], about["table:row_count"]
    if item["collection"] == "games":
        description = (
            f"{title}: what {rows:,} New Mexico stream gauges, wells and rain gauges"
            " measured in one game of Fantasy Water League, and the points they earned."
        )
    elif item["collection"] == "drought":
        description = (
            f"{title}, from the U.S. Drought Monitor, and the level it shows at"
            f" {rows:,} sites in Fantasy Water League."
        )
    else:
        description = (
            f"A finished season of Fantasy Water League, {title}: the lineup for each"
            " week, the points it earned, and the bets. The player isn't identified."
        )
    return {
        "type": "Feature",
        "id": item["id"],
        "collection": item["collection"],
        "geometry": item["geometry"],
        "time": {"interval": [about["start_datetime"], about["end_datetime"]]},
        "properties": {
            "type": "dataset",
            "title": title,
            "description": description,
            "keywords": ["New Mexico", "streamflow", "groundwater", "precipitation"],
            "language": {"code": "en"},
            "formats": [
                {"name": asset["title"], "mediaType": asset["type"]}
                for asset in item["assets"].values()
            ],
        },
        "links": _file_links(item),
    }


def _miles(miles: int) -> str:
    return f"{miles} mile{'' if miles == 1 else 's'}"


def _utc(at: datetime) -> str:
    return f"{at.astimezone(UTC):%Y-%m-%dT%H:%M:%SZ}"


# Searching them


def matches_text(record: Record, terms: str) -> bool:
    """The standard's q: commas mean or, and spaced words must be together, in order."""
    about = record["properties"]
    texts = [
        about["title"],
        about["description"],
        *about["keywords"],
        *(known["value"] for known in about.get("externalIds", [])),
    ]
    patterns = [
        r"\s+".join(re.escape(word) for word in term.split())
        for term in terms.split(",")
        if term.strip()
    ]
    return not patterns or any(
        re.search(pattern, text, re.IGNORECASE)
        for pattern in patterns
        for text in texts
    )


def matches_property(record: Record, name: str, wanted: str) -> bool:
    """Whether the record has any of some values, separated by commas."""
    # Some names have commas in them.
    values = {wanted, *wanted.split(",")}
    if name == "ids":
        return record["id"] in values
    if name == "externalIds":
        return any(
            known["value"] in values or f"{known['scheme']}:{known['value']}" in values
            for known in record["properties"].get("externalIds", [])
        )
    value = record["properties"].get(name)
    return not values.isdisjoint(value if isinstance(value, list) else [value])


def matches_box(record: Record, box: list[float]) -> bool:
    if not record["geometry"]:
        return False
    # With heights, a box is west, south, lowest, east, north, highest.
    west, south, east, north = box if len(box) == 4 else (*box[:2], *box[3:5])
    points = list(_points(record["geometry"]["coordinates"]))
    lons, lats = [point[0] for point in points], [point[1] for point in points]
    overlaps = min(lons) <= east and max(lons) >= west
    if west > east:  # It crosses the 180th meridian.
        overlaps = min(lons) <= east or max(lons) >= west
    return overlaps and min(lats) <= north and max(lats) >= south


def _points(coordinates: list[Any]) -> Iterator[list[float]]:
    """Every point of a shape, however deeply its rings are nested."""
    if isinstance(coordinates[0], list):
        for part in coordinates:
            yield from _points(part)
    else:
        yield coordinates


def matches_time(record: Record, when: str) -> bool:
    """Whether the record's time and the one asked for have any part in common."""
    if not record["time"]:
        return False
    start, end = record["time"]["interval"]
    first, _, last = when.partition("/")
    if "/" not in when:
        last = first
    return _instant(start, False) <= _instant(last, True) and _instant(
        first, False
    ) <= _instant(end, True)


def _instant(text: str, is_end: bool) -> datetime:
    """A date or time as one instant. An open end is the start or end of time."""
    if text in ("", ".."):
        edge = datetime.max if is_end else datetime.min
        return edge.replace(tzinfo=UTC)
    if len(text) == 10:
        day = datetime.max.time() if is_end else datetime.min.time()
        return datetime.combine(date.fromisoformat(text), day, UTC)
    at = datetime.fromisoformat(text)
    return at if at.tzinfo else at.replace(tzinfo=UTC)


# What pygeoapi calls

KEEP_SECONDS = {"sites": 300, "areas": 300, "files": 300, "site files": 300}
_kept: dict[str, tuple[float, Any]] = {}


def forget() -> None:
    """Load the records again the next time they are asked for."""
    _kept.clear()


def _keep[T](name: str, load: Callable[[], T]) -> T:
    now = time.monotonic()
    if name in _kept and now - _kept[name][0] <= KEEP_SECONDS[name]:
        return _kept[name][1]
    loaded = load()
    _kept[name] = (now, loaded)
    return loaded


def _load_sites() -> list[Record]:
    with Session(get_engine()) as session:
        records = load_sites(session)
    return add_files(records)


def _load_areas() -> list[Record]:
    with Session(get_engine()) as session:
        return load_area_records(session)


def add_files(records: list[Record]) -> list[Record]:
    """Links sites to their files. Without the STAC API they are still worth having."""
    try:
        files = _keep("site files", load_site_files)
    except STAC_ERRORS as error:
        logger.warning("records: no links to the sites' files. %s", error)
        return records
    for record in records:
        record["links"] += files.get(record["id"], [])
    return records


class RecordsProvider(BaseProvider):
    """One catalog: sites, areas or a kind of file, as its `data` says."""

    def __init__(self, provider_def: dict):
        super().__init__(provider_def)
        self.get_fields()

    def get_fields(self) -> dict:
        self._fields = SITE_FIELDS if self.data == "sites" else FIELDS
        return self._fields

    def _records(self) -> list[Record]:
        if self.data == "sites":
            return _keep("sites", _load_sites)
        if self.data == "areas":
            return _keep("areas", _load_areas)
        try:
            files = _keep("files", load_files)
        except STAC_ERRORS as error:
            raise ProviderConnectionError(
                user_msg="The STAC API, which lists these, isn't answering"
            ) from error
        return [record for record in files if record["collection"] == self.data]

    def query(
        self,
        offset: int = 0,
        limit: int = 10,
        resulttype: str = "results",
        bbox: list[float] | None = None,
        datetime_: str | None = None,
        properties: list[tuple[str, str]] | None = None,
        sortby: list[dict[str, str]] | None = None,
        select_properties: list[str] | None = None,
        skip_geometry: bool = False,
        q: str | None = None,
        filterq: Any = None,
        **kwargs: Any,
    ) -> dict[str, Any]:
        if filterq is not None:
            raise ProviderInvalidQueryError(user_msg="This catalog has no filter")
        found = [
            record
            for record in self._records()
            if (not q or matches_text(record, q))
            and (not bbox or matches_box(record, bbox))
            and (not datetime_ or matches_time(record, datetime_))
            and all(matches_property(record, *wanted) for wanted in properties or [])
        ]
        # The first key matters most, so it is sorted by last.
        for key in reversed(sortby or []):
            found.sort(
                key=lambda record: str(_value(record, key["property"])).casefold(),
                reverse=key["order"] == "-",
            )
        page = [] if resulttype == "hits" else found[offset : offset + limit]
        return {
            "type": "FeatureCollection",
            "features": [
                _copy(record, select_properties, skip_geometry) for record in page
            ],
            "numberMatched": len(found),
            "numberReturned": len(page),
        }

    def get(self, identifier: str, **kwargs: Any) -> Record:
        for record in self._records():
            if record["id"] == identifier:
                return _copy(record)
        raise ProviderItemNotFoundError(user_msg=f"No record {identifier}")


def _value(record: Record, name: str) -> Any:
    return record["id"] if name == "ids" else record["properties"].get(name, "")


def _copy(
    record: Record, only: list[str] | None = None, skip_geometry: bool = False
) -> Record:
    """pygeoapi adds links to what it is given, so it can't have the kept record."""
    about = record["properties"]
    return {
        **record,
        "geometry": None if skip_geometry else record["geometry"],
        "properties": {
            name: value for name, value in about.items() if not only or name in only
        },
        "links": list(record["links"]),
    }
