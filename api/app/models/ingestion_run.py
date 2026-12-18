from datetime import datetime
from enum import StrEnum

from sqlalchemy import DateTime, Index
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base
from app.models.site import SourceName, str_enum


class RunKind(StrEnum):
    SITES = "sites"
    OBSERVATIONS = "observations"


class RunStatus(StrEnum):
    RUNNING = "running"
    SUCCEEDED = "succeeded"
    FAILED = "failed"


class IngestionRun(Base):
    """One pull from one source. The last good run sets where the next one starts."""

    __tablename__ = "ingestion_run"
    __table_args__ = (
        Index(
            "ix_ingestion_run_source_kind_started_at", "source", "kind", "started_at"
        ),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    source: Mapped[SourceName] = mapped_column(str_enum(SourceName))
    kind: Mapped[RunKind] = mapped_column(str_enum(RunKind))
    status: Mapped[RunStatus] = mapped_column(str_enum(RunStatus))
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    # Sites listed, or observations inserted or changed.
    row_count: Mapped[int] = mapped_column(default=0)
    error: Mapped[str | None]
