"""Application factory."""

import logging
import threading
from collections.abc import Callable
from contextlib import asynccontextmanager

from fastapi import FastAPI
from sqlalchemy import select
from sqlalchemy.orm import sessionmaker

from openvitae import __version__
from openvitae.api.routes import api_router
from openvitae.assistant import mount_assistant
from openvitae.coach import post_json as coach_post
from openvitae.config import Settings, get_settings
from openvitae.db import BACKGROUND_WAIT_MS, create_db_engine
from openvitae.middleware import install_middleware
from openvitae.models import User
from openvitae.scheduler import start_scheduler
from openvitae.security import LoginThrottle, TwoFactorChallenges, new_setup_code
from openvitae.services.food_lookup import get_json as food_lookup_get
from openvitae.services.garmin import GarminLogins, open_session
from openvitae.services.notify import send as send_notification
from openvitae.services.recordings import missing_samples, rebuild_samples
from openvitae.web import mount_web_app

log = logging.getLogger(__name__)


def _announce_setup_code(session_factory: sessionmaker, code: str) -> None:
    """While no account exists, the log says the code that first-run setup asks for."""
    with session_factory() as db:
        if db.scalar(select(User.id).limit(1)) is None:
            log.warning("First-run setup: in a browser, enter this setup code: %s", code)


def _in_background(task: Callable[[], None]) -> None:
    threading.Thread(target=task, name="openvitae-task", daemon=True).start()


def create_app(settings: Settings | None = None) -> FastAPI:
    """Build the app. Migrations are applied separately, before serving (see ``cli serve``)."""
    settings = settings or get_settings()
    engine = create_db_engine(settings.db_path)
    session_factory = sessionmaker(engine, expire_on_commit=False)
    # For background work (syncs, imports, notifications), which can wait out a long write.
    background_engine = create_db_engine(settings.db_path, wait_ms=BACKGROUND_WAIT_MS)
    background_sessions = sessionmaker(background_engine, expire_on_commit=False)

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        _announce_setup_code(session_factory, app.state.setup_code)
        with session_factory() as db:
            restored_lean = missing_samples(db)
        if restored_lean:  # a lean backup was restored: its samples come from the files
            app.state.run_background(
                lambda: rebuild_samples(settings.files_dir, background_sessions)
            )
        scheduler = (
            start_scheduler(settings, background_sessions, app.state)
            if settings.scheduler_enabled
            else None
        )
        try:
            # The assistant tools (MCP) handle their requests through this session manager.
            async with app.state.assistant.session_manager.run():
                yield
        finally:
            if scheduler is not None:
                scheduler.shutdown(wait=False)
            engine.dispose()
            background_engine.dispose()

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
    app.state.background_sessions = background_sessions
    app.state.setup_code = settings.setup_code or new_setup_code()
    # 10 failed sign-ins per 15 minutes, per client address and per username.
    app.state.login_throttle_by_ip = LoginThrottle(max_failures=10, window_seconds=900)
    app.state.login_throttle_by_user = LoginThrottle(max_failures=10, window_seconds=900)
    # Wrong two-factor codes: 10 per day per user, so codes can't be guessed even with the
    # password (3 valid codes in a million at any moment).
    app.state.two_factor_throttle = LoginThrottle(max_failures=10, window_seconds=86400)
    app.state.two_factor_challenges = TwoFactorChallenges()
    # Garmin Connect: sign-ins waiting for a code, how sessions are opened, and where syncs
    # started from a request run (tests swap these for fakes).
    app.state.garmin_logins = GarminLogins()
    app.state.garmin_opener = open_session
    app.state.run_background = _in_background
    app.state.notify_sender = send_notification
    # How the coach reaches its model (tests swap in a fake).
    app.state.coach_post = coach_post
    # Questions stopped to ask the person about a kind of data (see api.coach).
    app.state.coach_paused = {}
    # How barcodes are looked up (tests swap in a fake).
    app.state.food_lookup_get = food_lookup_get

    install_middleware(app)
    app.include_router(api_router, prefix="/api")
    app.state.assistant = mount_assistant(app, session_factory)
    if settings.static_dir is not None:
        mount_web_app(app, settings.static_dir)
    return app
