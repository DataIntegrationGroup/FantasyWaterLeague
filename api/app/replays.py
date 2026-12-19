"""Replays: a solo game over weeks that have already happened.

The player picks a lineup at a past Monday and it scores at once for that week. Each
later turn they may trade up to two sites, then the next week scores. Every turn they
may also bet on whether a few sites will beat a line drawn from their forecast.
"""

from collections import Counter
from collections.abc import Collection
from datetime import date, timedelta
from random import Random

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import Replay, ReplayBet, ReplayPick, Site, SiteType, SiteWeek
from app.outlook import outlooks, readings_of
from app.schemas import Outlook
from app.scoring import MAX_POINTS, points

LINEUP = {
    SiteType.STREAM_GAUGE: 6,
    SiteType.GROUNDWATER_WELL: 3,
    SiteType.RAIN_GAUGE: 3,
}
MAX_TRADES = 2
MAX_TURNS = 10
# Weeks players can study before a replay starts.
MIN_STUDY_WEEKS = 2

MAX_BETS = 3
BET_POINTS = 10
# Sites offered for bets each week, by type.
BET_OFFERS = {SiteType.STREAM_GAUGE: 3, SiteType.RAIN_GAUGE: 3}
# A line is halfway between a site's forecast and its usual week, times this. GFS sees
# about twice the rain that falls on a New Mexico gauge, and dry weeks are common.
LINE_SCALE = {SiteType.STREAM_GAUGE: 1.0, SiteType.RAIN_GAUGE: 0.6}
# Below this the least ripple would beat the line.
MIN_LINE = 1.0


class RuleError(Exception):
    """The player asked for something the rules don't allow."""


def start_weeks(session: Session) -> dict[date, int]:
    """Weeks a replay can start, each with how many turns it would have.

    The weeks before have to be loaded too, so players have something to go on.
    """
    loaded = set(session.scalars(select(SiteWeek.week).distinct()))
    starts = {}
    for week in sorted(loaded):
        before = {
            week - timedelta(weeks=back) for back in range(1, MIN_STUDY_WEEKS + 1)
        }
        if before <= loaded:
            turns = 1
            while turns < MAX_TURNS and week + timedelta(weeks=turns) in loaded:
                turns += 1
            starts[week] = turns
    return starts


def week_points(
    session: Session, week: date, site_ids: Collection[int] | None = None
) -> dict[int, float]:
    """Points by site. Sites without readings that week are left out."""
    query = (
        select(SiteWeek, Site.site_type)
        .join(Site, Site.id == SiteWeek.site_id)
        .where(SiteWeek.week == week)
    )
    if site_ids is not None:
        query = query.where(SiteWeek.site_id.in_(site_ids))
    return {
        row.site_id: round(
            points(site_type, readings_of(row)),
            2,
        )
        for row, site_type in session.execute(query)
    }


def pool(session: Session, week: date) -> dict[int, Outlook]:
    """Sites to pick from: the ones that reported the week before."""
    last = week - timedelta(weeks=1)
    return {
        site_id: outlook
        for site_id, outlook in outlooks(session, week).items()
        if outlook.weeks[-1].week == last
    }


def bet_offers(
    session: Session, week: date, choices: dict[int, Outlook]
) -> dict[int, float]:
    """The week's bets: a line in points by site, the same ones for every player."""
    forecast = {
        site_id: outlook for site_id, outlook in choices.items() if outlook.forecast
    }
    lines: dict[int, float] = {}
    by_type: dict[SiteType, list[int]] = {}
    for site in session.scalars(
        select(Site).where(Site.id.in_(forecast)).order_by(Site.source_id)
    ):
        outlook = forecast[site.id]
        middle = (outlook.forecast.points + outlook.usual.points) / 2
        line = round(middle * LINE_SCALE[site.site_type], 1)
        # A line at the cap could never be beaten.
        if MIN_LINE <= line < MAX_POINTS:
            lines[site.id] = line
            by_type.setdefault(site.site_type, []).append(site.id)
    offers = {}
    for site_type, count in BET_OFFERS.items():
        site_ids = by_type.get(site_type, [])
        for site_id in Random(str(week)).sample(site_ids, min(count, len(site_ids))):
            offers[site_id] = lines[site_id]
    return offers


def bets_for(session: Session, replay: Replay) -> dict[int, list[ReplayBet]]:
    """The replay's bets by turn."""
    bets: dict[int, list[ReplayBet]] = {}
    for bet in session.scalars(
        select(ReplayBet)
        .where(ReplayBet.replay_id == replay.id)
        .order_by(ReplayBet.turn, ReplayBet.site_id)
    ):
        bets.setdefault(bet.turn, []).append(bet)
    return bets


def week_of(replay: Replay, turn: int) -> date:
    return replay.first_week + timedelta(weeks=turn - 1)


def lineup(session: Session, replay: Replay, turn: int) -> set[int]:
    return set(
        session.scalars(
            select(ReplayPick.site_id).where(
                ReplayPick.replay_id == replay.id, ReplayPick.turn == turn
            )
        )
    )


def start(
    session: Session,
    player_sub: str,
    first_week: date,
    site_ids: list[int],
    bets: Collection[tuple[int, bool]] = (),
) -> Replay:
    """Start a replay and play its first turn."""
    turns = start_weeks(session).get(first_week)
    if turns is None:
        raise RuleError("A replay can't start that week")
    _check_lineup(session, first_week, site_ids)
    priced = _price_bets(session, first_week, bets)
    replay = Replay(player_sub=player_sub, first_week=first_week, turns=turns, turn=1)
    session.add(replay)
    session.flush()
    _save_lineup(session, replay, set(site_ids))
    _save_bets(session, replay, priced)
    return replay


def play(
    session: Session,
    replay: Replay,
    turn: int,
    trades: list[tuple[int, int]],
    bets: Collection[tuple[int, bool]] = (),
) -> None:
    """Make the trades, as (drop, add) pairs, and the bets, and play the next turn.

    The caller holds a lock on the replay's row. `turn` is the one the player thinks
    they are playing, so a double click can't play two.
    """
    if replay.turn >= replay.turns:
        raise RuleError("This replay is finished")
    if turn != replay.turn + 1:
        raise RuleError("That turn was already played")
    if len(trades) > MAX_TRADES:
        raise RuleError(f"You can trade at most {MAX_TRADES} sites a turn")

    current = lineup(session, replay, replay.turn)
    dropped = {drop for drop, _ in trades}
    added = [add for _, add in trades]
    if len(dropped) != len(trades) or not dropped <= current:
        raise RuleError("You can only trade away sites in your lineup")
    if current.intersection(added):
        raise RuleError("You already have that site")
    site_ids = [*(current - dropped), *added]
    if trades:
        # A site you keep may have gone quiet. One you add has to have been reporting.
        _check_reported(session, week_of(replay, replay.turn), added)
        _check_types(session, site_ids)
    priced = _price_bets(session, week_of(replay, turn), bets)
    replay.turn += 1
    _save_lineup(session, replay, set(site_ids))
    _save_bets(session, replay, priced)


def _save_lineup(session: Session, replay: Replay, site_ids: set[int]) -> None:
    session.add_all(
        ReplayPick(replay_id=replay.id, turn=replay.turn, site_id=site_id)
        for site_id in site_ids
    )
    session.flush()


def _price_bets(
    session: Session, week: date, bets: Collection[tuple[int, bool]]
) -> list[ReplayBet]:
    """Check (site, over) pairs and give each its line."""
    if not bets:
        return []
    if len(bets) > MAX_BETS:
        raise RuleError(f"You can make at most {MAX_BETS} bets a turn")
    if len({site_id for site_id, _ in bets}) != len(bets):
        raise RuleError("You can only bet on a site once")
    offers = bet_offers(session, week, pool(session, week))
    if any(site_id not in offers for site_id, _ in bets):
        raise RuleError("That site isn't one of this week's bets")
    return [
        ReplayBet(site_id=site_id, over=over, line=offers[site_id])
        for site_id, over in bets
    ]


def _save_bets(session: Session, replay: Replay, bets: list[ReplayBet]) -> None:
    for bet in bets:
        bet.replay_id, bet.turn = replay.id, replay.turn
    session.add_all(bets)
    session.flush()


def _check_lineup(session: Session, first_week: date, site_ids: list[int]) -> None:
    _check_types(session, site_ids)
    _check_reported(session, first_week - timedelta(weeks=1), site_ids)


def _check_types(session: Session, site_ids: list[int]) -> None:
    types = session.scalars(select(Site.site_type).where(Site.id.in_(site_ids)))
    if len(set(site_ids)) != len(site_ids) or Counter(types) != LINEUP:
        raise RuleError("A lineup is 6 stream gauges, 3 wells and 3 rain gauges")


def _check_reported(session: Session, week: date, site_ids: list[int]) -> None:
    """Players may only add sites they can see, the ones that reported last week."""
    if len(week_points(session, week, site_ids)) != len(set(site_ids)):
        raise RuleError("That site had no readings the week before")
