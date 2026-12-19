"""Scoring rules. Pure functions, so a rule can change without touching the rest.

Streams and wells earn a point for each percent they rose above where they started the
game, at their highest. Rain gauges earn 10 points an inch.
"""

from dataclasses import dataclass
from datetime import datetime, time, timedelta
from zoneinfo import ZoneInfo

from app.models import SiteType

MOUNTAIN = ZoneInfo("America/Denver")
GAME_START = time(17)
GAME_DAYS = 5

POINTS_PER_INCH = 10
# A stream's zero is wherever its gauge was installed, so it can read 0.07 ft, or less
# than zero, and half a foot would be a 600% rise. Below 1 ft, count from 1 ft.
MIN_BASE_FT = 1.0


@dataclass(frozen=True)
class GameWindow:
    """Monday 5 PM to Saturday 5 PM, Mountain Time."""

    start: datetime
    end: datetime


def game_window(at: datetime) -> GameWindow:
    """The game being played at a moment or, between games, the one that just ended."""
    local = at.astimezone(MOUNTAIN)
    monday = local.date() - timedelta(days=local.weekday())
    start = datetime.combine(monday, GAME_START, MOUNTAIN)
    if local < start:
        start -= timedelta(days=7)
    # Adding days to a local time keeps it 5 PM when the clocks change.
    return GameWindow(start, start + timedelta(days=GAME_DAYS))


@dataclass(frozen=True)
class GameReadings:
    """What one site measured during a game, in the site's unit."""

    first: float
    lowest: float
    highest: float
    total: float


def points(site_type: SiteType, readings: GameReadings) -> float:
    """Points for one site. Never negative: a falling site earns nothing."""
    match site_type:
        case SiteType.RAIN_GAUGE:
            return readings.total * POINTS_PER_INCH
        case SiteType.STREAM_GAUGE:
            rise = readings.highest - readings.first
        case SiteType.GROUNDWATER_WELL:
            # Wells report depth to water, so the water is highest at the least depth.
            rise = readings.first - readings.lowest
    return 100 * rise / max(readings.first, MIN_BASE_FT)
