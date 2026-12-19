"""What players can go on when they judge a site: recent weeks, and the forecast."""

from collections.abc import Collection
from datetime import UTC, date, datetime, timedelta
from statistics import median

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import Observation, Site, SiteForecast, SiteWeek
from app.models.replay import GameWeek
from app.schemas import (
    Forecast,
    LiveGame,
    LiveOutlook,
    Outlook,
    SiteRun,
    Swing,
    WeekSwing,
)
from app.scoring import (
    SLOTS,
    GameReadings,
    change,
    game_starting,
    game_window,
    points,
    running_points,
    summarize,
)

STUDY_WEEKS = 8


def readings_of(row: GameWeek) -> GameReadings:
    return GameReadings(row.first, row.lowest, row.highest, row.total)


def swing(site: Site, readings: GameReadings) -> Swing:
    return Swing(
        points=round(points(site.site_type, readings), 2),
        change=round(change(site.site_type, readings), 2),
    )


def outlooks(
    session: Session, week: date, site_ids: Collection[int] | None = None
) -> dict[int, Outlook]:
    """What was known about past sites when the week's game started."""
    measured = (
        select(SiteWeek, Site)
        .join(Site, Site.id == SiteWeek.site_id)
        .where(
            SiteWeek.week < week,
            SiteWeek.week >= week - timedelta(weeks=STUDY_WEEKS),
        )
        .order_by(SiteWeek.week)
    )
    if site_ids is not None:
        measured = measured.where(SiteWeek.site_id.in_(site_ids))
    forecasts = _forecasts(session, week, site_ids)
    weeks: dict[int, list[WeekSwing]] = {}
    for row, site in session.execute(measured):
        seen = swing(site, readings_of(row))
        weeks.setdefault(site.id, []).append(
            WeekSwing(week=row.week, **seen.model_dump())
        )
    return {
        site_id: _outlook(site_id, seen, forecasts.get(site_id))
        for site_id, seen in weeks.items()
    }


def live_outlook(session: Session, site: Site, now: datetime) -> LiveOutlook:
    """The same for a live site, and how it is doing in the game being played."""
    window = game_window(now)
    monday = window.start.date()
    first = monday - timedelta(weeks=STUDY_WEEKS)
    observations = session.execute(
        select(Observation.observed_at, Observation.value).where(
            Observation.site_id == site.id,
            Observation.observed_at > game_starting(first).start,
            Observation.observed_at <= window.end,
        )
    ).all()
    weeks = []
    for number in range(STUDY_WEEKS):
        week = first + timedelta(weeks=number)
        summary = summarize(site.site_type, observations, game_starting(week))
        if summary:
            seen = swing(site, summary.readings)
            weeks.append(WeekSwing(week=week, **seen.model_dump()))

    summary = summarize(site.site_type, observations, window)
    earned = (
        running_points(site.site_type, summary.readings.first, summary.slots)
        if summary
        else [0.0] * SLOTS
    )
    game = LiveGame(
        start=window.start,
        end=window.end,
        first=summary.readings.first if summary else None,
        slots=summary.slots if summary else [None] * SLOTS,
        points=earned,
    )
    forecast_week = upcoming_week(now)
    forecast = _forecasts(session, forecast_week, [site.id]).get(site.id)
    return LiveOutlook(
        **_outlook(site.id, weeks, forecast).model_dump(),
        forecast_start=game_starting(forecast_week).start,
        game=game,
    )


def week_runs(session: Session, week: date, site_ids: Collection[int]) -> list[SiteRun]:
    """How each site's past game went. Sites that were quiet all week are empty."""
    rows = {
        row.site_id: row
        for row in session.scalars(
            select(SiteWeek).where(
                SiteWeek.week == week, SiteWeek.site_id.in_(site_ids)
            )
        )
    }
    forecasts = _forecasts(session, week, site_ids)
    runs = []
    for site in session.scalars(select(Site).where(Site.id.in_(site_ids))):
        row = rows.get(site.id)
        forecast = forecasts.get(site.id)
        runs.append(
            SiteRun(
                site_id=site.id,
                first=row.first if row else None,
                slots=row.slots if row else [None] * SLOTS,
                points=(
                    running_points(site.site_type, row.first, row.slots)
                    if row
                    else [0.0] * SLOTS
                ),
                forecast=forecast.slots if forecast else None,
            )
        )
    return runs


def upcoming_week(now: datetime | None = None) -> date:
    """The Monday of the game being played or, between games, of the next one."""
    now = now or datetime.now(UTC)
    window = game_window(now)
    monday = window.start.date()
    return monday if now <= window.end else monday + timedelta(weeks=1)


def _outlook(
    site_id: int, weeks: list[WeekSwing], forecast: Forecast | None
) -> Outlook:
    usual = None
    if weeks:
        usual = Swing(
            points=round(median(week.points for week in weeks), 2),
            change=round(median(week.change for week in weeks), 2),
        )
    return Outlook(site_id=site_id, weeks=weeks, usual=usual, forecast=forecast)


def _forecasts(
    session: Session, week: date, site_ids: Collection[int] | None
) -> dict[int, Forecast]:
    query = (
        select(SiteForecast, Site)
        .join(Site, Site.id == SiteForecast.site_id)
        .where(SiteForecast.week == week)
    )
    if site_ids is not None:
        query = query.where(SiteForecast.site_id.in_(site_ids))
    return {
        site.id: Forecast(
            first=row.first,
            slots=row.slots,
            **swing(site, readings_of(row)).model_dump(),
        )
        for row, site in session.execute(query)
    }
