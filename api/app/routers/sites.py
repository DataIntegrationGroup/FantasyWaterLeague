from datetime import UTC, datetime, timedelta
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import AwareDatetime
from sqlalchemy import Select, func, select, true
from sqlalchemy.orm import Session

from app.db import get_session
from app.models import Observation, Site, SiteType, SourceName
from app.outlook import live_outlook
from app.schemas import (
    LiveOutlook,
    ObservationOut,
    Point,
    SiteCollection,
    WellLevel,
    SiteFeature,
    SiteSummary,
)
from app.sources import weaver
from app.sources.base import SourceError

router = APIRouter(prefix="/sites", tags=["sites"])

SessionDep = Annotated[Session, Depends(get_session)]


def _with_latest() -> Select:
    """Sites with their position and newest reading."""
    latest = (
        select(Observation.value, Observation.observed_at)
        .where(Observation.site_id == Site.id)
        .order_by(Observation.observed_at.desc())
        .limit(1)
        .lateral()
    )
    return select(
        Site,
        func.ST_X(Site.geom).label("longitude"),
        func.ST_Y(Site.geom).label("latitude"),
        latest.c.value.label("latest_value"),
        latest.c.observed_at.label("latest_at"),
    ).outerjoin(latest, true())


def _feature(row) -> SiteFeature:
    site = row.Site
    return SiteFeature(
        id=site.id,
        geometry=Point(coordinates=(row.longitude, row.latitude)),
        properties=SiteSummary(
            id=site.id,
            source=site.source,
            source_id=site.source_id,
            site_type=site.site_type,
            name=site.name,
            unit=site.unit,
            url=site.url,
            is_active=site.is_active,
            latest_value=row.latest_value,
            latest_at=row.latest_at,
        ),
    )


@router.get("")
def list_sites(
    session: SessionDep,
    source: SourceName | None = None,
    site_type: SiteType | None = None,
    include_inactive: bool = False,
) -> SiteCollection:
    """The site catalog as GeoJSON, each site with its newest reading."""
    query = _with_latest().order_by(Site.name, Site.id)
    if source:
        query = query.where(Site.source == source)
    if site_type:
        query = query.where(Site.site_type == site_type)
    if not include_inactive:
        query = query.where(Site.is_active)
    return SiteCollection(features=[_feature(row) for row in session.execute(query)])


@router.get("/{site_id}")
def get_site(site_id: int, session: SessionDep) -> SiteFeature:
    row = session.execute(_with_latest().where(Site.id == site_id)).one_or_none()
    if row is None:
        raise HTTPException(status_code=404, detail="Site not found")
    return _feature(row)


@router.get("/{site_id}/outlook")
def get_outlook(site_id: int, session: SessionDep) -> LiveOutlook:
    """Recent weeks, the forecast, and how the site is doing in the current game."""
    site = session.get(Site, site_id)
    if site is None:
        raise HTTPException(status_code=404, detail="Site not found")
    return live_outlook(session, site, datetime.now(UTC))


@router.get("/{site_id}/history")
def get_well_history(site_id: int, session: SessionDep) -> list[WellLevel]:
    """A well's long record of hand measurements, from Weaver. Empty for other sites."""
    site = session.get(Site, site_id)
    if site is None:
        raise HTTPException(status_code=404, detail="Site not found")
    try:
        levels = weaver.fetch_levels(site)
    except SourceError as error:
        raise HTTPException(status_code=502, detail="Weaver didn't answer") from error
    return [WellLevel(measured_at=at, depth=depth) for at, depth in levels]


@router.get("/{site_id}/observations")
def list_observations(
    site_id: int,
    session: SessionDep,
    start: AwareDatetime | None = None,
    end: AwareDatetime | None = None,
    limit: Annotated[int, Query(ge=1, le=10_000)] = 1000,
) -> list[ObservationOut]:
    """Readings, newest first. Defaults to the last 7 days."""
    if session.get(Site, site_id) is None:
        raise HTTPException(status_code=404, detail="Site not found")
    end = end or datetime.now(UTC)
    start = start or end - timedelta(days=7)
    query = (
        select(Observation)
        .where(
            Observation.site_id == site_id,
            Observation.observed_at >= start,
            Observation.observed_at <= end,
        )
        .order_by(Observation.observed_at.desc())
        .limit(limit)
    )
    return [
        ObservationOut(
            observed_at=row.observed_at, value=row.value, qualifier=row.qualifier
        )
        for row in session.scalars(query)
    ]
