"""Scoring rules. Pure functions, so a rule can change without touching the rest.

Streams, wells and reservoirs earn a point for each percent they rose above where they
started the game, at their highest. Rain gauges earn 10 points an inch, and snow
stations the same for each inch of water their snow gained. No site earns more than 100.
"""

from collections.abc import Iterable
from dataclasses import dataclass
from datetime import date, datetime, time, timedelta
from math import ceil
from typing import Protocol
from zoneinfo import ZoneInfo

from app.models import SiteType

MOUNTAIN = ZoneInfo("America/Denver")
GAME_START = time(17)
GAME_DAYS = 5
# A game is followed in three-hour steps.
SLOT = timedelta(hours=3)
SLOTS = GAME_DAYS * 24 // 3

POINTS_PER_INCH = 10
# Keeps one bad sensor from deciding a game.
MAX_POINTS = 100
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
    if local < game_starting(monday).start:
        monday -= timedelta(days=7)
    return game_starting(monday)


def game_starting(monday: date) -> GameWindow:
    start = datetime.combine(monday, GAME_START, MOUNTAIN)
    # Adding days to a local time keeps it 5 PM when the clocks change.
    return GameWindow(start, start + timedelta(days=GAME_DAYS))


@dataclass(frozen=True)
class GameReadings:
    """What one site measured during a game, in the site's unit."""

    first: float
    lowest: float
    highest: float
    total: float


class TimedValue(Protocol):
    observed_at: datetime
    value: float


@dataclass(frozen=True)
class Summary:
    """One site over one game."""

    readings: GameReadings
    # Three-hour steps: the highest water in each, or the rain that fell. None where
    # the site was quiet.
    slots: list[float | None]


def summarize(
    site_type: SiteType, readings: Iterable[TimedValue], window: GameWindow
) -> Summary | None:
    """Boil a site's readings down to one game. None if it had none then."""
    values = {
        # Sources send whole numbers as integers, and Postgres wants one or the other.
        reading.observed_at: float(reading.value)
        for reading in readings
        if window.start < reading.observed_at <= window.end
    }
    if not values:
        return None
    slots: list[list[float]] = [[] for _ in range(SLOTS)]
    for at, value in values.items():
        # A slot includes its end.
        slots[ceil((at - window.start) / SLOT) - 1].append(value)
    keep = {
        SiteType.RAIN_GAUGE: sum,
        SiteType.STREAM_GAUGE: max,
        SiteType.GROUNDWATER_WELL: min,
        SiteType.SNOW_STATION: max,
        SiteType.RESERVOIR: max,
    }[site_type]
    return Summary(
        GameReadings(
            first=values[min(values)],
            lowest=min(values.values()),
            highest=max(values.values()),
            total=sum(values.values()),
        ),
        [keep(slot) if slot else None for slot in slots],
    )


def running_points(
    site_type: SiteType, first: float, slots: Iterable[float | None]
) -> list[float]:
    """Points at the end of each slot. The last one is the score for the game."""
    so_far: list[float] = []
    earned = []
    for value in slots:
        if value is not None:
            so_far.append(value)
        if not so_far:
            earned.append(0.0)
            continue
        readings = GameReadings(first, min(so_far), max(so_far), sum(so_far))
        earned.append(round(points(site_type, readings), 2))
    return earned


def points(site_type: SiteType, readings: GameReadings) -> float:
    """Points for one site. Never negative: a falling site earns nothing."""
    swing = change(site_type, readings)
    if site_type in (SiteType.RAIN_GAUGE, SiteType.SNOW_STATION):
        earned = swing * POINTS_PER_INCH
    else:
        earned = 100 * swing / max(readings.first, MIN_BASE_FT)
    return min(earned, MAX_POINTS)


def change(site_type: SiteType, readings: GameReadings) -> float:
    """What points are paid for, in the site's unit: how far it rose, or rain."""
    match site_type:
        case SiteType.RAIN_GAUGE:
            return readings.total
        case SiteType.STREAM_GAUGE | SiteType.SNOW_STATION | SiteType.RESERVOIR:
            return readings.highest - readings.first
        case SiteType.GROUNDWATER_WELL:
            # Wells report depth to water, so the water is highest at the least depth.
            return readings.first - readings.lowest
