from datetime import UTC, datetime
from typing import Annotated

from fastapi import APIRouter, Depends
from pydantic import AwareDatetime
from sqlalchemy import func, select
from sqlalchemy.dialects.postgresql import aggregate_order_by
from sqlalchemy.orm import Session

from app.db import get_session
from app.models import Observation, Site
from app.schemas import GameScores, SiteScore
from app.scoring import GameReadings, game_window, points

router = APIRouter(prefix="/scores", tags=["scores"])


@router.get("")
def list_scores(
    session: Annotated[Session, Depends(get_session)],
    at: AwareDatetime | None = None,
) -> GameScores:
    """Every site's points in the current game, or in the one played at a given time.

    Sites without a reading during the game are left out.
    """
    window = game_window(at or datetime.now(UTC))
    value = Observation.value
    rows = session.execute(
        select(
            Site.id,
            Site.site_type,
            func.array_agg(aggregate_order_by(value, Observation.observed_at))[1],
            func.min(value),
            func.max(value),
            func.sum(value),
        )
        .join(Observation, Observation.site_id == Site.id)
        # A rain reading covers the time before it, so one at the start is too early.
        .where(
            Observation.observed_at > window.start,
            Observation.observed_at <= window.end,
        )
        .group_by(Site.id)
        .order_by(Site.id)
    )
    return GameScores(
        start=window.start,
        end=window.end,
        scores=[
            SiteScore(
                site_id=site_id,
                points=round(points(site_type, GameReadings(*readings)), 2),
            )
            for site_id, site_type, *readings in rows
        ],
    )
