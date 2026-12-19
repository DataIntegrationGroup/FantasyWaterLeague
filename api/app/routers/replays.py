from datetime import date
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import select
from sqlalchemy.orm import Session

from app import replays
from app.auth import User, current_user
from app.db import get_session
from app.models import Replay, ReplayPick
from app.outlook import week_runs
from app.schemas import (
    BetOffer,
    ReplayOptions,
    ReplayOut,
    ReplayPlay,
    ReplayPool,
    ReplayRun,
    ReplayStart,
    ReplayTurn,
    SettledBet,
    SiteScore,
    StartWeek,
)
from app.scoring import game_starting

router = APIRouter(prefix="/replays", tags=["replays"])

SessionDep = Annotated[Session, Depends(get_session)]
UserDep = Annotated[User, Depends(current_user)]


@router.get("/options")
def replay_options(session: SessionDep) -> ReplayOptions:
    """The weeks a replay can start, and the rules."""
    return ReplayOptions(
        starts=[
            StartWeek(week=week, turns=turns)
            for week, turns in replays.start_weeks(session).items()
        ],
        lineup=replays.LINEUP,
        max_trades=replays.MAX_TRADES,
        max_bets=replays.MAX_BETS,
        bet_points=replays.BET_POINTS,
    )


@router.get("/pool")
def starting_pool(session: SessionDep, start: Annotated[date, Query()]) -> ReplayPool:
    """Sites to pick from and bets to make for a replay's first week."""
    if start not in replays.start_weeks(session):
        raise HTTPException(404, "A replay can't start that week")
    return _pool(session, start)


@router.get("")
def list_replays(session: SessionDep, user: UserDep) -> list[ReplayOut]:
    """The player's own replays, newest first."""
    query = (
        select(Replay).where(Replay.player_sub == user.sub).order_by(Replay.id.desc())
    )
    return [_describe(session, replay) for replay in session.scalars(query)]


@router.post("", status_code=201)
def start_replay(body: ReplayStart, session: SessionDep, user: UserDep) -> ReplayOut:
    """Pick a lineup and play the first week with it."""
    bets = [(bet.site_id, bet.over) for bet in body.bets]
    try:
        replay = replays.start(session, user.sub, body.first_week, body.site_ids, bets)
    except replays.RuleError as error:
        raise HTTPException(422, str(error)) from error
    session.commit()
    return _describe(session, replay)


@router.get("/{replay_id}")
def get_replay(replay_id: int, session: SessionDep, user: UserDep) -> ReplayOut:
    return _describe(session, _own(session, replay_id, user))


@router.get("/{replay_id}/pool")
def replay_pool(replay_id: int, session: SessionDep, user: UserDep) -> ReplayPool:
    """Sites to trade for and bets to make for the replay's next week."""
    replay = _own(session, replay_id, user)
    if replay.turn >= replay.turns:
        raise HTTPException(404, "This replay is finished")
    return _pool(session, replays.week_of(replay, replay.turn + 1))


@router.get("/{replay_id}/turns/{turn}")
def watch_turn(
    replay_id: int, turn: int, session: SessionDep, user: UserDep
) -> ReplayRun:
    """A turn already played, step by step."""
    replay = _own(session, replay_id, user)
    if not 1 <= turn <= replay.turn:
        raise HTTPException(404, "That turn hasn't been played")
    week = replays.week_of(replay, turn)
    site_ids = replays.lineup(session, replay, turn)
    site_ids |= {bet.site_id for bet in replays.bets_for(session, replay).get(turn, [])}
    window = game_starting(week)
    return ReplayRun(
        start=window.start, end=window.end, sites=week_runs(session, week, site_ids)
    )


@router.post("/{replay_id}/turns")
def play_turn(
    replay_id: int, body: ReplayPlay, session: SessionDep, user: UserDep
) -> ReplayOut:
    """Make any trades and bets, and play the next week."""
    replay = _own(session, replay_id, user, lock=True)
    trades = [(trade.drop, trade.add) for trade in body.trades]
    bets = [(bet.site_id, bet.over) for bet in body.bets]
    try:
        replays.play(session, replay, body.turn, trades, bets)
    except replays.RuleError as error:
        raise HTTPException(422, str(error)) from error
    session.commit()
    return _describe(session, replay)


def _own(session: Session, replay_id: int, user: User, lock: bool = False) -> Replay:
    query = select(Replay).where(Replay.id == replay_id, Replay.player_sub == user.sub)
    replay = session.scalar(query.with_for_update() if lock else query)
    if replay is None:
        raise HTTPException(404, "Replay not found")
    return replay


def _pool(session: Session, week: date) -> ReplayPool:
    choices = replays.pool(session, week)
    offers = replays.bet_offers(session, week, choices)
    return ReplayPool(
        sites=list(choices.values()),
        bets=[BetOffer(site_id=site, line=line) for site, line in offers.items()],
    )


def _scores(points: dict[int, float]) -> list[SiteScore]:
    return [SiteScore(site_id=site, points=value) for site, value in points.items()]


def _describe(session: Session, replay: Replay) -> ReplayOut:
    picks: dict[int, list[int]] = {}
    for turn, site_id in session.execute(
        select(ReplayPick.turn, ReplayPick.site_id)
        .where(ReplayPick.replay_id == replay.id)
        .order_by(ReplayPick.turn, ReplayPick.site_id)
    ):
        picks.setdefault(turn, []).append(site_id)
    all_bets = replays.bets_for(session, replay)
    turns = []
    for turn, site_ids in picks.items():
        week = replays.week_of(replay, turn)
        made = all_bets.get(turn, [])
        earned = replays.week_points(
            session, week, [*site_ids, *(bet.site_id for bet in made)]
        )
        points = {site: earned.get(site, 0.0) for site in site_ids}
        bets = [
            SettledBet(
                site_id=bet.site_id,
                over=bet.over,
                line=bet.line,
                points=(result := earned.get(bet.site_id, 0.0)),
                won=(result > bet.line) == bet.over,
            )
            for bet in made
        ]
        bonus = replays.BET_POINTS * sum(bet.won for bet in bets)
        window = game_starting(week)
        turns.append(
            ReplayTurn(
                turn=turn,
                start=window.start,
                end=window.end,
                points=round(sum(points.values()) + bonus, 2),
                # No readings that week means no points.
                sites=_scores(points),
                bets=bets,
            )
        )
    return ReplayOut(
        id=replay.id,
        first_week=replay.first_week,
        turn=replay.turn,
        turns=replay.turns,
        points=round(sum(turn.points for turn in turns), 2),
        history=turns,
    )
