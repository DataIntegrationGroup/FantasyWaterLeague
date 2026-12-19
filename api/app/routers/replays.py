from datetime import date, timedelta
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import select
from sqlalchemy.orm import Session

from app import replays
from app.auth import User, current_user
from app.db import get_session
from app.models import Replay, ReplayPick
from app.schemas import (
    ReplayOptions,
    ReplayOut,
    ReplayPlay,
    ReplayStart,
    ReplayTurn,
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
    )


@router.get("/pool")
def starting_pool(
    session: SessionDep, start: Annotated[date, Query()]
) -> list[SiteScore]:
    """Sites to pick from, with their points the week before the replay starts."""
    if start not in replays.start_weeks(session):
        raise HTTPException(404, "A replay can't start that week")
    return _scores(replays.week_points(session, start - timedelta(weeks=1)))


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
    try:
        replay = replays.start(session, user.sub, body.first_week, body.site_ids)
    except replays.RuleError as error:
        raise HTTPException(422, str(error)) from error
    session.commit()
    return _describe(session, replay)


@router.get("/{replay_id}")
def get_replay(replay_id: int, session: SessionDep, user: UserDep) -> ReplayOut:
    return _describe(session, _own(session, replay_id, user))


@router.get("/{replay_id}/pool")
def replay_pool(replay_id: int, session: SessionDep, user: UserDep) -> list[SiteScore]:
    """Sites to trade for, with their points in the week just played."""
    replay = _own(session, replay_id, user)
    return _scores(replays.week_points(session, replays.week_of(replay, replay.turn)))


@router.post("/{replay_id}/turns")
def play_turn(
    replay_id: int, body: ReplayPlay, session: SessionDep, user: UserDep
) -> ReplayOut:
    """Trade up to two sites, or none, and play the next week."""
    replay = _own(session, replay_id, user, lock=True)
    trades = [(trade.drop, trade.add) for trade in body.trades]
    try:
        replays.play(session, replay, body.turn, trades)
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
    turns = []
    for turn, site_ids in picks.items():
        week = replays.week_of(replay, turn)
        points = replays.week_points(session, week, site_ids)
        window = game_starting(week)
        turns.append(
            ReplayTurn(
                turn=turn,
                start=window.start,
                end=window.end,
                points=round(sum(points.values()), 2),
                # No readings that week means no points.
                sites=_scores({site: points.get(site, 0.0) for site in site_ids}),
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
