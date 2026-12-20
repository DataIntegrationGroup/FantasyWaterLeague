from datetime import datetime

from sqlalchemy import DateTime, ForeignKey
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base


class Observation(Base):
    """One reading, in the site's unit.

    Stream gauges: gage height (ft). Wells: depth to water below ground surface (ft),
    so a rising water table is a falling value. Rain gauges: rain that fell in one
    reporting interval (in), so a total is the sum of the rows. Snow stations: the water
    in the snow on the ground (in). Reservoirs: the water stored (acre-ft).
    """

    __tablename__ = "observation"

    site_id: Mapped[int] = mapped_column(
        ForeignKey("site.id", ondelete="CASCADE"), primary_key=True
    )
    observed_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), primary_key=True
    )
    value: Mapped[float]
    qualifier: Mapped[str | None]
