from typing import Annotated

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.auth import User, current_user
from app.db import get_session
from app.models import Team
from app.schemas import TeamLook

router = APIRouter(prefix="/team", tags=["team"])

SessionDep = Annotated[Session, Depends(get_session)]
UserDep = Annotated[User, Depends(current_user)]


@router.get("")
def get_team(session: SessionDep, user: UserDep) -> TeamLook | None:
    """The player's team, or null until they name one."""
    team = session.get(Team, user.sub)
    return TeamLook.model_validate(team) if team else None


@router.post("")
def save_team(body: TeamLook, session: SessionDep, user: UserDep) -> TeamLook:
    """Name the team, or change how it looks."""
    session.merge(Team(player_sub=user.sub, **body.model_dump()))
    session.commit()
    return body
