from collections.abc import Iterator, Sequence
from dataclasses import dataclass
from datetime import date, datetime, timedelta
from typing import Protocol

from app.models import SiteType, SourceName


class SourceError(Exception):
    """A source answered with something we cannot use."""


@dataclass(frozen=True, slots=True)
class SiteRecord:
    """A site as its source lists it."""

    source_id: str
    site_type: SiteType
    name: str
    longitude: float
    latitude: float
    unit: str
    url: str
    series_id: str | None = None
    measured_since: date | None = None


@dataclass(frozen=True, slots=True)
class SiteRef:
    """A cataloged site to pull readings for."""

    id: int
    source_id: str
    site_type: SiteType
    series_id: str | None = None


@dataclass(frozen=True, slots=True)
class Reading:
    site_id: int
    observed_at: datetime
    value: float
    qualifier: str | None = None


class Source(Protocol):
    """One upstream data provider.

    `fetch_sites` returns every New Mexico site that is reporting now; whatever it
    leaves out is marked inactive. `fetch_readings` yields batches, and each batch is
    saved before the next is requested.
    """

    name: SourceName
    # How far back the first pull goes.
    initial_lookback: timedelta
    # How far before the last good pull each later one starts, to catch late data.
    overlap: timedelta

    def fetch_sites(self) -> list[SiteRecord]: ...

    def fetch_readings(
        self, sites: Sequence[SiteRef], since: datetime
    ) -> Iterator[list[Reading]]: ...


class HistorySource(Source, Protocol):
    """A source that can also answer for a window in the past."""

    def fetch_history(
        self, sites: Sequence[SiteRef], start: datetime, end: datetime
    ) -> Iterator[list[Reading]]: ...
