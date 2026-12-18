import os

import pytest
from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)


def test_health() -> None:
    response = client.get("/api/v1/health")
    assert response.status_code == 200
    assert response.json() == {"status": "ok"}


@pytest.mark.db
@pytest.mark.skipif("DATABASE_URL" not in os.environ, reason="no database")
def test_health_db_reports_postgis() -> None:
    response = client.get("/api/v1/health/db")
    assert response.status_code == 200
    assert response.json()["postgis"]
