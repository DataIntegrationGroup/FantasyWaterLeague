"""Forecast parsing, with the upstreams' own formats and no network."""

from datetime import UTC, datetime, timedelta

import httpx
import pytest

from app.models import SiteType, SourceName
from app.scoring import game_window
from app.sources import forecasts
from app.sources.forecasts import ForecastSite

WINDOW = game_window(datetime(2026, 7, 15, tzinfo=UTC))
RIVER = ForecastSite(
    1, SourceName.USGS, "USGS-08330000", SiteType.STREAM_GAUGE, -106.68, 35.09
)
RAIN = ForecastSite(2, SourceName.USGS, "x", SiteType.RAIN_GAUGE, -106.61, 35.05)
VOLUNTEER = ForecastSite(
    3, SourceName.COCORAHS, "y", SiteType.RAIN_GAUGE, -106.59, 35.08
)


def answer(monkeypatch: pytest.MonkeyPatch, handler) -> list[httpx.Request]:
    requests = []

    def respond(request: httpx.Request) -> httpx.Response:
        requests.append(request)
        result = handler(request)
        if isinstance(result, str):
            return httpx.Response(200, text=result)
        return httpx.Response(200, json=result)

    monkeypatch.setattr(
        forecasts,
        "make_client",
        lambda: httpx.Client(transport=httpx.MockTransport(respond)),
    )
    return requests


def test_past_rivers_use_the_last_forecast_before_the_game(monkeypatch) -> None:
    header = (
        "station,issued[UTC],primaryname,primaryunits,secondaryname,"
        "secondaryunits,forecast_valid[UTC],primary_value,secondary_value"
    )
    rows = [
        f"ABQN5,2026-07-{issued},Stage,ft,Flow,kcfs,2026-07-14 06:00,{level},0.1"
        # The game starts at 23:00 UTC on the 13th.
        for issued, level in (("12 13:00", 1.0), ("13 13:00", 2.0), ("13 23:30", 3.0))
    ]
    answer(monkeypatch, lambda _: "\n".join([header, *rows]))
    (reading,) = forecasts.past_rivers([RIVER, RAIN], WINDOW)
    assert (reading.site_id, reading.value) == (1, 2.0)
    assert reading.observed_at == datetime(2026, 7, 14, 6, tzinfo=UTC)


def test_past_rain_never_uses_a_run_from_after_the_start(monkeypatch) -> None:
    start = datetime(2026, 7, 13, tzinfo=UTC)
    times = [start + timedelta(hours=hour) for hour in range(6 * 24)]

    def handler(request: httpx.Request) -> dict:
        assert request.url.params["latitude"] == "35.0"
        hourly = {"time": [f"{at:%Y-%m-%dT%H:%M}" for at in times]}
        # A run from N days ahead says N inches an hour.
        for lead in range(1, 6):
            hourly[f"precipitation_previous_day{lead}"] = [lead * 25.4] * len(times)
        return {"hourly": hourly}

    requests = answer(monkeypatch, handler)
    readings = list(forecasts.past_rain([RAIN, VOLUNTEER], WINDOW))

    # The two gauges share a cell, so one request does.
    assert len(requests) == 1
    for reading in readings:
        if reading.site_id == RAIN.id and reading.observed_at > WINDOW.start:
            assert reading.observed_at - timedelta(days=reading.value) <= WINDOW.start
    # Volunteers report a day's rain each morning, Tuesday to Saturday.
    daily = [reading for reading in readings if reading.site_id == VOLUNTEER.id]
    assert [reading.observed_at.astimezone(UTC).hour for reading in daily] == [13] * 5
    assert daily[0].value == pytest.approx(24)


def test_live_rivers_skip_gauges_without_a_current_forecast(monkeypatch) -> None:
    later = (datetime.now(UTC) + timedelta(days=1)).strftime("%Y-%m-%dT%H:%M:%SZ")

    def gauge(lid: str, until: str) -> dict:
        return {"lid": lid, "status": {"forecast": {"validTime": until}}}

    def handler(request: httpx.Request) -> dict:
        if request.url.path.endswith("/gauges"):
            stale = gauge("AICN5", "0001-01-01T00:00:00Z")
            return {"gauges": [gauge("ABQN5", later), stale, gauge("XXXN5", later)]}
        assert "/ABQN5/" in request.url.path
        steps = [
            {"validTime": later, "primary": 5.1},
            {"validTime": later, "primary": -999},
        ]
        return {"primaryName": "Stage", "primaryUnits": "ft", "data": steps}

    answer(monkeypatch, handler)
    other = ForecastSite(
        4, SourceName.USGS, "USGS-08287000", SiteType.STREAM_GAUGE, -106.4, 36.2
    )
    (reading,) = forecasts.live_rivers([RIVER, other])
    assert (reading.site_id, reading.value) == (1, 5.1)
