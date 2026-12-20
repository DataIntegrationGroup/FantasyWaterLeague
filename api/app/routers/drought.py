from datetime import date
from typing import Annotated, Any

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.areas import drought_map, drought_weeks
from app.db import get_session

router = APIRouter(prefix="/drought", tags=["drought"])


@router.get("")
def get_drought(
    session: Annotated[Session, Depends(get_session)], week: date | None = None
) -> dict[str, Any]:
    """The newest U.S. Drought Monitor map around New Mexico, or a past week's.

    GeoJSON, with one feature for each level, 0 to 4. `week` is the Tuesday the map
    describes.
    """
    weeks = drought_weeks(session)
    week = week or (weeks[-1] if weeks else None)
    if week not in weeks:
        raise HTTPException(status_code=404, detail="No drought map for that week")
    return drought_map(session, week)
