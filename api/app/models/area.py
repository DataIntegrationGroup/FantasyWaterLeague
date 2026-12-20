from datetime import date
from enum import StrEnum

from geoalchemy2 import Geometry, WKBElement
from sqlalchemy import UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base, TimestampMixin
from app.models.site import str_enum


class AreaKind(StrEnum):
    RIVER_BASIN = "river_basin"
    GROUNDWATER_BASIN = "groundwater_basin"
    AQUIFER = "aquifer"


class Area(TimestampMixin, Base):
    """A basin or aquifer on the State Engineer's maps."""

    __tablename__ = "area"
    __table_args__ = (UniqueConstraint("kind", "name"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    kind: Mapped[AreaKind] = mapped_column(str_enum(AreaKind))
    name: Mapped[str]
    geom: Mapped[WKBElement] = mapped_column(Geometry("MULTIPOLYGON", srid=4326))


class DroughtArea(Base):
    """Where one week's U.S. Drought Monitor map shows one level, around New Mexico."""

    __tablename__ = "drought_area"

    # The Tuesday the map describes. It comes out that Thursday.
    week: Mapped[date] = mapped_column(primary_key=True)
    # 0, abnormally dry, to 4, exceptional drought.
    level: Mapped[int] = mapped_column(primary_key=True, autoincrement=False)
    geom: Mapped[WKBElement] = mapped_column(Geometry("MULTIPOLYGON", srid=4326))
