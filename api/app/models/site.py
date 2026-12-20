from datetime import date
from enum import StrEnum

from geoalchemy2 import Geometry, WKBElement
from sqlalchemy import Enum, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base, TimestampMixin


class SourceName(StrEnum):
    USGS = "usgs"
    OCOTILLO = "ocotillo"
    NWS = "nws"
    COCORAHS = "cocorahs"
    SNOTEL = "snotel"
    USACE = "usace"
    USBR = "usbr"


class SiteType(StrEnum):
    STREAM_GAUGE = "stream_gauge"
    GROUNDWATER_WELL = "groundwater_well"
    RAIN_GAUGE = "rain_gauge"
    SNOW_STATION = "snow_station"
    RESERVOIR = "reservoir"


def str_enum(enum: type[StrEnum]) -> Enum:
    """Store a StrEnum by value in a plain varchar, so adding a member needs no DDL."""
    return Enum(
        enum,
        native_enum=False,
        length=32,
        values_callable=lambda members: [member.value for member in members],
    )


class Site(TimestampMixin, Base):
    """A monitoring site a player can roster.

    One physical location that measures two things (a USGS stream gauge with a rain
    bucket) is two sites, because each one scores on its own.
    """

    __tablename__ = "site"
    __table_args__ = (UniqueConstraint("source", "source_id", "site_type"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    source: Mapped[SourceName] = mapped_column(str_enum(SourceName))
    source_id: Mapped[str]
    # What the source needs to find the series, if the ID isn't enough. For USGS and
    # reservoirs it is the time series, and for SNOTEL the station's UTC offset.
    series_id: Mapped[str | None]
    site_type: Mapped[SiteType] = mapped_column(str_enum(SiteType), index=True)
    name: Mapped[str]
    geom: Mapped[WKBElement] = mapped_column(
        Geometry("POINT", srid=4326, spatial_index=False)
    )
    unit: Mapped[str]
    url: Mapped[str]
    # When the source began the series the game reads. None if it does not say.
    measured_since: Mapped[date | None]
    # False once the source stops listing the site. Rows are never deleted, so old
    # games keep their sites.
    is_active: Mapped[bool] = mapped_column(default=True)

    @property
    def public_id(self) -> str:
        """Names the site outside the league. Unlike `id`, every database agrees."""
        return f"{self.source.value}-{self.source_id}-{self.site_type.value}"
