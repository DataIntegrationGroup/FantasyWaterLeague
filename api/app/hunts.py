"""Scavenger hunts: five clues about real sites, solved by finding a site that fits.

A clue's answers are worked out once, when the hunt is made.
"""

import re
from collections.abc import Callable
from dataclasses import asdict, dataclass, field
from datetime import date
from math import asin, cos, pi, radians, sin, sqrt
from random import Random
from typing import Any, Literal

from sqlalchemy import func, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from app.models import Hunt, HuntMove, MoveKind, Site, SiteType, SiteWeek
from app.outlook import readings_of
from app.scoring import change
from app.wells import WellRecord, well_records

CLUE_POINTS = 20
# What a wrong guess or a hint takes off.
PENALTY = 5

NEAR_MILES = 10
# How far around a town a clue reaches when it asks players to compare sites, and how
# many there can be to look through.
AREA_MILES = 40
MIN_AROUND = 8
MAX_AROUND = 25
# A hint's circle is tighter where the clue already names a town.
HINT_MILES = {
    "near": 8,
    "top_week": 10,
    "river": 30,
    "record": 10,
    "depth": 10,
    "drop": 10,
}
MILES_PER_DEGREE = 69
# A clue with more answers than this would solve itself.
MAX_ANSWERS = 25
TOP_SITES = 3
# How often to draw a clue again when it lands where another one is.
TRIES = 5

TOWNS = {
    "Alamogordo": (-105.96, 32.90),
    "Albuquerque": (-106.65, 35.08),
    "Carlsbad": (-104.23, 32.42),
    "Clayton": (-103.18, 36.45),
    "Clovis": (-103.21, 34.40),
    "Deming": (-107.76, 32.27),
    "Farmington": (-108.22, 36.73),
    "Gallup": (-108.74, 35.53),
    "Las Cruces": (-106.78, 32.31),
    "Las Vegas": (-105.22, 35.59),
    "Los Alamos": (-106.30, 35.88),
    "Raton": (-104.44, 36.90),
    "Roswell": (-104.52, 33.39),
    "Ruidoso": (-105.67, 33.33),
    "Santa Fe": (-105.94, 35.69),
    "Santa Rosa": (-104.68, 34.94),
    "Silver City": (-108.28, 32.77),
    "Socorro": (-106.89, 34.06),
    "Taos": (-105.57, 36.41),
    "Truth or Consequences": (-107.25, 33.13),
    "Tucumcari": (-103.73, 35.17),
}


@dataclass(frozen=True)
class River:
    name: str
    pattern: str
    # Which way it runs through New Mexico, as degrees of longitude and latitude.
    flow: tuple[int, int]


RIVERS = [
    River("Animas River", r"ANIMAS R", (0, -1)),
    River("Canadian River", r"CANADIAN R", (0, -1)),
    River("Gila River", r"GILA R", (0, -1)),
    River("Pecos River", r"PECOS R", (0, -1)),
    River("Rio Chama", r"RIO CHAMA", (0, -1)),
    River("Rio Grande", r"RIO GRANDE(?! DEL)", (0, -1)),
    River("San Juan River", r"SAN JUAN R", (-1, 0)),
]

TYPE_NAMES = {
    SiteType.STREAM_GAUGE: "stream gauge",
    SiteType.GROUNDWATER_WELL: "well",
    SiteType.RAIN_GAUGE: "rain gauge",
    SiteType.SNOW_STATION: "snow station",
    SiteType.RESERVOIR: "reservoir",
}


class MoveError(Exception):
    """The player asked for something the hunt doesn't allow."""


@dataclass(frozen=True)
class Place:
    """A site, where it is, and its well record if it has one."""

    id: int
    site_type: SiteType
    name: str
    lon: float
    lat: float
    record: WellRecord | None


@dataclass(frozen=True)
class Clue:
    """Kept as JSON with its hunt."""

    kind: Literal["near", "river", "record", "depth", "drop", "top_week"]
    text: str
    site_type: str
    answers: list[int]
    # A site that fits, shown to a player who gives up.
    example: int
    # The circle a hint draws around that site: its center, and miles to its edge.
    hint: dict[str, Any]
    # What the kind needs to explain a guess.
    about: dict[str, Any] = field(default_factory=dict)


# Clues


def make_clues(session: Session, rng: Random) -> list[Clue]:
    """Five clues, from finding a place on the map to reading the records."""
    places = find_places(session)
    wells = rng.sample([_record_clue, _depth_clue, _drop_clue], 3)
    weeks = rng.sample([SiteType.STREAM_GAUGE, SiteType.RAIN_GAUGE], 2)
    makers: list[list[Callable[[], Clue | None]]] = [
        [lambda: _near_clue(places, rng)],
        [lambda: _river_clue(places, rng)],
        [lambda make=make: make(places, rng) for make in wells],
        [
            lambda kind=kind: _top_week_clue(session, places, kind, rng)
            for kind in weeks
        ],
    ]
    # The second well clue comes from the kinds the first one left.
    makers.insert(3, makers[2][1:])
    clues: list[Clue] = []
    for options in makers:
        tries = [clue for make in options * TRIES if (clue := make())]
        # Rather a new place each time, so one find doesn't solve two clues.
        fresh = [clue for clue in tries if not any(_overlap(clue, c) for c in clues)]
        seen = {clue.text for clue in clues}
        clue = next((clue for clue in fresh or tries if clue.text not in seen), None)
        if clue:
            clues.append(clue)
    return clues


def _overlap(one: Clue, other: Clue) -> bool:
    towns = one.about.get("town"), other.about.get("town")
    same_town = towns[0] is not None and towns[0] == towns[1]
    return same_town or not set(one.answers).isdisjoint(other.answers)


def _near_clue(places: list[Place], rng: Random) -> Clue | None:
    options = []
    for town in TOWNS:
        for site_type, name in TYPE_NAMES.items():
            found = [
                place
                for place in places
                if place.site_type == site_type and miles_to(place, town) <= NEAR_MILES
            ]
            if 0 < len(found) <= MAX_ANSWERS:
                options.append((town, site_type, name, found))
    if not options:
        return None
    town, site_type, name, found = rng.choice(options)
    return _clue(
        "near",
        f"Find a {name} within {NEAR_MILES} miles of {town}.",
        found,
        rng,
        {"town": town},
    )


def _river_clue(places: list[Place], rng: Random) -> Clue | None:
    options = [
        (river, gauges)
        for river in RIVERS
        if len(gauges := on_river(places, river)) >= 3
    ]
    if not options:
        return None
    river, gauges = rng.choice(options)
    downstream = rng.random() < 0.5
    last = (max if downstream else min)(gauges, key=lambda gauge: _along(gauge, river))
    way = "downstream" if downstream else "upstream"
    return _clue(
        "river",
        f"Find the stream gauge farthest {way} on the {river.name} in New Mexico.",
        [last],
        rng,
        {"river": river.name, "way": way},
    )


def _record_clue(places: list[Place], rng: Random) -> Clue | None:
    return _threshold_clue(
        "record",
        places,
        rng,
        [10, 15, 20, 25, 30, 40],
        lambda record, years: record.years >= years,
        "find a well that has been measured for {} years or more",
    )


def _depth_clue(places: list[Place], rng: Random) -> Clue | None:
    return _threshold_clue(
        "depth",
        places,
        rng,
        [100, 200, 300, 400, 500],
        lambda record, feet: record.last_depth > feet,
        "find a well where the water is more than {} feet down",
    )


def _drop_clue(places: list[Place], rng: Random) -> Clue | None:
    return _threshold_clue(
        "drop",
        places,
        rng,
        [5, 10, 20, 30, 50],
        lambda record, feet: record.drop > feet,
        "find a well where the water has dropped more than {} feet"
        " since it was first measured",
    )


def _threshold_clue(
    kind: Literal["record", "depth", "drop"],
    places: list[Place],
    rng: Random,
    limits: list[int],
    fits: Callable[[WellRecord, int], bool],
    text: str,
) -> Clue | None:
    wells = [place for place in places if place.record]
    options = []
    for town, around in _areas(wells):
        for limit in limits:
            found = [well for well in around if fits(well.record, limit)]
            if 0 < len(found) <= len(around) / 3:
                options.append((town, limit, found))
    if not options:
        return None
    town, limit, found = rng.choice(options)
    return _clue(
        kind,
        f"Within {AREA_MILES} miles of {town}, {text.format(limit)}.",
        found,
        rng,
        {"town": town},
    )


def _areas(places: list[Place]) -> list[tuple[str, list[Place]]]:
    """Towns with enough sites around them to compare, but not too many."""
    areas = []
    for town in TOWNS:
        around = [place for place in places if miles_to(place, town) <= AREA_MILES]
        if MIN_AROUND <= len(around) <= MAX_AROUND:
            areas.append((town, around))
    return areas


def _top_week_clue(
    session: Session, places: list[Place], site_type: SiteType, rng: Random
) -> Clue | None:
    weeks = session.scalars(
        select(SiteWeek.week).distinct().order_by(SiteWeek.week)
    ).all()
    if not weeks:
        return None
    week = rng.choice(weeks)
    rows = {
        row.site_id: round(change(site_type, readings_of(row)), 2)
        for row in session.scalars(select(SiteWeek).where(SiteWeek.week == week))
    }
    read = [
        place for place in places if place.site_type == site_type and place.id in rows
    ]
    options = []
    for town, around in _areas(read):
        around.sort(key=lambda place: -rows[place.id])
        if 0 < rows[around[TOP_SITES - 1].id] > rows[around[-1].id]:
            options.append((town, around))
    if not options:
        return None
    town, ranked = rng.choice(options)
    # Ties for third count too.
    least = rows[ranked[TOP_SITES - 1].id]
    found = [place for place in ranked if rows[place.id] >= least]
    what = (
        "rain gauges that caught the most rain"
        if site_type == SiteType.RAIN_GAUGE
        else "stream gauges that rose the most"
    )
    return _clue(
        "top_week",
        f"Within {AREA_MILES} miles of {town}, find one of the {TOP_SITES} {what}"
        f" in the week of {week:%B} {week.day}.",
        found,
        rng,
        {"week": week.isoformat(), "least": least, "town": town},
    )


def _clue(
    kind: Literal["near", "river", "record", "depth", "drop", "top_week"],
    text: str,
    found: list[Place],
    rng: Random,
    about: dict[str, Any] | None = None,
) -> Clue:
    example = rng.choice(found)
    miles = HINT_MILES[kind]
    # Off center, so the middle of the circle isn't the answer.
    away, angle = miles * rng.uniform(0.2, 0.8), rng.uniform(0, 2 * pi)
    lat = example.lat + away * sin(angle) / MILES_PER_DEGREE
    lon = example.lon + away * cos(angle) / (MILES_PER_DEGREE * cos(radians(lat)))
    return Clue(
        kind=kind,
        text=text,
        site_type=example.site_type,
        answers=[place.id for place in found],
        example=example.id,
        hint={"coordinates": [round(lon, 3), round(lat, 3)], "miles": miles},
        about=about or {},
    )


# Facts about sites


def find_places(session: Session) -> list[Place]:
    """The sites players can see on the map."""
    return [_place(*row) for row in session.execute(_PLACES.where(Site.is_active))]


_PLACES = select(Site, func.ST_X(Site.geom), func.ST_Y(Site.geom)).order_by(Site.id)


def _place(site: Site, lon: float, lat: float) -> Place:
    record = None
    if site.site_type == SiteType.GROUNDWATER_WELL:
        record = well_records().get((site.source, site.source_id))
    return Place(site.id, site.site_type, site.name, lon, lat, record)


def miles_to(place: Place, town: str) -> float:
    lon, lat = TOWNS[town]
    north, east = radians(place.lat - lat) / 2, radians(place.lon - lon) / 2
    part = sin(north) ** 2 + cos(radians(lat)) * cos(radians(place.lat)) * (
        sin(east) ** 2
    )
    return 2 * 3959 * asin(sqrt(part))


def on_river(places: list[Place], river: River) -> list[Place]:
    return [
        place
        for place in places
        if place.site_type == SiteType.STREAM_GAUGE
        and re.match(rf"(?:{river.pattern})(?:IVER)?\b", place.name.upper())
    ]


def _along(place: Place, river: River) -> float:
    """Grows downstream."""
    return place.lon * river.flow[0] + place.lat * river.flow[1]


def explain(session: Session, clue: Clue, site_id: int) -> str:
    """What the site has to say about the clue, right or wrong."""
    place = _place(*session.execute(_PLACES.where(Site.id == site_id)).one())
    if place.site_type != clue.site_type:
        return f"That's a {TYPE_NAMES[place.site_type]}."
    correct = site_id in clue.answers
    if (town := area_of(clue)) and miles_to(place, town) > AREA_MILES:
        return _distance(place, town)
    record = place.record
    match clue.kind:
        case "near":
            town = clue.about["town"]
            miles = miles_to(place, town)
            away = (
                "less than a mile" if miles < 1 else f"{_count(round(miles), 'mile')}"
            )
            return f"It's {away} from {town}."
        case "river":
            river, way = clue.about["river"], clue.about["way"]
            if correct:
                return f"No gauge on the {river} is farther {way}."
            if place in on_river([place], _river(river)):
                return f"There's a gauge farther {way} on the {river}."
            return f"It isn't on the {river}."
        case "top_week":
            week = date.fromisoformat(clue.about["week"])
            row = session.get(SiteWeek, (site_id, week))
            if row is None:
                return "It has no readings from that week."
            found = change(place.site_type, readings_of(row))
            did = (
                f"It caught {found:.2f} inches of rain that week"
                if place.site_type == SiteType.RAIN_GAUGE
                else f"It rose {found:.2f} feet that week"
            )
            if correct:
                return f"{did}."
            return f"{did}. The top {TOP_SITES} had {clue.about['least']:.2f} or more."
    if record is None:
        return "It has no record of hand measurements."
    match clue.kind:
        case "record":
            first, last = record.first_measured.year, record.last_measured.year
            if first == last:
                return f"It was only measured in {first}."
            return (
                f"It was measured from {first} to {last},"
                f" which is {_count(record.years, 'year')}."
            )
        case "depth":
            return f"The water is {record.last_depth:.0f} feet down."
        case _:
            moved = "dropped" if record.drop > 0 else "risen"
            return (
                f"The water has {moved} {abs(record.drop):.1f} feet"
                f" since {record.first_measured.year}."
            )


def _river(name: str) -> River:
    return next(river for river in RIVERS if river.name == name)


def area_of(clue: Clue) -> str | None:
    """The town a clue tells players to look around, if it has them compare sites."""
    return None if clue.kind == "near" else clue.about.get("town")


def _distance(place: Place, town: str) -> str:
    miles = miles_to(place, town)
    away = "less than a mile" if miles < 1 else _count(round(miles), "mile")
    return f"It's {away} from {town}."


def _count(number: int, unit: str) -> str:
    return f"{number} {unit}" if number == 1 else f"{number} {unit}s"


# Playing


def weekly_hunt(session: Session, week: date) -> Hunt | None:
    """The hunt everyone plays that week, made when the first player asks."""
    query = select(Hunt).where(Hunt.week == week)
    if hunt := session.scalar(query):
        return hunt
    clues = make_clues(session, Random(week.isoformat()))
    if not clues:
        return None
    # Two players can ask at once. The first one's hunt stands.
    session.execute(
        insert(Hunt)
        .values(week=week, clues=[asdict(clue) for clue in clues])
        .on_conflict_do_nothing()
    )
    return session.scalar(query)


def new_hunt(session: Session, player_sub: str) -> Hunt:
    clues = make_clues(session, Random())
    if not clues:
        raise MoveError("There are no sites to hunt for yet")
    hunt = Hunt(player_sub=player_sub, clues=[asdict(clue) for clue in clues])
    session.add(hunt)
    session.flush()
    return hunt


def clues_of(hunt: Hunt) -> list[Clue]:
    return [Clue(**clue) for clue in hunt.clues]


def moves_of(session: Session, hunt: Hunt, player_sub: str) -> list[HuntMove]:
    return list(
        session.scalars(
            select(HuntMove)
            .where(HuntMove.hunt_id == hunt.id, HuntMove.player_sub == player_sub)
            .order_by(HuntMove.id)
        )
    )


@dataclass(frozen=True)
class Progress:
    """How a player is doing on one clue."""

    status: Literal["open", "solved", "revealed"]
    points: int


def progress(clue: Clue, moves: list[HuntMove]) -> Progress:
    """From the player's moves on that clue."""
    if any(move.kind == MoveKind.REVEAL for move in moves):
        return Progress("revealed", 0)
    solved = any(move.site_id in clue.answers for move in moves)
    points = max(CLUE_POINTS - PENALTY * (len(moves) - solved), 0)
    return Progress("solved" if solved else "open", points)


def all_progress(hunt: Hunt, moves: list[HuntMove]) -> list[Progress]:
    """For every clue up to the one the player is on."""
    found = []
    for number, clue in enumerate(clues_of(hunt)):
        found.append(progress(clue, [move for move in moves if move.clue == number]))
        if found[-1].status == "open":
            break
    return found


def earned(found: list[Progress]) -> int:
    return sum(clue.points for clue in found if clue.status == "solved")


def move(
    session: Session,
    hunt: Hunt,
    player_sub: str,
    number: int,
    kind: MoveKind,
    site_id: int | None,
) -> None:
    """Guess, take a hint or give up on the clue the player is on."""
    moves = moves_of(session, hunt, player_sub)
    found = all_progress(hunt, moves)
    if number != len(found) - 1 or found[-1].status != "open":
        raise MoveError("You aren't on that clue")
    if (kind == MoveKind.GUESS) != (site_id is not None):
        raise MoveError("A guess needs a site, and nothing else does")
    if site_id is not None and session.get(Site, site_id) is None:
        raise MoveError("There is no such site")
    made = {(move.kind, move.site_id) for move in moves if move.clue == number}
    # Asking again, as a double click does, changes nothing.
    if (kind, site_id) not in made:
        session.add(
            HuntMove(
                hunt_id=hunt.id,
                player_sub=player_sub,
                clue=number,
                kind=kind,
                site_id=site_id,
            )
        )
        session.flush()
