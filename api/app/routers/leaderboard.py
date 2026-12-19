from typing import Annotated

from fastapi import APIRouter, Depends
from sqlalchemy import select
from sqlalchemy.orm import Session

from app import hunts
from app.auth import User, current_user
from app.db import get_session
from app.models import Hunt, HuntMove, Replay, Team
from app.routers.hunts import this_week
from app.routers.replays import describe
from app.schemas import HuntStanding, Leaderboard, SeasonStanding, TeamLook

router = APIRouter(prefix="/leaderboard", tags=["leaderboard"])

SessionDep = Annotated[Session, Depends(get_session)]
UserDep = Annotated[User, Depends(current_user)]

# One lucky week shouldn't win.
MIN_SEASON_WEEKS = 5
ROWS = 25


@router.get("")
def get_leaderboard(session: SessionDep, user: UserDep) -> Leaderboard:
    """Each player's best season, and how they did on this week's hunt.

    Players are shown by their team. Their own name is never sent.
    """
    teams = {
        team.player_sub: TeamLook.model_validate(team)
        for team in session.scalars(select(Team))
    }
    week = this_week()

    def look(sub: str) -> dict:
        return {"team": teams.get(sub), "is_you": sub == user.sub}

    seasons = [
        SeasonStanding(rank=rank, **look(sub), **season)
        for rank, sub, season in _ranked(_best_seasons(session))
    ]
    hunt = [
        HuntStanding(rank=rank, **look(sub), **score)
        for rank, sub, score in _ranked(_hunt_scores(session, week))
    ]
    return Leaderboard(
        min_season_weeks=MIN_SEASON_WEEKS,
        seasons=_top(seasons),
        hunt_week=week,
        hunt=_top(hunt),
    )


def _best_seasons(session: Session) -> dict[str, dict]:
    """By player. Seasons differ in length, so they compare by the average week."""
    best: dict[str, dict] = {}
    finished = select(Replay).where(
        Replay.turn == Replay.turns, Replay.turns >= MIN_SEASON_WEEKS
    )
    # This scores every finished season on each request. With thousands of them, keep
    # the score on the replay when it ends.
    for replay in session.scalars(finished.order_by(Replay.id)):
        points = round(describe(session, replay).points / replay.turns, 2)
        if replay.player_sub not in best or points > best[replay.player_sub]["points"]:
            best[replay.player_sub] = {
                "points": points,
                "first_week": replay.first_week,
                "weeks": replay.turns,
            }
    return best


def _hunt_scores(session: Session, week) -> dict[str, dict]:
    """Everyone who has made a move on the week's hunt."""
    hunt = session.scalar(select(Hunt).where(Hunt.week == week))
    if hunt is None:
        return {}
    moves: dict[str, list[HuntMove]] = {}
    for move in session.scalars(
        select(HuntMove).where(HuntMove.hunt_id == hunt.id).order_by(HuntMove.id)
    ):
        moves.setdefault(move.player_sub, []).append(move)
    scores = {}
    for sub, made in moves.items():
        found = hunts.all_progress(hunt, made)
        scores[sub] = {
            "points": hunts.earned(found),
            "solved": sum(clue.status == "solved" for clue in found),
            "total_clues": len(hunt.clues),
        }
    return scores


def _ranked(scores: dict[str, dict]) -> list[tuple[int, str, dict]]:
    """Most points first. A tie shares the better rank."""
    ranked = sorted(scores.items(), key=lambda item: -item[1]["points"])
    points = [score["points"] for _, score in ranked]
    return [(points.index(score["points"]) + 1, sub, score) for sub, score in ranked]


def _top(standings: list) -> list:
    """The top rows, and the player's own wherever it is."""
    return [row for at, row in enumerate(standings) if at < ROWS or row.is_you]
