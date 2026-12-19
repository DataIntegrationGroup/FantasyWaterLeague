from datetime import date, datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

from app.models import MoveKind, RunKind, RunStatus, SiteType, SourceName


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


class WellHistory(BaseModel):
    """A well as it was built, and its long record of hand measurements."""

    # Feet to the bottom. Null where nobody recorded it, and so is the aquifer.
    well_depth: float | None
    aquifer: str | None
    levels: list[WellLevel]


class WellSummary(BaseModel):
    """A well with enough of a record to watch over time."""

    site_id: int
    first_measured: date
    last_measured: date
    measurements: int
    # Feet the water has fallen. Below zero if it rose.
    drop: float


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


class SearchArea(BaseModel):
    """A circle on the map to look in."""

    coordinates: tuple[float, float]
    miles: int


class HuntGuess(BaseModel):
    site_id: int
    correct: bool
    # Why it is or isn't an answer.
    reason: str


class HuntClue(BaseModel):
    text: str
    site_type: SiteType
    # The past week it asks about.
    week: date | None
    status: Literal["open", "solved", "revealed"]
    # What it earned or, while it is open, what it would earn now.
    points: int
    # Where the clue itself says to look, if it names a place to compare sites in.
    area: SearchArea | None
    hint: SearchArea | None
    guesses: list[HuntGuess]
    # One answer, once the player gave up.
    revealed: HuntGuess | None


class HuntOut(BaseModel):
    id: int
    # Set for the hunt everyone plays that week.
    week: date | None
    points: int
    total_clues: int
    # What a wrong guess or a hint takes off a clue.
    penalty: int
    finished: bool
    # Those solved, and the one being worked on. Later ones stay a surprise.
    clues: list[HuntClue]


class HuntAction(BaseModel):
    """A move on one clue, counted from 0."""

    clue: int
    kind: MoveKind
    site_id: int | None = None


class HuntRecord(BaseModel):
    """A well's hand measurements, and feet down to the water at either end."""

    first_measured: date
    last_measured: date
    measurements: int
    first_depth: float
    last_depth: float


class HuntWeek(BaseModel):
    week: date
    # Feet the water rose, or inches of rain.
    change: float


class HuntSite(BaseModel):
    """What a player can look up about a site to solve a clue."""

    record: HuntRecord | None
    weeks: list[HuntWeek]


class Standing(BaseModel):
    rank: int
    # Null until the player names a team.
    team: TeamLook | None
    is_you: bool
    points: float


class SeasonStanding(Standing):
    """A player's best season. Points are for an average week."""

    first_week: date
    weeks: int


class HuntStanding(Standing):
    solved: int
    total_clues: int


class Leaderboard(BaseModel):
    # Shorter seasons don't count.
    min_season_weeks: int
    seasons: list[SeasonStanding]
    hunt_week: date
    hunt: list[HuntStanding]
