"""Application factory."""

from contextlib import asynccontextmanager

from fastapi import FastAPI
from sqlalchemy.orm import sessionmaker

from openvitae import __version__
from openvitae.api.routes import api_router
from openvitae.config import Settings, get_settings
from openvitae.db import create_db_engine
from openvitae.middleware import install_middleware
from openvitae.scheduler import start_scheduler
from openvitae.security import LoginThrottle, TwoFactorChallenges
from openvitae.web import mount_web_app


def create_app(settings: Settings | None = None) -> FastAPI:
    """Build the app. Migrations are applied separately, before serving (see ``cli serve``)."""
    settings = settings or get_settings()
    engine = create_db_engine(settings.db_path)
    session_factory = sessionmaker(engine, expire_on_commit=False)

    @asynccontextmanager
    async def lifespan(_app: FastAPI):
        scheduler = (
            start_scheduler(settings, session_factory) if settings.scheduler_enabled else None
        )
        try:
            yield
        finally:
            if scheduler is not None:
                scheduler.shutdown(wait=False)
            engine.dispose()

    app = FastAPI(
        title="openVitae",
        version=__version__,
        lifespan=lifespan,
        openapi_url="/api/openapi.json",
        docs_url="/api/docs" if settings.api_docs_enabled else None,
        redoc_url=None,
    )
    app.state.settings = settings
    app.state.session_factory = session_factory
    # 10 failed sign-ins per 15 minutes, per client address and per username.
    app.state.login_throttle_by_ip = LoginThrottle(max_failures=10, window_seconds=900)
    app.state.login_throttle_by_user = LoginThrottle(max_failures=10, window_seconds=900)
    # Wrong two-factor codes: 10 per day per user, so codes can't be guessed even with the
    # password (3 valid codes in a million at any moment).
    app.state.two_factor_throttle = LoginThrottle(max_failures=10, window_seconds=86400)
    app.state.two_factor_challenges = TwoFactorChallenges()

    install_middleware(app)
    app.include_router(api_router, prefix="/api")
    if settings.static_dir is not None:
        mount_web_app(app, settings.static_dir)
    return app
