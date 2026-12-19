from fastapi import Depends, FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.auth import check_auth_configuration, current_user
from app.observability import init_sentry
from app.routers import auth, health, ingestion, replays, scores, sites
from app.settings import get_settings


def create_app() -> FastAPI:
    settings = get_settings()
    check_auth_configuration(settings)
    init_sentry()

    app = FastAPI(title="Fantasy Water League API", version="0.1.0")
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )
    for module in (health, auth):
        app.include_router(module.router, prefix="/api/v1")
    for module in (sites, scores, replays, ingestion):
        app.include_router(
            module.router, prefix="/api/v1", dependencies=[Depends(current_user)]
        )
    return app


app = create_app()
