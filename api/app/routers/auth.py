from typing import Annotated

from fastapi import APIRouter, Depends

from app.schemas import AuthConfig
from app.settings import Settings, get_settings

router = APIRouter(prefix="/auth", tags=["auth"])


@router.get("/config")
def auth_config(settings: Annotated[Settings, Depends(get_settings)]) -> AuthConfig:
    """Whether the UI has to sign people in, and where. Nothing here is secret."""
    if settings.authentik_disable_authentication:
        return AuthConfig(login_required=False)
    return AuthConfig(
        login_required=True,
        authority=settings.authentik_url,
        client_id=settings.authentik_client_id,
    )
