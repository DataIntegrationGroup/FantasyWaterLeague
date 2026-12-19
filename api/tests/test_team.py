import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.auth import User, current_user
from app.main import app

URL = "/api/v1/team"
LOOK = {"name": "Mud Puppies", "color": "chile", "emblem": "turtle"}


def test_a_team_is_saved_and_changed(client: TestClient):
    assert client.get(URL).json() is None
    assert client.post(URL, json=LOOK).json() == LOOK
    renamed = {**LOOK, "name": "Rio Grande Runners"}
    client.post(URL, json={**renamed, "name": "  Rio Grande Runners "})
    assert client.get(URL).json() == renamed


def test_players_have_their_own_teams(client: TestClient, session: Session):
    client.post(URL, json=LOOK)
    app.dependency_overrides[current_user] = lambda: User(sub="other", name="Other")
    assert client.get(URL).json() is None


@pytest.mark.parametrize(
    "change", [{"name": "   "}, {"name": "x" * 31}, {"color": "pink"}]
)
def test_odd_teams_are_refused(client: TestClient, change: dict):
    assert client.post(URL, json={**LOOK, **change}).status_code == 422
