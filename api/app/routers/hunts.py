from datetime import UTC, date, datetime
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from app import hunts
from app.auth import User, current_user
from app.db import get_session
from app.models import Hunt, MoveKind, Site, SiteWeek
from app.outlook import readings_of
from app.schemas import (
    HuntAction,
    HuntClue,
    HuntGuess,
    HuntOut,
    HuntRecord,
    HuntSite,
    HuntWeek,
    SearchArea,
)
from app.scoring import change, game_window
from app.wells import well_records

router = APIRouter(prefix="/hunts", tags=["hunts"])

SessionDep = Annotated[Session, Depends(get_session)]
UserDep = Annotated[User, Depends(current_user)]


def this_week() -> date:
    """Hunts change when games start, on Monday at 5 PM."""
    return game_window(datetime.now(UTC)).start.date()


@router.get("")
def list_hunts(session: SessionDep, user: UserDep) -> list[HuntOut]:
    """This week's hunt, then the player's own ones, newest first."""
    weekly = hunts.weekly_hunt(session, this_week())
    session.commit()
    own = session.scalars(
        select(Hunt).where(Hunt.player_sub == user.sub).order_by(Hunt.id.desc())
    )
    found = [*([weekly] if weekly else []), *own]
    return [_describe(session, hunt, user) for hunt in found]


@router.post("", status_code=201)
def start_hunt(session: SessionDep, user: UserDep) -> HuntOut:
    """Make a hunt just for this player."""
    try:
        hunt = hunts.new_hunt(session, user.sub)
    except hunts.MoveError as error:
        raise HTTPException(422, str(error)) from error
    session.commit()
    return _describe(session, hunt, user)


@router.get("/sites/{site_id}")
def look_up_site(site_id: int, session: SessionDep) -> HuntSite:
    """What is known about a site that a clue could ask for."""
    site = session.get(Site, site_id)
    if site is None:
        raise HTTPException(404, "Site not found")
    record = well_records().get((site.source, site.source_id))
    weeks = session.scalars(
        select(SiteWeek).where(SiteWeek.site_id == site_id).order_by(SiteWeek.week)
    )
    return HuntSite(
        record=(
            HuntRecord(
                first_measured=record.first_measured,
                last_measured=record.last_measured,
                measurements=record.measurements,
                first_depth=record.first_depth,
                last_depth=record.last_depth,
            )
            if record
            else None
        ),
        weeks=[
            HuntWeek(
                week=row.week, change=round(change(site.site_type, readings_of(row)), 2)
            )
            for row in weeks
        ],
    )


@router.get("/{hunt_id}")
def get_hunt(hunt_id: int, session: SessionDep, user: UserDep) -> HuntOut:
    return _describe(session, _find(session, hunt_id, user), user)


@router.post("/{hunt_id}/moves")
def make_move(
    hunt_id: int, body: HuntAction, session: SessionDep, user: UserDep
) -> HuntOut:
    """Guess a site, take a hint or give up on the clue the player is on."""
    hunt = _find(session, hunt_id, user, lock=True)
    try:
        hunts.move(session, hunt, user.sub, body.clue, body.kind, body.site_id)
    except hunts.MoveError as error:
        raise HTTPException(422, str(error)) from error
    session.commit()
    return _describe(session, hunt, user)


def _find(session: Session, hunt_id: int, user: User, lock: bool = False) -> Hunt:
    """A shared hunt, or one of the player's own."""
    query = select(Hunt).where(
        Hunt.id == hunt_id,
        or_(Hunt.week.is_not(None), Hunt.player_sub == user.sub),
    )
    hunt = session.scalar(query.with_for_update() if lock else query)
    if hunt is None:
        raise HTTPException(404, "Hunt not found")
    return hunt


def _describe(session: Session, hunt: Hunt, user: User) -> HuntOut:
    moves = hunts.moves_of(session, hunt, user.sub)
    clues = hunts.clues_of(hunt)
    found = hunts.all_progress(hunt, moves)

    def guess(clue: hunts.Clue, site_id: int) -> HuntGuess:
        return HuntGuess(
            site_id=site_id,
            correct=site_id in clue.answers,
            reason=hunts.explain(session, clue, site_id),
        )

    described = []
    # Only the clues the player has reached.
    for number, (clue, progress) in enumerate(zip(clues, found, strict=False)):
        made = [move for move in moves if move.clue == number]
        hinted = any(move.kind == MoveKind.HINT for move in made)
        described.append(
            HuntClue(
                text=clue.text,
                site_type=clue.site_type,
                week=clue.about.get("week"),
                status=progress.status,
                points=progress.points,
                area=(
                    SearchArea(coordinates=hunts.TOWNS[town], miles=hunts.AREA_MILES)
                    if (town := hunts.area_of(clue))
                    else None
                ),
                hint=SearchArea(**clue.hint) if hinted else None,
                guesses=[guess(clue, move.site_id) for move in made if move.site_id],
                revealed=(
                    guess(clue, clue.example) if progress.status == "revealed" else None
                ),
            )
        )
    return HuntOut(
        id=hunt.id,
        week=hunt.week,
        points=hunts.earned(found),
        total_clues=len(clues),
        penalty=hunts.PENALTY,
        finished=len(found) == len(clues) and found[-1].status != "open",
        clues=described,
    )
