from datetime import date
from enum import StrEnum
from typing import Any

from sqlalchemy import ForeignKey, Index, text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base, TimestampMixin
from app.models.site import str_enum


class MoveKind(StrEnum):
    GUESS = "guess"
    HINT = "hint"
    # Give up on a clue and see an answer.
    REVEAL = "reveal"


class Hunt(TimestampMixin, Base):
    """Five clues. The week's hunt is shared, and any other belongs to one player."""

    __tablename__ = "hunt"

    id: Mapped[int] = mapped_column(primary_key=True)
    # The Monday of the week everyone plays this hunt. Null for a player's own.
    week: Mapped[date | None] = mapped_column(unique=True)
    player_sub: Mapped[str | None] = mapped_column(index=True)
    # app.hunts.Clue, answers included. Kept, so new readings can't change a hunt that
    # has started.
    clues: Mapped[list[dict[str, Any]]] = mapped_column(JSONB)


class HuntMove(TimestampMixin, Base):
    """One thing a player did about one clue, in the order of the ids."""

    __tablename__ = "hunt_move"
    __table_args__ = (
        # A hint or an answer is only asked for once.
        Index(
            "uq_hunt_move_once",
            "hunt_id",
            "player_sub",
            "clue",
            "kind",
            unique=True,
            postgresql_where=text("kind <> 'guess'"),
        ),
        Index(
            "uq_hunt_move_guess",
            "hunt_id",
            "player_sub",
            "clue",
            "site_id",
            unique=True,
        ),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    hunt_id: Mapped[int] = mapped_column(ForeignKey("hunt.id", ondelete="CASCADE"))
    player_sub: Mapped[str]
    # Counted from 0.
    clue: Mapped[int]
    kind: Mapped[MoveKind] = mapped_column(str_enum(MoveKind))
    # The site guessed.
    site_id: Mapped[int | None] = mapped_column(
        ForeignKey("site.id", ondelete="CASCADE")
    )
