"""Forecasts for a game: river levels from NOAA and rain from NOAA's GFS model.

Each function yields readings like the ones the site itself would report, so a forecast
is scored and drawn the same way as the measurements.

River levels come from the National Water Prediction Service, or for past games from
the archive at the Iowa Environmental Mesonet. NOAA forecasts about 70 of the stream
gauges, and many of those only when the water is high. GFS rain comes from Open-Meteo,
which also keeps what each past run said: https://open-meteo.com/en/docs (CC BY 4.0).
"""

import csv
from collections import defaultdict
from collections.abc import Iterator, Sequence
from dataclasses import dataclass
from datetime import UTC, datetime, time, timedelta
from functools import cache
from io import StringIO
from itertools import batched
from math import ceil
from pathlib import Path

from app.models import SiteType, SourceName
from app.scoring import MOUNTAIN, GameWindow
from app.sources.base import Reading, SourceError
from app.sources.http import get_json, get_text, make_client

NWPS_URL = "https://api.water.noaa.gov/nwps/v1/gauges"
NWPS_AREA = {
    "bbox.xmin": -109.1,
    "bbox.ymin": 31.3,
    "bbox.xmax": -102.9,
    "bbox.ymax": 37.1,
    "srid": "EPSG_4326",
}
IEM_URL = "https://mesonet.agron.iastate.edu/cgi-bin/request/hml.py"
RAIN_URL = "https://api.open-meteo.com/v1/forecast"
PAST_RAIN_URL = "https://previous-runs-api.open-meteo.com/v1/forecast"
RAIN_MODEL = "gfs_seamless"
MM_PER_INCH = 25.4
# About the size of a GFS cell. Gauges that share one share a forecast.
CELL_DEGREES = 0.2
CELLS_PER_REQUEST = 50
# How old a river forecast can be when the game starts.
MAX_AGE = timedelta(hours=36)
HOUR = timedelta(hours=1)
DAY = timedelta(days=1)
# When CoCoRaHS volunteers report the last 24 hours.
REPORT_TIME = time(7)


@dataclass(frozen=True, slots=True)
class ForecastSite:
    id: int
    source: SourceName
    source_id: str
    site_type: SiteType
    longitude: float
    latitude: float


@cache
def _river_points() -> dict[str, str]:
    """NWS forecast point by USGS gauge."""
    path = Path(__file__).parent.parent / "data" / "river_forecast_points.csv"
    with path.open(newline="") as file:
        return {row["usgs_id"]: row["nws_id"] for row in csv.DictReader(file)}


def _rivers(sites: Sequence[ForecastSite]) -> dict[str, int]:
    """Our site by NWS forecast point."""
    return {
        point: site.id
        for site in sites
        if site.site_type == SiteType.STREAM_GAUGE
        and (point := _river_points().get(site.source_id))
    }


def past_rivers(sites: Sequence[ForecastSite], window: GameWindow) -> list[Reading]:
    """The last river forecast issued before the game."""
    points = _rivers(sites)
    if not points:
        return []
    params = {
        "kind": "forecasts",
        "station": ",".join(points),
        "sts": _utc(window.start - MAX_AGE),
        "ets": _utc(window.start),
        "tz": "UTC",
        "fmt": "csv",
    }
    with make_client() as client:
        text = get_text(client, IEM_URL, params)
    rows = [
        row
        for row in csv.DictReader(StringIO(text))
        if row["primaryname"] == "Stage" and row["primaryunits"] == "ft"
    ]
    newest: dict[str, str] = {}
    for row in rows:
        issued = row["issued[UTC]"]
        if _parse(issued) <= window.start:
            newest[row["station"]] = max(issued, newest.get(row["station"], ""))
    return [
        Reading(
            points[row["station"]],
            _parse(row["forecast_valid[UTC]"]),
            float(row["primary_value"]),
        )
        for row in rows
        if newest.get(row["station"]) == row["issued[UTC]"] and row["primary_value"]
    ]


def live_rivers(sites: Sequence[ForecastSite]) -> list[Reading]:
    points = _rivers(sites)
    readings = []
    with make_client() as client:
        gauges = get_json(client, NWPS_URL, NWPS_AREA)["gauges"]
        now = datetime.now(UTC)
        for gauge in gauges:
            site_id = points.get(gauge["lid"])
            until = gauge["status"]["forecast"]["validTime"]
            if site_id is None or datetime.fromisoformat(until) < now:
                continue
            forecast = get_json(client, f"{NWPS_URL}/{gauge['lid']}/stageflow/forecast")
            if forecast["primaryName"] == "Stage" and forecast["primaryUnits"] == "ft":
                readings += [
                    Reading(
                        site_id,
                        datetime.fromisoformat(step["validTime"]),
                        step["primary"],
                    )
                    for step in forecast["data"]
                    # -999 is missing.
                    if step["primary"] > -999
                ]
    return readings


def past_rain(sites: Sequence[ForecastSite], window: GameWindow) -> Iterator[Reading]:
    """Rain by the hour, each hour from the last run that was out before the game."""
    leads = range(1, ceil((window.end - window.start) / DAY) + 1)
    variables = [f"precipitation_previous_day{lead}" for lead in leads]

    def pick(hourly: dict, index: int, at: datetime) -> float | None:
        lead = max(1, ceil((at - window.start) / DAY))
        return hourly[f"precipitation_previous_day{lead}"][index]

    yield from _rain(PAST_RAIN_URL, variables, pick, sites, window)


def live_rain(sites: Sequence[ForecastSite], window: GameWindow) -> Iterator[Reading]:
    yield from _rain(
        RAIN_URL,
        ["precipitation"],
        lambda hourly, index, _: hourly["precipitation"][index],
        sites,
        window,
    )


def _rain(url, variables, pick, sites, window: GameWindow) -> Iterator[Reading]:
    cells: dict[tuple[float, float], list[ForecastSite]] = defaultdict(list)
    for site in sites:
        if site.site_type == SiteType.RAIN_GAUGE:
            cells[_cell(site.latitude), _cell(site.longitude)].append(site)
    first_hour = _reports(window)[0] - DAY
    with make_client() as client:
        for chunk in batched(cells, CELLS_PER_REQUEST):
            params = {
                "latitude": ",".join(str(latitude) for latitude, _ in chunk),
                "longitude": ",".join(str(longitude) for _, longitude in chunk),
                "hourly": ",".join(variables),
                "models": RAIN_MODEL,
                "start_date": f"{first_hour.astimezone(UTC):%Y-%m-%d}",
                "end_date": f"{window.end.astimezone(UTC):%Y-%m-%d}",
            }
            answers = get_json(client, url, params)
            # One place comes back on its own, not in a list.
            answers = answers if isinstance(answers, list) else [answers]
            if len(answers) != len(chunk):
                raise SourceError("the rain forecast left out some places")
            for cell, answer in zip(chunk, answers, strict=True):
                hourly = answer["hourly"]
                hours = {}
                for index, label in enumerate(hourly["time"]):
                    at = _parse(label)
                    rain = pick(hourly, index, at)
                    if rain is not None:
                        hours[at] = rain / MM_PER_INCH
                for site in cells[cell]:
                    yield from _as_reported(site, hours, window)


def _as_reported(
    site: ForecastSite, hours: dict[datetime, float], window: GameWindow
) -> Iterator[Reading]:
    if site.source != SourceName.COCORAHS:
        for at, rain in hours.items():
            yield Reading(site.id, at, rain)
        return
    for report in _reports(window):
        day = [rain for at, rain in hours.items() if report - DAY < at <= report]
        if day:
            yield Reading(site.id, report, sum(day))


def _reports(window: GameWindow) -> list[datetime]:
    """When CoCoRaHS reports arrive during a game."""
    first = window.start.astimezone(MOUNTAIN).date() + DAY
    count = (window.end - window.start).days
    return [
        datetime.combine(first + number * DAY, REPORT_TIME, MOUNTAIN)
        for number in range(count)
    ]


def _cell(degrees: float) -> float:
    return round(round(degrees / CELL_DEGREES) * CELL_DEGREES, 2)


def _utc(at: datetime) -> str:
    return f"{at.astimezone(UTC):%Y-%m-%dT%H:%MZ}"


def _parse(text: str) -> datetime:
    return datetime.fromisoformat(text).replace(tzinfo=UTC)
