from fastapi import Depends, FastAPI
from fastapi.middleware.cors import CORSMiddleware
from posthog.integrations.asgi import PosthogASGIMiddleware

from app.auth import check_auth_configuration, current_user
from app.ogcapi import mount_ogcapi
from app.observability import get_posthog
from app.routers import (
    auth,
    drought,
    health,
    hunts,
    ingestion,
    leaderboard,
    replays,
    scores,
    sites,
    team,
)
from app.settings import get_settings


def create_app() -> FastAPI:
    settings = get_settings()
    check_auth_configuration(settings)

    app = FastAPI(title="Fantasy Water League API", version="0.1.0")
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )
    if posthog := get_posthog():
        app.add_middleware(PosthogASGIMiddleware, client=posthog)
    for module in (health, auth):
        app.include_router(module.router, prefix="/api/v1")
    for module in (
        sites,
        scores,
        replays,
        hunts,
        leaderboard,
        team,
        ingestion,
        drought,
    ):
        app.include_router(
            module.router, prefix="/api/v1", dependencies=[Depends(current_user)]
        )
    # Open to anyone, like the STAC API. It only has what is public already.
    mount_ogcapi(app, settings.ogcapi_url)
    return app


app = create_app()
