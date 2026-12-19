from datetime import date, datetime
from typing import Literal

from pydantic import BaseModel, Field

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


class StartWeek(BaseModel):
    week: date
    turns: int


class ReplayOptions(BaseModel):
    starts: list[StartWeek]
    lineup: dict[SiteType, int]
    max_trades: int


class ReplayStart(BaseModel):
    first_week: date
    site_ids: list[int] = Field(max_length=50)


class Trade(BaseModel):
    drop: int
    add: int


class ReplayPlay(BaseModel):
    # The turn to play, so sending it twice doesn't play two.
    turn: int
    trades: list[Trade] = Field(default=[], max_length=50)


class ReplayTurn(BaseModel):
    turn: int
    start: datetime
    end: datetime
    points: float
    sites: list[SiteScore]


class ReplayOut(BaseModel):
    id: int
    first_week: date
    # The last turn played, out of `turns`.
    turn: int
    turns: int
    points: float
    history: list[ReplayTurn]
