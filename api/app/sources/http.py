import json
import logging
import time
from typing import Any

import httpx

from app.sources.base import SourceError

logger = logging.getLogger(__name__)

RETRY_STATUSES = {429, 500, 502, 503, 504}
ATTEMPTS = 4
MAX_WAIT_SECONDS = 60.0


def make_client(headers: dict[str, str] | None = None) -> httpx.Client:
    # NWS rejects requests without a User-Agent.
    return httpx.Client(
        headers={"User-Agent": "fantasy-water-league", **(headers or {})},
        timeout=httpx.Timeout(90, connect=15),
        follow_redirects=True,
    )


def get_json(
    client: httpx.Client, url: str, params: dict[str, Any] | None = None
) -> Any:
    text = get_text(client, url, params)
    try:
        # Station names can hold raw control characters.
        return json.loads(text, strict=False)
    except ValueError as error:
        raise SourceError(f"{url} did not return JSON") from error


def get_text(
    client: httpx.Client, url: str, params: dict[str, Any] | None = None
) -> str:
    """GET a document, retrying timeouts, rate limits and server errors."""
    for attempt in range(1, ATTEMPTS + 1):
        wait = 2.0**attempt
        try:
            response = client.get(url, params=params)
        except httpx.TransportError as error:
            problem = f"{type(error).__name__}: {error}"
        else:
            if response.is_success:
                return response.text
            problem = f"HTTP {response.status_code}"
            if response.status_code not in RETRY_STATUSES:
                raise SourceError(f"{response.url}: {problem}")
            retry_after = response.headers.get("Retry-After", "")
            if retry_after.isdigit():
                wait = float(retry_after)
        if attempt < ATTEMPTS:
            logger.warning("%s: %s, retrying", url, problem)
            time.sleep(min(wait, MAX_WAIT_SECONDS))
    raise SourceError(f"{url}: {problem} after {ATTEMPTS} attempts")


def next_link(document: dict[str, Any]) -> str | None:
    """The next page of an OGC API response, if there is one."""
    links = document.get("links", [])
    return next((link["href"] for link in links if link.get("rel") == "next"), None)
