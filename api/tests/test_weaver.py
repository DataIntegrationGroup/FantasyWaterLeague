from datetime import UTC, datetime

import httpx
import pytest

from app.models import Site, SiteType, SourceName
from app.sources.base import SourceError
from app.sources.weaver import fetch_levels

WELL = Site(
    source=SourceName.OCOTILLO, source_id="904", site_type=SiteType.GROUNDWATER_WELL
)


def client(status: int, body: dict) -> tuple[httpx.Client, list[httpx.Request]]:
    requests = []

    def answer(request: httpx.Request) -> httpx.Response:
        requests.append(request)
        return httpx.Response(status, json=body)

    return httpx.Client(transport=httpx.MockTransport(answer)), requests


def level(at: str | None, value: float | None) -> dict:
    return {"properties": {"datetime": at, "parameter_value": value}}


def test_levels_come_back_oldest_first():
    weaver, requests = client(
        200,
        {
            "features": [
                level("2018-07-16T12:10:00+00:00", 7.6),
                level("2016-03-29T00:00:00+00:00", 8.15),
                level("2019-01-01T00:00:00+00:00", None),
                level(None, 7.0),
            ]
        },
    )
    assert fetch_levels(WELL, weaver) == [
        (datetime(2016, 3, 29, tzinfo=UTC), 8.15),
        (datetime(2018, 7, 16, 12, 10, tzinfo=UTC), 7.6),
    ]
    assert requests[0].url.params["source"] == "NMBGMR"
    assert requests[0].url.params["id"] == "904"


def test_other_sites_are_not_looked_up():
    weaver, requests = client(200, {"features": []})
    stream = Site(
        source=SourceName.USGS, source_id="USGS-1", site_type=SiteType.STREAM_GAUGE
    )
    assert fetch_levels(stream, weaver) == []
    assert requests == []


def test_an_outage_is_a_source_error():
    weaver, _ = client(503, {})
    with pytest.raises(SourceError):
        fetch_levels(WELL, weaver)
