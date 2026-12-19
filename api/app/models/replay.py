from datetime import date

from sqlalchemy import ARRAY, Float, ForeignKey
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base, TimestampMixin


class GameWeek:
    """One site over one game, in the site's unit: the figures scoring needs.

    They are measurements, not points, so a new scoring rule needs no reload.
    """

    site_id: Mapped[int] = mapped_column(
        ForeignKey("site.id", ondelete="CASCADE"), primary_key=True
    )
    # The Monday the game started.
    week: Mapped[date] = mapped_column(primary_key=True, index=True)
    first: Mapped[float]
    lowest: Mapped[float]
    highest: Mapped[float]
    total: Mapped[float]
    # The game in three-hour steps: the highest water in each, or the rain that fell.
    slots: Mapped[list[float | None]] = mapped_column(ARRAY(Float))


class SiteWeek(GameWeek, Base):
    """What a site measured in one past game.

    Replays score from these, so a season of five-minute readings stays out of the
    database.
    """

    __tablename__ = "site_week"


class SiteForecast(GameWeek, Base):
    """What was forecast for a site for one game, when it started."""

    __tablename__ = "site_forecast"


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


class ReplayBet(Base):
    """A bet that a site will beat, or not beat, its line in one turn."""

    __tablename__ = "replay_bet"

    replay_id: Mapped[int] = mapped_column(
        ForeignKey("replay.id", ondelete="CASCADE"), primary_key=True
    )
    turn: Mapped[int] = mapped_column(primary_key=True)
    site_id: Mapped[int] = mapped_column(ForeignKey("site.id"), primary_key=True)
    over: Mapped[bool]
    # In points. Kept, so a newer forecast can't change a bet already made.
    line: Mapped[float]
