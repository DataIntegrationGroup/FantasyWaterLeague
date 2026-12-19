from datetime import date, datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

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


class WellLevel(BaseModel):
    measured_at: datetime
    # Feet below the ground.
    depth: float


class ReplayOptions(BaseModel):
    starts: list[StartWeek]
    lineup: dict[SiteType, int]
    max_trades: int
    max_bets: int
    bet_points: int


class Swing(BaseModel):
    """How far a site moved in a game: feet the water rose, or inches of rain."""

    points: float
    change: float


class WeekSwing(Swing):
    week: date


class Forecast(Swing):
    first: float
    slots: list[float | None]


class Outlook(BaseModel):
    """What a player can go on before a game."""

    site_id: int
    # Oldest first.
    weeks: list[WeekSwing]
    # The middle week of those.
    usual: Swing | None
    forecast: Forecast | None


class LiveGame(BaseModel):
    start: datetime
    end: datetime
    first: float | None
    # Three-hour steps, with the points earned by the end of each.
    slots: list[float | None]
    points: list[float]


class LiveOutlook(Outlook):
    # When the game the forecast is for starts: this one or, after it ends, the next.
    forecast_start: datetime
    game: LiveGame


class BetOffer(BaseModel):
    site_id: int
    # In points.
    line: float


class ReplayPool(BaseModel):
    """What there is to choose from before a turn."""

    sites: list[Outlook]
    bets: list[BetOffer]


class Bet(BaseModel):
    site_id: int
    over: bool


class ReplayStart(BaseModel):
    first_week: date
    site_ids: list[int] = Field(max_length=50)
    bets: list[Bet] = Field(default=[], max_length=50)


class Trade(BaseModel):
    drop: int
    add: int


class ReplayPlay(BaseModel):
    # The turn to play, so sending it twice doesn't play two.
    turn: int
    trades: list[Trade] = Field(default=[], max_length=50)
    bets: list[Bet] = Field(default=[], max_length=50)


class SettledBet(Bet):
    line: float
    # What the site earned.
    points: float
    won: bool


class ReplayTurn(BaseModel):
    turn: int
    start: datetime
    end: datetime
    # Won bets included.
    points: float
    sites: list[SiteScore]
    bets: list[SettledBet]


class ReplayOut(BaseModel):
    id: int
    first_week: date
    # The last turn played, out of `turns`.
    turn: int
    turns: int
    points: float
    history: list[ReplayTurn]


class SiteRun(BaseModel):
    """How a site's game went, step by step."""

    site_id: int
    first: float | None
    slots: list[float | None]
    # Earned by the end of each step.
    points: list[float]
    forecast: list[float | None] | None


class ReplayRun(BaseModel):
    """One turn to watch: the lineup, and the sites bet on."""

    start: datetime
    end: datetime
    sites: list[SiteRun]


class TeamLook(BaseModel):
    model_config = ConfigDict(from_attributes=True, str_strip_whitespace=True)

    name: str = Field(min_length=1, max_length=30)
    color: Literal["acequia", "chile", "cottonwood", "juniper", "plum", "turquoise"]
    emblem: Literal["fish", "bird", "turtle", "rabbit", "snail", "squirrel"]
