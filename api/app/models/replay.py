from datetime import date

from sqlalchemy import ForeignKey
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base, TimestampMixin


class SiteWeek(Base):
    """What a site measured in one past game, in the site's unit.

    Replays score from these, so a season of five-minute readings stays out of the
    database. They hold measurements, not points, so a new scoring rule needs no reload.
    """

    __tablename__ = "site_week"

    site_id: Mapped[int] = mapped_column(
        ForeignKey("site.id", ondelete="CASCADE"), primary_key=True
    )
    # The Monday the game started.
    week: Mapped[date] = mapped_column(primary_key=True, index=True)
    first: Mapped[float]
    lowest: Mapped[float]
    highest: Mapped[float]
    total: Mapped[float]


class Replay(TimestampMixin, Base):
    """One player's game over past weeks. A turn is one week."""

    __tablename__ = "replay"

    id: Mapped[int] = mapped_column(primary_key=True)
    player_sub: Mapped[str] = mapped_column(index=True)
    first_week: Mapped[date]
    turns: Mapped[int]
    # The last turn played. Starting a replay plays turn 1.
    turn: Mapped[int]


class ReplayPick(Base):
    """A site in a replay's lineup for one turn."""

    __tablename__ = "replay_pick"

    replay_id: Mapped[int] = mapped_column(
        ForeignKey("replay.id", ondelete="CASCADE"), primary_key=True
    )
    turn: Mapped[int] = mapped_column(primary_key=True)
    site_id: Mapped[int] = mapped_column(ForeignKey("site.id"), primary_key=True)
