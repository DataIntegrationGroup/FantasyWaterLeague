"""Replays: a solo game over weeks that have already happened.

The player picks a lineup at a past Monday and it scores at once for that week. Each
later turn they may trade up to two sites, then the next week scores.
"""

from collections import Counter
from collections.abc import Collection
from datetime import date, timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import Replay, ReplayPick, Site, SiteType, SiteWeek
from app.scoring import GameReadings, points

LINEUP = {
    SiteType.STREAM_GAUGE: 6,
    SiteType.GROUNDWATER_WELL: 3,
    SiteType.RAIN_GAUGE: 3,
}
MAX_TRADES = 2
MAX_TURNS = 10


class RuleError(Exception):
    """The player asked for something the rules don't allow."""


def start_weeks(session: Session) -> dict[date, int]:
    """Weeks a replay can start, each with how many turns it would have.

    The week before has to be loaded too, so players have something to go on.
    """
    loaded = set(session.scalars(select(SiteWeek.week).distinct()))
    starts = {}
    for week in sorted(loaded):
        if week - timedelta(weeks=1) in loaded:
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
            points(
                site_type,
                GameReadings(row.first, row.lowest, row.highest, row.total),
            ),
            2,
        )
        for row, site_type in session.execute(query)
    }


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
    session: Session, player_sub: str, first_week: date, site_ids: list[int]
) -> Replay:
    """Start a replay and play its first turn."""
    turns = start_weeks(session).get(first_week)
    if turns is None:
        raise RuleError("A replay can't start that week")
    _check_lineup(session, first_week, site_ids)
    replay = Replay(player_sub=player_sub, first_week=first_week, turns=turns, turn=1)
    session.add(replay)
    session.flush()
    _save_lineup(session, replay, set(site_ids))
    return replay


def play(
    session: Session, replay: Replay, turn: int, trades: list[tuple[int, int]]
) -> None:
    """Make the trades, as (drop, add) pairs, and play the next turn.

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
    replay.turn += 1
    _save_lineup(session, replay, set(site_ids))


def _save_lineup(session: Session, replay: Replay, site_ids: set[int]) -> None:
    session.add_all(
        ReplayPick(replay_id=replay.id, turn=replay.turn, site_id=site_id)
        for site_id in site_ids
    )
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
