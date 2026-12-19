"""Volunteer rain gauges from CoCoRaHS. https://data.cocorahs.org/export/"""

from collections.abc import Iterator, Sequence
from datetime import UTC, date, datetime, time, timedelta
from zoneinfo import ZoneInfo

import httpx

from app.models import SiteType, SourceName
from app.sources.base import Reading, SiteRecord, SiteRef
from app.sources.http import get_json, make_client

REPORTS_URL = "https://data.cocorahs.org/export/exportreports.aspx"
LOCAL = ZoneInfo("America/Denver")
# Volunteers read their gauges at about 7 AM for the 24 hours before.
REPORT_TIME = time(7)
TRACE = -1.0
# A station counts as reporting if it filed anything in this window.
REPORTING_WINDOW = timedelta(days=30)


class CocorahsSource:
    name = SourceName.COCORAHS
    initial_lookback = timedelta(days=30)
    # Volunteers often file or correct a report days later.
    overlap = timedelta(days=7)

    def __init__(self, client: httpx.Client | None = None):
        self.client = client or make_client()

    def _reports(self, start: date, end: date) -> list[dict]:
        params = {
            "ReportType": "Daily",
            "Format": "json",
            "ResponseFields": "all",
            "State": "NM",
            "StartDate": f"{start:%m/%d/%Y}",
            "EndDate": f"{end:%m/%d/%Y}",
        }
        return get_json(self.client, REPORTS_URL, params)["data"]["reports"]

    def fetch_sites(self) -> list[SiteRecord]:
        today = datetime.now(LOCAL).date()
        reports = self._reports(today - REPORTING_WINDOW, today)
        # Sorted so a station's newest report supplies its name and position.
        newest = {
            report["st_num"]: report
            for report in sorted(reports, key=lambda report: report["obs_date"])
        }
        return [
            SiteRecord(
                source_id=station,
                site_type=SiteType.RAIN_GAUGE,
                name=report["st_name"].strip(),
                longitude=report["lng"],
                latitude=report["lat"],
                unit="in",
                url=f"https://dex.cocorahs.org/stations/{station}",
            )
            for station, report in newest.items()
        ]

    def fetch_readings(
        self, sites: Sequence[SiteRef], since: datetime
    ) -> Iterator[list[Reading]]:
        yield from self.fetch_history(sites, since, datetime.now(UTC))

    def fetch_history(
        self, sites: Sequence[SiteRef], start: datetime, end: datetime
    ) -> Iterator[list[Reading]]:
        site_ids = {site.source_id: site.id for site in sites}
        readings = []
        first, last = (at.astimezone(LOCAL).date() for at in (start, end))
        for report in self._reports(first, last):
            site_id = site_ids.get(report["st_num"])
            rain = report["totalpcpn"]
            # -1 is a trace: some rain, too little to measure. Other negatives mean
            # no measurement.
            if site_id is None or rain is None or (rain < 0 and rain != TRACE):
                continue
            # One report a day, so key on the day. A corrected time must not add a
            # second row.
            day = date.fromisoformat(report["obs_date"])
            readings.append(
                Reading(
                    site_id=site_id,
                    observed_at=datetime.combine(day, REPORT_TIME, LOCAL).astimezone(
                        UTC
                    ),
                    value=max(rain, 0.0),
                    qualifier="trace" if rain == TRACE else None,
                )
            )
        yield readings
