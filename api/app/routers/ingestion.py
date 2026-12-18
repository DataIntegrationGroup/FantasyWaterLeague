from typing import Annotated

from fastapi import APIRouter, Depends
from sqlalchemy import select
from sqlalchemy.dialects.postgresql import distinct_on
from sqlalchemy.orm import Session

from app.db import get_session
from app.models import IngestionRun
from app.schemas import SourceStatus

router = APIRouter(prefix="/ingestion", tags=["ingestion"])


@router.get("/status")
def ingestion_status(
    session: Annotated[Session, Depends(get_session)],
) -> list[SourceStatus]:
    """The newest site refresh and observation pull for each source."""
    runs = session.scalars(
        select(IngestionRun)
        .ext(distinct_on(IngestionRun.source, IngestionRun.kind))
        .order_by(
            IngestionRun.source, IngestionRun.kind, IngestionRun.started_at.desc()
        )
    )
    return [SourceStatus.model_validate(run, from_attributes=True) for run in runs]
