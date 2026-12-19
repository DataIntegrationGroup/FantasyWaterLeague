"""Login. Players sign in to Authentik in the browser and send us its access token."""

from dataclasses import dataclass
from functools import lru_cache
from typing import Annotated

import jwt
from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from app.settings import Settings, get_settings

# The only ENVIRONMENT in which login can be switched off.
LOCAL = "local"

bearer = HTTPBearer(auto_error=False, description="An Authentik access token")


class AuthConfigurationError(RuntimeError):
    """The API would start without working login."""


@dataclass(frozen=True)
class User:
    # Authentik's id for the person. Stable, unlike their name or email.
    sub: str
    name: str


LOCAL_USER = User(sub="local-developer", name="Local developer")


def check_auth_configuration(settings: Settings) -> None:
    """Refuse to start if login is off outside local development, or half set up."""
    if settings.authentik_disable_authentication:
        if settings.environment != LOCAL:
            raise AuthConfigurationError(
                "AUTHENTIK_DISABLE_AUTHENTICATION only works with ENVIRONMENT=local, "
                f"but ENVIRONMENT is {settings.environment!r}."
            )
    elif not (settings.authentik_url and settings.authentik_client_id):
        raise AuthConfigurationError(
            "Login is required: set AUTHENTIK_URL and AUTHENTIK_CLIENT_ID. For local "
            "development, set ENVIRONMENT=local and "
            "AUTHENTIK_DISABLE_AUTHENTICATION=true instead."
        )


@lru_cache
def get_jwk_client(issuer: str) -> jwt.PyJWKClient:
    """Authentik's signing keys. Cached, and fetched again when a new key appears."""
    return jwt.PyJWKClient(f"{issuer.rstrip('/')}/jwks/", timeout=10)


def current_user(
    credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(bearer)],
    settings: Annotated[Settings, Depends(get_settings)],
) -> User:
    if settings.authentik_disable_authentication:
        return LOCAL_USER
    if credentials is None:
        raise _unauthorized("Sign in first")

    issuer = settings.authentik_url.rstrip("/")
    token = credentials.credentials
    try:
        claims = jwt.decode(
            token,
            get_jwk_client(issuer).get_signing_key_from_jwt(token),
            algorithms=["RS256"],
            audience=settings.authentik_client_id,
            # People copy the issuer with and without its trailing slash.
            issuer=[issuer, f"{issuer}/"],
            options={"require": ["exp", "iss", "aud", "sub"]},
        )
    except jwt.PyJWKClientConnectionError as error:
        raise HTTPException(
            status.HTTP_503_SERVICE_UNAVAILABLE, "Could not reach the login service"
        ) from error
    except jwt.PyJWTError as error:
        raise _unauthorized("Invalid or expired token") from error
    name = claims.get("name") or claims.get("preferred_username") or claims["sub"]
    return User(sub=claims["sub"], name=name)


def _unauthorized(detail: str) -> HTTPException:
    return HTTPException(
        status.HTTP_401_UNAUTHORIZED, detail, headers={"WWW-Authenticate": "Bearer"}
    )
