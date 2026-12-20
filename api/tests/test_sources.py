"""Each adapter against canned responses shaped like the live APIs."""

from collections.abc import Callable
from datetime import UTC, date, datetime, timedelta

import httpx
import pytest

from app.models import SiteType
from app.sources import http as source_http
from app.sources.base import Reading, SiteRef, SourceError
from app.sources.cocorahs import CocorahsSource
from app.sources.http import get_json
from app.sources.nws import NwsSource, hourly_rain
from app.sources.ocotillo import DEPTH, REASON, OcotilloSource
from app.sources.reservoirs import UsaceSource, UsbrSource
from app.sources.snotel import SnotelSource
from app.sources.usgs import UsgsSource

NOW = datetime.now(UTC)
SINCE = datetime(2026, 12, 17, tzinfo=UTC)


def client(handler: Callable[[httpx.Request], object]) -> httpx.Client:
    def respond(request: httpx.Request) -> httpx.Response:
        result = handler(request)
        if isinstance(result, httpx.Response):
            return result
        return httpx.Response(200, json=result)

    return httpx.Client(transport=httpx.MockTransport(respond))


@pytest.fixture
def no_sleep(monkeypatch: pytest.MonkeyPatch) -> list[float]:
    waits: list[float] = []
    monkeypatch.setattr(source_http.time, "sleep", waits.append)
    return waits


# HTTP


def test_get_json_retries_and_honors_retry_after(no_sleep: list[float]) -> None:
    responses = iter(
        [
            httpx.Response(429, headers={"Retry-After": "7"}),
            httpx.Response(503),
            httpx.Response(200, json={"ok": True}),
        ]
    )
    assert get_json(client(lambda _: next(responses)), "https://x.test") == {"ok": True}
    assert no_sleep == [7.0, 4.0]


def test_get_json_gives_up(no_sleep: list[float]) -> None:
    with pytest.raises(SourceError, match="HTTP 500 after 4 attempts"):
        get_json(client(lambda _: httpx.Response(500)), "https://x.test")
    assert len(no_sleep) == 3


def test_get_json_does_not_retry_a_bad_request(no_sleep: list[float]) -> None:
    with pytest.raises(SourceError, match="HTTP 400"):
        get_json(client(lambda _: httpx.Response(400)), "https://x.test")
    assert no_sleep == []


# USGS


def usgs_latest(site: str, series: str, time: datetime, qualifier=None) -> dict:
    return {
        "geometry": {"type": "Point", "coordinates": [-105.96, 36.21]},
        "properties": {
            "monitoring_location_id": site,
            "time_series_id": series,
            "time": time.isoformat(),
            "value": "3.32",
            "qualifier": qualifier,
        },
    }


def test_usgs_sites_skip_stale_and_seasonal_and_pick_one_series() -> None:
    def handler(request: httpx.Request) -> dict:
        params = request.url.params
        if "monitoring-locations" in request.url.path:
            assert params["id"] == "USGS-1"
            name = {"monitoring_location_name": "RIO GRANDE AT EMBUDO, NM"}
            return {"features": [{"id": "USGS-1", "properties": name}]}
        if "time-series-metadata" in request.url.path:
            assert params["id"] == "primary"
            begin = {"begin": "2007-10-01T07:00:00+00:00"}
            return {"features": [{"id": "primary", "properties": begin}]}
        assert params["state_name"] == "New Mexico"
        if params["parameter_code"] != "00065":
            return {"features": []}
        return {
            "features": [
                usgs_latest("USGS-1", "backup", NOW - timedelta(days=2)),
                usgs_latest("USGS-1", "primary", NOW),
                usgs_latest("USGS-2", "old", NOW - timedelta(days=60)),
                usgs_latest("USGS-3", "winter", NOW, ["SEASONAL"]),
            ]
        }

    (site,) = UsgsSource(client=client(handler)).fetch_sites()
    assert site.source_id == "USGS-1"
    assert site.series_id == "primary"
    assert site.name == "RIO GRANDE AT EMBUDO, NM"
    assert site.measured_since == date(2007, 10, 1)
    assert site.site_type == SiteType.STREAM_GAUGE
    assert (site.longitude, site.latitude) == (-105.96, 36.21)


def test_usgs_readings_follow_pages_and_drop_unusable_values() -> None:
    def reading(series: str, hour: int, value: str | None, qualifier=None) -> dict:
        return {
            "properties": {
                "time_series_id": series,
                "time": f"2026-12-17T{hour:02}:00:00+00:00",
                "value": value,
                "qualifier": qualifier,
            }
        }

    def handler(request: httpx.Request) -> dict:
        if "cursor" in request.url.params:
            return {"features": [reading("stage", 2, "3.31", ["ICE", "ESTIMATED"])]}
        assert request.url.params["datetime"] == "2026-12-17T00:00:00Z/.."
        if request.url.params["parameter_code"] == "00065":
            return {
                "features": [
                    reading("stage", 0, "3.32"),
                    reading("stage", 1, None, ["EQUIP"]),
                    reading("not cataloged", 1, "9.99"),
                ],
                "links": [{"rel": "next", "href": "https://x.test/items?cursor=a"}],
            }
        if request.url.params["parameter_code"] == "00045":
            return {
                "features": [reading("rain", 0, "15.77"), reading("rain", 1, "0.05")]
            }
        return {"features": []}

    sites = [
        SiteRef(1, "USGS-1", SiteType.STREAM_GAUGE, "stage"),
        SiteRef(2, "USGS-1", SiteType.RAIN_GAUGE, "rain"),
    ]
    batches = UsgsSource(client=client(handler)).fetch_readings(sites, SINCE)
    assert [reading for batch in batches for reading in batch] == [
        Reading(1, SINCE, 3.32),
        Reading(1, SINCE + timedelta(hours=2), 3.31, "ICE,ESTIMATED"),
        Reading(2, SINCE + timedelta(hours=1), 0.05),
    ]


# Ocotillo


def test_ocotillo_sites_skip_wells_not_measured_lately() -> None:
    def well(id_: int, measured_at: datetime | None) -> dict:
        return {
            "id": id_,
            "geometry": {"type": "Point", "coordinates": [-107.27, 34.10]},
            "properties": {
                "name": f"MG-{id_:03}",
                "last_water_level_datetime": measured_at and measured_at.isoformat(),
            },
        }

    wells = [
        well(30, NOW - timedelta(days=42)),
        well(31, NOW - timedelta(days=2000)),
        well(32, None),
    ]
    source = OcotilloSource(client=client(lambda _: {"features": wells}))
    (site,) = source.fetch_sites()
    assert (site.source_id, site.name, site.unit) == ("30", "MG-030", "ft")


def test_ocotillo_readings_keep_the_reason_and_skip_missing_depths() -> None:
    coverage = {
        "id": "6003",
        "domain": {
            "axes": {
                "t": {
                    "values": [
                        "2026-05-21T17:30:07+00:00",
                        "2026-08-01T00:00:00+00:00",
                        "2026-11-06T17:50:00+00:00",
                    ]
                }
            }
        },
        "ranges": {
            DEPTH: {"values": [129.65, None, 129.72]},
            REASON: {"values": ["Site was pumped recently", "Site was dry", None]},
        },
    }
    document = {"coverages": [coverage, {**coverage, "id": "not cataloged"}]}
    source = OcotilloSource(client=client(lambda _: document))
    sites = [SiteRef(7, "6003", SiteType.GROUNDWATER_WELL)]
    (batch,) = source.fetch_readings(sites, SINCE)
    assert [(reading.value, reading.qualifier) for reading in batch] == [
        (129.65, "Site was pumped recently"),
        (129.72, None),
    ]


# NWS


def metar(time: str, mm: float | None, remarks: str = "AO2", qc: str = "V") -> dict:
    return {
        "timestamp": f"2026-12-17T{time}:00+00:00",
        "rawMessage": f"KSRR 17{time.replace(':', '')}Z AUTO RMK {remarks}",
        "precipitationLastHour": {"value": mm, "qualityControl": qc},
    }


def test_hourly_rain_takes_the_running_total_not_the_sum() -> None:
    hours = hourly_rain(
        iter([metar("12:52", 5.08), metar("12:33", 2.54), metar("12:20", 1.0)])
    )
    assert hours == {datetime(2026, 12, 17, 12, tzinfo=UTC): 5.08}


@pytest.mark.parametrize(
    ("observation", "expected"),
    [
        (metar("12:52", None), [0.0]),
        (metar("12:52", None, "AO2 PNO"), []),
        (metar("12:52", None, "AO1"), []),
        (metar("12:52", 50.0, qc="X"), []),
        ({"timestamp": "2026-12-17T12:55:00+00:00", "rawMessage": ""}, []),
    ],
    ids=["dry", "gauge down", "no sensor", "failed quality check", "5-minute feed"],
)
def test_hourly_rain_tells_dry_from_unknown(observation: dict, expected: list) -> None:
    assert list(hourly_rain(iter([observation])).values()) == expected


def test_nws_sites_are_airports_with_a_rain_sensor() -> None:
    def handler(request: httpx.Request) -> dict:
        path = request.url.path
        if "cursor" in request.url.params:
            return {"features": []}
        if path == "/stations":
            return {
                "features": [
                    {
                        "geometry": {"coordinates": [-105.53, 33.46]},
                        "properties": {"stationIdentifier": id_, "name": id_},
                    }
                    for id_ in ("KSRR", "KCVN", "00NMC")
                ],
                "pagination": {"next": "https://api.weather.gov/stations?cursor=a"},
            }
        assert "00NMC" not in path
        remarks = "AO2" if "KSRR" in path else "AO2 PNO"
        return {"features": [{"properties": metar("12:52", None, remarks)}]}

    sites = NwsSource(client=client(handler)).fetch_sites()
    assert [site.source_id for site in sites] == ["KSRR"]


def test_nws_saves_the_other_stations_when_one_fails() -> None:
    def handler(request: httpx.Request) -> object:
        if "KBAD" in request.url.path:
            return httpx.Response(404)
        # Rounded down to the hour.
        assert request.url.params["start"] == "2026-12-17T12:00:00Z"
        return {"features": [{"properties": metar("12:52", 2.54)}]}

    sites = [
        SiteRef(1, "KBAD", SiteType.RAIN_GAUGE),
        SiteRef(2, "KSRR", SiteType.RAIN_GAUGE),
    ]
    since = datetime(2026, 12, 17, 12, 55, tzinfo=UTC)
    batches = NwsSource(client=client(handler)).fetch_readings(sites, since)
    hour = datetime(2026, 12, 17, 12, tzinfo=UTC)
    assert next(batches) == [Reading(2, hour, 0.1)]
    with pytest.raises(SourceError, match="KBAD"):
        next(batches)


# CoCoRaHS


def cocorahs_report(day: str, rain: float, name: str = "Las Cruces 2.1 NNE") -> dict:
    return {
        "st_num": "NM-DA-350",
        "st_name": name,
        "obs_date": day,
        "obs_time": "04:00 AM",
        "lat": 32.36,
        "lng": -106.73,
        "totalpcpn": rain,
    }


def cocorahs(reports: list[dict]) -> CocorahsSource:
    return CocorahsSource(client=client(lambda _: {"data": {"reports": reports}}))


def test_cocorahs_site_uses_its_newest_report() -> None:
    (site,) = cocorahs(
        [
            cocorahs_report("2026-12-18", 0.0, "New name"),
            cocorahs_report("2026-12-01", 0.0, "Old name"),
        ]
    ).fetch_sites()
    assert (site.source_id, site.name) == ("NM-DA-350", "New name")


def test_cocorahs_readings_handle_traces_and_missing_values() -> None:
    source = cocorahs(
        [
            cocorahs_report("2026-12-18", 0.79),
            cocorahs_report("2026-12-17", -1.0),
            cocorahs_report("2026-12-16", -2.0),
            cocorahs_report("2026-07-20", 0.1),
        ]
    )
    (batch,) = source.fetch_readings(
        [SiteRef(5, "NM-DA-350", SiteType.RAIN_GAUGE)], SINCE
    )
    # 7 AM Mountain: 14:00 UTC in winter, 13:00 in summer.
    assert batch == [
        Reading(5, datetime(2026, 12, 18, 14, tzinfo=UTC), 0.79),
        Reading(5, datetime(2026, 12, 17, 14, tzinfo=UTC), 0.0, "trace"),
        Reading(5, datetime(2026, 7, 20, 13, tzinfo=UTC), 0.1),
    ]


# SNOTEL


def test_snotel() -> None:
    def respond(request: httpx.Request) -> object:
        if request.url.path.endswith("/stations"):
            return [
                {
                    "stationTriplet": "316:NM:SNTL",
                    "stationId": "316",
                    "name": "Bateman",
                    "longitude": -106.3,
                    "latitude": 36.5,
                    "dataTimeZone": -8.0,
                    "beginDate": "1978-10-01 00:00",
                }
            ]
        assert request.url.params["beginDate"] == "2026-12-17"
        values = [
            {"date": "2026-12-17", "value": 2.6},
            {"date": "2026-12-18", "value": None},
        ]
        return [{"stationTriplet": "316:NM:SNTL", "data": [{"values": values}]}]

    source = SnotelSource(client(respond))
    (site,) = source.fetch_sites()
    assert site.site_type == SiteType.SNOW_STATION
    assert site.measured_since == date(1978, 10, 1)
    ref = SiteRef(1, site.source_id, site.site_type, site.series_id)
    (readings,) = source.fetch_readings([ref], SINCE)
    assert readings == [Reading(1, datetime(2026, 12, 17, 8, tzinfo=UTC), 2.6)]


# Reservoirs


def test_usbr_reads_every_page(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr("app.sources.reservoirs.PAGE", 1)

    def respond(request: httpx.Request) -> object:
        page = int(request.url.params["page"])
        day = {"dateTime": f"2026-12-1{page}T07:00:00+00:00", "result": 400.0 + page}
        return {"meta": {"totalItems": 2}, "data": [{"attributes": day}]}

    source = UsbrSource(client(respond))
    butte = next(site for site in source.fetch_sites() if site.source_id == "323")
    ref = SiteRef(1, butte.source_id, butte.site_type, butte.series_id)
    readings = [one for page in source.fetch_readings([ref], SINCE) for one in page]
    assert readings == [
        Reading(1, datetime(2026, 12, 11, 7, tzinfo=UTC), 401.0),
        Reading(1, datetime(2026, 12, 12, 7, tzinfo=UTC), 402.0),
    ]


def test_usace_skips_missing_days() -> None:
    at = datetime(2026, 12, 17, 7, tzinfo=UTC)
    values = [[at.timestamp() * 1000, 99_123.4, 0], [at.timestamp() * 1000, None, 5]]
    source = UsaceSource(client(lambda _: {"values": values}))
    (site,) = source.fetch_sites()
    ref = SiteRef(1, site.source_id, site.site_type, site.series_id)
    assert list(source.fetch_readings([ref], SINCE)) == [[Reading(1, at, 99_123)]]
