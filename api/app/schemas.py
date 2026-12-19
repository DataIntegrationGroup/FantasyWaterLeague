from datetime import datetime
from typing import Literal

from pydantic import BaseModel

from app.models import RunKind, RunStatus, SiteType, SourceName


class SiteSummary(BaseModel):
    id: int
    source: SourceName
    source_id: str
    site_type: SiteType
    name: str
    unit: str
    url: str
    is_active: bool
    latest_value: float | None
    latest_at: datetime | None


class Point(BaseModel):
    type: Literal["Point"] = "Point"
    coordinates: tuple[float, float]


class SiteFeature(BaseModel):
    type: Literal["Feature"] = "Feature"
    id: int
    geometry: Point
    properties: SiteSummary


class SiteCollection(BaseModel):
    type: Literal["FeatureCollection"] = "FeatureCollection"
    features: list[SiteFeature]


class ObservationOut(BaseModel):
    observed_at: datetime
    value: float
    qualifier: str | None


class SourceStatus(BaseModel):
    """The newest run of one kind for one source."""

    source: SourceName
    kind: RunKind
    status: RunStatus
    started_at: datetime
    finished_at: datetime | None
    row_count: int
    error: str | None


class AuthConfig(BaseModel):
    login_required: bool
    authority: str | None = None
    client_id: str | None = None


class SiteScore(BaseModel):
    site_id: int
    points: float


class GameScores(BaseModel):
    start: datetime
    end: datetime
    scores: list[SiteScore]
