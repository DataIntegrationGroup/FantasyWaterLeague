"""Every site's readings as time series: OGC API - Environmental Data Retrieval.

pygeoapi serves them (see ogcapi.py), and this is the plugin it reads from. There is one
collection for each kind of site. Answers are CoverageJSON.
https://docs.ogc.org/is/19-086r6/19-086r6.html
"""

from dataclasses import dataclass
from datetime import UTC, date, datetime, time, timedelta
from typing import Any

from pygeoapi.provider.base import (
    ProviderInvalidQueryError,
    ProviderItemNotFoundError,
)
from pygeoapi.provider.base_edr import BaseEDRProvider
from sqlalchemy import Select, func, select
from sqlalchemy.orm import Session

from app.db import get_engine
from app.models import Observation, Site, SiteType
from app.names import readable_name

# One answer holds at most this many, so nobody can ask for the whole database at once.
MAX_READINGS = 100_000


@dataclass(frozen=True)
class Series:
    """What one collection measures."""

    id: str
    parameter: str
    title: str
    description: str
    # In UCUM, the codes the standard uses.
    unit: str


SERIES = {
    SiteType.RESERVOIR: Series(
        "reservoirs",
        "storage",
        "Reservoir storage",
        "Water stored in New Mexico's big reservoirs, in acre-feet, once a day."
        " Elephant Butte goes back to 1915. From the Bureau of Reclamation and, for"
        " Abiquiu, the Army Corps of Engineers.",
        "[acr_us].[ft_us]",
    ),
    SiteType.SNOW_STATION: Series(
        "snowpack",
        "snow_water_equivalent",
        "Snowpack",
        "Inches of water in the snow on the ground at SNOTEL stations, once a day for"
        " the last ten winters. From the Natural Resources Conservation Service.",
        "[in_i]",
    ),
    SiteType.STREAM_GAUGE: Series(
        "streams",
        "gage_height",
        "Stream levels",
        "Gage height at stream gauges, in feet, since the league began collecting it."
        " From the U.S. Geological Survey, and provisional.",
        "[ft_us]",
    ),
    SiteType.GROUNDWATER_WELL: Series(
        "wells",
        "depth_to_water",
        "Groundwater levels",
        "Feet from the ground down to the water in wells. From the U.S. Geological"
        " Survey and the New Mexico Bureau of Geology.",
        "[ft_us]",
    ),
    SiteType.RAIN_GAUGE: Series(
        "rain",
        "precipitation",
        "Rain",
        "Inches of rain since the reading before, at rain gauges. From the U.S."
        " Geological Survey, the National Weather Service and CoCoRaHS.",
        "[in_i]",
    ),
}


class ReadingsProvider(BaseEDRProvider):
    """The readings of one kind of site, as its `data` says."""

    def __init__(self, provider_def: dict):
        super().__init__(provider_def)
        self.site_type = SiteType(self.data)
        self.series = SERIES[self.site_type]
        self.get_fields()

    def get_fields(self) -> dict:
        self._fields = {
            self.series.parameter: {
                "type": "number",
                "title": self.series.title,
                "description": self.series.description,
                "x-ogc-unit": self.series.unit,
            }
        }
        return self._fields

    def locations(
        self,
        location_id: str | None = None,
        datetime_: str | None = None,
        bbox: list[float] | None = None,
        limit: int | None = None,
        **kwargs: Any,
    ) -> dict[str, Any]:
        """Every site as GeoJSON or, with a location, that site's readings."""
        with Session(get_engine()) as session:
            if location_id is None:
                return self._list(session, self._sites(bbox).limit(limit))
            # A site's ID here is the same as in its record.
            for row in session.execute(self._sites()):
                if row.Site.public_id == location_id:
                    return self._coverages(session, [row], datetime_)[0]
        raise ProviderItemNotFoundError(user_msg=f"No location {location_id}")

    def cube(
        self, bbox: list[float], datetime_: str | None = None, **kwargs: Any
    ) -> dict[str, Any]:
        """The readings of every site in a box."""
        return self._collect(self._sites(bbox), datetime_)

    def area(
        self, wkt: Any, datetime_: str | None = None, **kwargs: Any
    ) -> dict[str, Any]:
        """The readings of every site in a polygon."""
        shape = func.ST_GeomFromText(wkt.wkt, 4326)
        inside = self._sites().where(func.ST_Covers(shape, Site.geom))
        return self._collect(inside, datetime_)

    def _sites(self, bbox: list[float] | None = None) -> Select:
        query = (
            select(
                Site,
                func.ST_X(Site.geom).label("lon"),
                func.ST_Y(Site.geom).label("lat"),
            )
            .where(Site.site_type == self.site_type, Site.is_active)
            .order_by(Site.name, Site.id)
        )
        if bbox:
            # With heights, a box is west, south, lowest, east, north, highest.
            west, south, east, north = (
                bbox if len(bbox) == 4 else (*bbox[:2], *bbox[3:5])
            )
            box = func.ST_MakeEnvelope(west, south, east, north, 4326)
            query = query.where(func.ST_Covers(box, Site.geom))
        return query

    def _list(self, session: Session, query: Select) -> dict[str, Any]:
        return {
            "type": "FeatureCollection",
            "features": [
                {
                    "type": "Feature",
                    "id": row.Site.public_id,
                    "geometry": {"type": "Point", "coordinates": [row.lon, row.lat]},
                    "properties": {
                        "name": readable_name(row.Site.name),
                        "url": row.Site.url,
                        "parameter-name": [self.series.parameter],
                    },
                }
                for row in session.execute(query)
            ],
        }

    def _collect(self, query: Select, when: str | None) -> dict[str, Any]:
        with Session(get_engine()) as session:
            coverages = self._coverages(session, list(session.execute(query)), when)
        return {
            "type": "CoverageCollection",
            "domainType": "PointSeries",
            "parameters": self.get_parameters(),
            "referencing": REFERENCING,
            "coverages": [
                {
                    key: value
                    for key, value in coverage.items()
                    if key not in ("parameters", "@context")
                }
                for coverage in coverages
                if coverage["domain"]["axes"]["t"]["values"]
            ],
        }

    def _coverages(
        self, session: Session, sites: list[Any], when: str | None
    ) -> list[dict[str, Any]]:
        query = (
            select(Observation.site_id, Observation.observed_at, Observation.value)
            .where(Observation.site_id.in_([row.Site.id for row in sites]))
            .order_by(Observation.observed_at)
            .limit(MAX_READINGS + 1)
        )
        start, end = _interval(when)
        if start:
            query = query.where(Observation.observed_at >= start)
        if end:
            query = query.where(Observation.observed_at <= end)
        rows = session.execute(query).all()
        if len(rows) > MAX_READINGS:
            raise ProviderInvalidQueryError(
                user_msg=f"That is more than {MAX_READINGS:,} readings. Ask for a"
                " shorter time or a smaller place."
            )
        times: dict[int, list[str]] = {row.Site.id: [] for row in sites}
        values: dict[int, list[float]] = {row.Site.id: [] for row in sites}
        for site_id, at, value in rows:
            times[site_id].append(f"{at.astimezone(UTC):%Y-%m-%dT%H:%M:%SZ}")
            values[site_id].append(round(value, 4))
        return [
            {
                "@context": "https://covjson.org/context.jsonld",
                "type": "Coverage",
                "id": row.Site.public_id,
                "domain": {
                    "type": "Domain",
                    "domainType": "PointSeries",
                    "axes": {
                        "x": {"values": [row.lon]},
                        "y": {"values": [row.lat]},
                        "t": {"values": times[row.Site.id]},
                    },
                    "referencing": REFERENCING,
                },
                "parameters": self.get_parameters(),
                "ranges": {
                    self.series.parameter: {
                        "type": "NdArray",
                        "dataType": "float",
                        "axisNames": ["t"],
                        "shape": [len(values[row.Site.id])],
                        "values": values[row.Site.id],
                    }
                },
            }
            for row in sites
        ]


REFERENCING = [
    {
        "coordinates": ["x", "y"],
        "system": {
            "type": "GeographicCRS",
            "id": "http://www.opengis.net/def/crs/OGC/1.3/CRS84",
        },
    },
    {
        "coordinates": ["t"],
        "system": {"type": "TemporalRS", "calendar": "Gregorian"},
    },
]


def _interval(when: str | None) -> tuple[datetime | None, datetime | None]:
    """A date, a time, or two with a slash between. An open side is None."""
    if not when:
        return None, None
    first, slash, last = when.partition("/")
    start, end = _instant(first), _instant(last if slash else first)
    if end and len(last if slash else first) == 10:
        end += timedelta(days=1, microseconds=-1)  # All of the last day.
    return start, end


def _instant(text: str) -> datetime | None:
    if text in ("", ".."):
        return None
    try:
        if len(text) == 10:
            return datetime.combine(date.fromisoformat(text), time(), UTC)
        at = datetime.fromisoformat(text)
    except ValueError as error:
        raise ProviderInvalidQueryError(user_msg=f"{text} isn't a date") from error
    return at if at.tzinfo else at.replace(tzinfo=UTC)
