from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base, TimestampMixin


class Team(TimestampMixin, Base):
    """What a player's team is called and looks like."""

    __tablename__ = "team"

    player_sub: Mapped[str] = mapped_column(primary_key=True)
    name: Mapped[str]
    # Names the UI has a colour and a picture for.
    color: Mapped[str]
    emblem: Mapped[str]
