from fastapi import Depends, FastAPI
from fastapi.middleware.cors import CORSMiddleware
from posthog.integrations.asgi import PosthogASGIMiddleware

from app.auth import check_auth_configuration, current_user
from app.observability import get_posthog
from app.routers import (
    auth,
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
    for module in (sites, scores, replays, hunts, leaderboard, team, ingestion):
        app.include_router(
            module.router, prefix="/api/v1", dependencies=[Depends(current_user)]
        )
    return app


app = create_app()
