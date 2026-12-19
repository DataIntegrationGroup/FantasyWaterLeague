from collections.abc import Iterator

import pytest
from fastapi.testclient import TestClient
from posthog import Posthog

from app import main, observability
from app.settings import Settings


@pytest.fixture(autouse=True)
def fresh_client() -> Iterator[None]:
    observability.get_posthog.cache_clear()
    yield
    observability.get_posthog.cache_clear()


def test_nothing_is_sent_without_a_key(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(observability, "get_settings", lambda: Settings(posthog_key=""))
    assert observability.get_posthog() is None
    observability.report(ValueError("ignored"))


def test_a_failed_request_is_reported(monkeypatch: pytest.MonkeyPatch) -> None:
    events = []
    posthog = Posthog(
        "test-key", send=False, before_send=events.append, sync_mode=False
    )
    posthog.enable_exception_autocapture = True
    monkeypatch.setattr(main, "get_posthog", lambda: posthog)
    app = main.create_app()

    @app.get("/broken")
    def broken() -> None:
        raise RuntimeError("out of water")

    response = TestClient(app, raise_server_exceptions=False).get("/broken")

    assert response.status_code == 500
    [event] = events
    assert event["event"] == "$exception"
    assert event["properties"]["$exception_list"][0]["value"] == "out of water"
