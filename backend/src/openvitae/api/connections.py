"""Linking Garmin Connect, and syncing with it."""

import datetime as dt
from typing import Annotated, Literal
from zoneinfo import ZoneInfo

from fastapi import APIRouter, HTTPException, Request, status
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from openvitae.api.deps import AppSettings, BrowserOnly, CurrentUser, DbSession, UserCatalog
from openvitae.api.profile import get_profile
from openvitae.ids import uuid7
from openvitae.models import Connection, ConnectorItem, User
from openvitae.models.base import utcnow
from openvitae.services.garmin import (
    LoginRefused,
    SignedOut,
    SlowDown,
    Unavailable,
    forget_tokens,
    token_dir,
)
from openvitae.services.garmin_sync import (
    FIRST_DAYS,
    GARMIN_ITEMS,
    PROVIDER,
    RECENT_DAYS,
    GarminItem,
    claim,
    fetched_counts,
    forget,
    is_syncing,
    run_sync,
)

router = APIRouter(prefix="/connections/garmin", tags=["connections"], dependencies=[UserCatalog])

ConnectionState = Literal["not_connected", "waiting_for_code", "connected", "signed_out"]


class GarminStatus(BaseModel):
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)

    state: ConnectionState
    account_name: str | None = None
    sync_activities: bool = True
    sync_wellness: bool = True
    # What isn't brought in (see GarminItem), and how much of each item is already in: days of
    # readings for a daily number, 1 for a training status or race predictions kept.
    left_out: list[GarminItem] = Field(default_factory=list)
    fetched: dict[str, int] = Field(default_factory=dict)
    syncing: bool = False
    last_sync_at: dt.datetime | None = None
    last_attempt_at: dt.datetime | None = None
    last_error: str | None = None
    paused_until: dt.datetime | None = None
    # Activities that started up to here have been fetched, and daily data up to this day.
    activities_until: dt.datetime | None = None
    wellness_until: dt.date | None = None
    # History asked for, and how far back it has been fetched so far.
    history_from: dt.date | None = None
    activities_history_to: dt.date | None = None
    wellness_history_to: dt.date | None = None
    activities_fetched: int = 0


class GarminLoginIn(BaseModel):
    email: Annotated[str, Field(min_length=3, max_length=200)]
    password: Annotated[str, Field(min_length=1, max_length=200)]


class GarminCodeIn(BaseModel):
    code: Annotated[str, Field(min_length=4, max_length=12)]


class GarminSettings(BaseModel):
    """Only the fields sent are changed. Set history_from to fetch history back to that day."""

    sync_activities: bool | None = None
    sync_wellness: bool | None = None
    left_out: Annotated[list[GarminItem], Field(max_length=len(GARMIN_ITEMS))] | None = None
    history_from: dt.date | None = None


def _connection(db: Session, user: User) -> Connection | None:
    return db.scalar(
        select(Connection).where(Connection.user_id == user.id, Connection.provider == PROVIDER)
    )


def _status(request: Request, db: Session, user: User) -> GarminStatus:
    if request.app.state.garmin_logins.waiting_for_code(user.id):
        return GarminStatus(state="waiting_for_code")
    connection = _connection(db, user)
    if connection is None:
        return GarminStatus(state="not_connected")
    fetched = db.scalar(
        select(func.count()).where(
            ConnectorItem.user_id == user.id, ConnectorItem.provider == PROVIDER
        )
    )
    return GarminStatus(
        state="connected" if connection.status == "connected" else "signed_out",
        account_name=connection.account_name,
        sync_activities=connection.sync_activities,
        sync_wellness=connection.sync_wellness,
        left_out=[item for item in GARMIN_ITEMS if item in (connection.left_out or ())],
        fetched=fetched_counts(db, connection),
        syncing=is_syncing(user.id),
        last_sync_at=connection.last_sync_at,
        last_attempt_at=connection.last_attempt_at,
        last_error=connection.last_error,
        paused_until=connection.paused_until,
        activities_until=connection.activities_until,
        wellness_until=connection.wellness_until,
        history_from=connection.history_from,
        activities_history_to=connection.activities_history_to,
        wellness_history_to=connection.wellness_history_to,
        activities_fetched=fetched or 0,
    )


def _start_sync(request: Request, user: User) -> None:
    """Sync in the background; marked as running straight away, so a status read right after
    this says so."""
    state = request.app.state
    if not claim(user.id):
        return  # one is already running
    state.run_background(
        lambda: run_sync(
            state.settings,
            state.background_sessions,
            user.id,
            opener=state.garmin_opener,
            claimed=True,
        )
    )


def _connected(request: Request, db: Session, user: User) -> GarminStatus:
    """After a successful sign-in: save the link (new, or signed in again) and start a sync."""
    connection = _connection(db, user)
    if connection is None:
        # New activities from the last 30 days come first; daily data from the last few days
        # first, then the rest of the 30 days as history. History takes in the whole of the
        # day the new ones start on (what's fetched already is skipped), and days are yours.
        start = utcnow() - dt.timedelta(days=FIRST_DAYS)
        today = dt.datetime.now(ZoneInfo(get_profile(db, user).timezone)).date()
        connection = Connection(
            id=uuid7(),
            user_id=user.id,
            provider=PROVIDER,
            activities_until=start,
            activities_history_to=start.date() + dt.timedelta(days=1),
            history_from=today - dt.timedelta(days=FIRST_DAYS - 1),
            wellness_history_to=today - dt.timedelta(days=RECENT_DAYS - 1),
        )
        db.add(connection)
    connection.status = "connected"
    connection.last_error = None
    connection.paused_until = None
    db.commit()
    _start_sync(request, user)
    return _status(request, db, user)


def _refused(error: Exception) -> HTTPException:
    if isinstance(error, LoginRefused):
        return HTTPException(status.HTTP_400_BAD_REQUEST, detail=str(error))
    if isinstance(error, SlowDown):
        return HTTPException(status.HTTP_429_TOO_MANY_REQUESTS, detail=str(error))
    return HTTPException(status.HTTP_502_BAD_GATEWAY, detail=str(error))


@router.get("")
def read_garmin(request: Request, user: CurrentUser, db: DbSession) -> GarminStatus:
    return _status(request, db, user)


@router.post("/login", dependencies=[BrowserOnly])
def sign_in_to_garmin(
    body: GarminLoginIn, request: Request, user: CurrentUser, db: DbSession, settings: AppSettings
) -> GarminStatus:
    """Sign in with your Garmin Connect email and password. They're sent to Garmin and not
    kept; if Garmin asks for a code, send it to /code."""
    get_profile(db, user)
    directory = token_dir(settings.secrets_dir, user.id)
    try:
        outcome = request.app.state.garmin_logins.start(
            user.id, body.email.strip(), body.password, directory
        )
    except (LoginRefused, SlowDown, Unavailable, SignedOut) as error:
        raise _refused(error) from None
    if outcome == "needs_code":
        return GarminStatus(state="waiting_for_code")
    return _connected(request, db, user)


@router.post("/code", dependencies=[BrowserOnly])
def send_garmin_code(
    body: GarminCodeIn, request: Request, user: CurrentUser, db: DbSession, settings: AppSettings
) -> GarminStatus:
    """The two-factor code Garmin sent by email or shows in its app."""
    directory = token_dir(settings.secrets_dir, user.id)
    try:
        request.app.state.garmin_logins.finish(user.id, body.code, directory)
    except (LoginRefused, SlowDown, Unavailable, SignedOut) as error:
        raise _refused(error) from None
    return _connected(request, db, user)


@router.post("/sync", status_code=status.HTTP_202_ACCEPTED)
def sync_garmin_now(request: Request, user: CurrentUser, db: DbSession) -> GarminStatus:
    """Start a sync in the background; poll GET for when it's done."""
    connection = _connection(db, user)
    if connection is None or connection.status != "connected":
        raise HTTPException(status.HTTP_409_CONFLICT, detail="Garmin Connect isn't linked")
    connection.paused_until = None  # asking for a sync is worth one try
    db.commit()
    _start_sync(request, user)
    return _status(request, db, user)


@router.patch("")
def update_garmin(
    body: GarminSettings, request: Request, user: CurrentUser, db: DbSession
) -> GarminStatus:
    connection = _connection(db, user)
    if connection is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Garmin Connect isn't linked")
    changes = body.model_dump(exclude_unset=True)
    for name in ("sync_activities", "sync_wellness"):
        if changes.get(name) is not None:
            setattr(connection, name, changes[name])
    if changes.get("left_out") is not None:
        connection.left_out = [item for item in GARMIN_ITEMS if item in changes["left_out"]]
    if "history_from" in changes:
        start = changes["history_from"]
        today = dt.datetime.now(ZoneInfo(get_profile(db, user).timezone)).date()
        if start is not None and not dt.date(2000, 1, 1) <= start <= today:
            raise HTTPException(
                status.HTTP_422_UNPROCESSABLE_CONTENT, detail="Pick a day in the past"
            )
        connection.history_from = start
    db.commit()
    return _status(request, db, user)


@router.delete("/fetched/{item}")
def forget_garmin_item(
    item: GarminItem, request: Request, user: CurrentUser, db: DbSession
) -> GarminStatus:
    """Remove what was already brought in of one item, such as stress readings, once it's left
    out (so the next sync doesn't bring it back). Readings you entered yourself stay."""
    connection = _connection(db, user)
    if connection is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Garmin Connect isn't linked")
    if item not in (connection.left_out or ()):
        raise HTTPException(
            status.HTTP_409_CONFLICT, detail="Leave it out first, or the next sync brings it back"
        )
    forget(db, connection, item)
    db.commit()
    return _status(request, db, user)


@router.delete("", status_code=status.HTTP_204_NO_CONTENT, dependencies=[BrowserOnly])
def unlink_garmin(
    request: Request, user: CurrentUser, db: DbSession, settings: AppSettings
) -> None:
    """Forget the sign-in and stop syncing. What was already fetched stays."""
    request.app.state.garmin_logins.cancel(user.id)
    forget_tokens(token_dir(settings.secrets_dir, user.id))
    connection = _connection(db, user)
    if connection is not None:
        db.delete(connection)
        db.commit()
