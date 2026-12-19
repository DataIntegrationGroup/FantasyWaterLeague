from datetime import UTC, datetime, timedelta
from types import SimpleNamespace

import jwt
import pytest
from cryptography.hazmat.primitives.asymmetric import rsa
from fastapi import Depends, FastAPI
from fastapi.testclient import TestClient

from app import auth
from app.main import app as real_app
from app.settings import Settings, get_settings

ISSUER = "https://auth.example.org/application/o/water-league/"
KEY = rsa.generate_private_key(public_exponent=65537, key_size=2048)
OTHER_KEY = rsa.generate_private_key(public_exponent=65537, key_size=2048)


def make_settings(**overrides) -> Settings:
    values = {
        "environment": "production",
        "authentik_url": ISSUER,
        "authentik_client_id": "water-league",
        "authentik_disable_authentication": False,
    }
    return Settings(_env_file=None, **(values | overrides))


def make_token(key=KEY, drop: str | None = None, **overrides) -> str:
    claims = {
        "iss": ISSUER,
        "aud": "water-league",
        "sub": "abc123",
        "name": "Pat Player",
        "exp": datetime.now(UTC) + timedelta(minutes=5),
    } | overrides
    claims.pop(drop, None)
    return jwt.encode(claims, key, algorithm="RS256")


def jwk_client(get_key) -> SimpleNamespace:
    return SimpleNamespace(get_signing_key_from_jwt=get_key)


@pytest.fixture
def client(monkeypatch) -> TestClient:
    """An app with login on and one endpoint that says who is calling."""
    monkeypatch.setattr(
        auth,
        "get_jwk_client",
        lambda issuer: jwk_client(lambda token: KEY.public_key()),
    )
    app = FastAPI()
    app.dependency_overrides[get_settings] = lambda: make_settings()

    @app.get("/me")
    def me(user: auth.User = Depends(auth.current_user)) -> auth.User:
        return user

    return TestClient(app)


def get_me(client: TestClient, token: str):
    return client.get("/me", headers={"Authorization": f"Bearer {token}"})


def test_a_valid_token_identifies_the_player(client) -> None:
    response = get_me(client, make_token())
    assert response.status_code == 200
    assert response.json() == {"sub": "abc123", "name": "Pat Player"}


def test_the_issuer_matches_without_its_trailing_slash(client) -> None:
    assert get_me(client, make_token(iss=ISSUER.rstrip("/"))).status_code == 200


def test_no_token_is_rejected(client) -> None:
    assert client.get("/me").status_code == 401


@pytest.mark.parametrize(
    "token",
    [
        "not-a-token",
        make_token(key=OTHER_KEY),
        make_token(aud="some-other-app"),
        make_token(iss="https://evil.example.org/"),
        make_token(exp=datetime.now(UTC) - timedelta(minutes=5)),
        make_token(drop="exp"),
        make_token(drop="sub"),
        jwt.encode({"sub": "abc123"}, None, algorithm="none"),
    ],
    ids=[
        "junk",
        "key",
        "audience",
        "issuer",
        "expired",
        "no-exp",
        "no-sub",
        "unsigned",
    ],
)
def test_a_bad_token_is_rejected(client, token) -> None:
    assert get_me(client, token).status_code == 401


def test_says_so_when_authentik_is_down(client, monkeypatch) -> None:
    def fail(token):
        raise jwt.PyJWKClientConnectionError("down")

    monkeypatch.setattr(auth, "get_jwk_client", lambda issuer: jwk_client(fail))
    assert get_me(client, make_token()).status_code == 503


@pytest.mark.parametrize(
    "path",
    [
        "/api/v1/sites",
        "/api/v1/sites/1",
        "/api/v1/sites/1/observations",
        "/api/v1/scores",
        "/api/v1/replays",
        "/api/v1/replays/options",
        "/api/v1/ingestion/status",
    ],
)
def test_the_data_needs_login(path) -> None:
    real_app.dependency_overrides[get_settings] = lambda: make_settings()
    try:
        assert TestClient(real_app).get(path).status_code == 401
    finally:
        real_app.dependency_overrides.clear()


def test_login_config_is_public() -> None:
    client = TestClient(real_app)
    off = client.get("/api/v1/auth/config").json()
    assert off == {"login_required": False, "authority": None, "client_id": None}

    real_app.dependency_overrides[get_settings] = lambda: make_settings()
    try:
        on = client.get("/api/v1/auth/config").json()
    finally:
        real_app.dependency_overrides.clear()
    assert on == {
        "login_required": True,
        "authority": ISSUER,
        "client_id": "water-league",
    }


@pytest.mark.parametrize(
    "overrides",
    [
        {"authentik_disable_authentication": True},
        {"authentik_disable_authentication": True, "environment": "staging"},
        {"authentik_url": ""},
        {"authentik_client_id": ""},
    ],
)
def test_refuses_to_start_without_working_login(overrides) -> None:
    with pytest.raises(auth.AuthConfigurationError):
        auth.check_auth_configuration(make_settings(**overrides))


def test_starts_with_login_or_with_the_local_bypass() -> None:
    auth.check_auth_configuration(make_settings())
    auth.check_auth_configuration(
        make_settings(environment="local", authentik_disable_authentication=True)
    )
