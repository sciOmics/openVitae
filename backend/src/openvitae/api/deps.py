"""Shared FastAPI dependencies: database session, settings and the signed-in user."""

from collections.abc import Iterator
from datetime import timedelta
from typing import Annotated

from fastapi import Depends, HTTPException, Request, status
from sqlalchemy import select
from sqlalchemy.orm import Session
from starlette.concurrency import run_in_threadpool

from openvitae.catalog import bind_user_catalog
from openvitae.config import Settings
from openvitae.models import AccessToken, AuthSession, User
from openvitae.models.base import utcnow
from openvitae.security import DEVICE_COOKIE, hash_token, known_device, verify_password
from openvitae.services.accounts import verify_second_factor
from openvitae.services.catalog import load_user_catalog

SESSION_COOKIE = "openvitae_session"
# Refresh a session's last-seen time at most this often, to avoid a write on every request.
LAST_SEEN_RESOLUTION = timedelta(minutes=5)


def get_db(request: Request) -> Iterator[Session]:
    with request.app.state.session_factory() as db:
        yield db


def get_settings(request: Request) -> Settings:
    return request.app.state.settings


DbSession = Annotated[Session, Depends(get_db)]
AppSettings = Annotated[Settings, Depends(get_settings)]


def get_auth_session(request: Request, db: DbSession, settings: AppSettings) -> AuthSession | None:
    """The session for this request's cookie, or None if missing, unknown or expired."""
    token = request.cookies.get(SESSION_COOKIE)
    if not token:
        return None
    auth = db.scalar(select(AuthSession).where(AuthSession.token_hash == hash_token(token)))
    if auth is None:
        return None
    if auth.user.disabled_at is not None:  # turned off by the owner
        return None
    now = utcnow()
    idle_limit = auth.last_seen_at + timedelta(days=settings.session_idle_days)
    if auth.expires_at <= now or idle_limit <= now:
        db.delete(auth)
        db.commit()
        return None
    if now - auth.last_seen_at > LAST_SEEN_RESOLUTION:
        auth.last_seen_at = now
        db.commit()
    return auth


OptionalAuthSession = Annotated[AuthSession | None, Depends(get_auth_session)]


def get_current_session(auth: OptionalAuthSession) -> AuthSession:
    if auth is None:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, detail="Not signed in")
    return auth


CurrentSession = Annotated[AuthSession, Depends(get_current_session)]


# Methods a read-only access token may use.
READ_METHODS = frozenset({"GET", "HEAD", "OPTIONS"})
TOKEN_PREFIX = "ovt_"


def bearer_token(request: Request) -> str | None:
    """The token in an ``Authorization: Bearer …`` header, if there is one."""
    scheme, _, token = request.headers.get("authorization", "").partition(" ")
    return token.strip() or None if scheme.lower() == "bearer" else None


def _token_user(request: Request, db: Session, token: str) -> User:
    """The user a personal access token belongs to, if it's valid for this request."""
    found = db.scalar(select(AccessToken).where(AccessToken.token_hash == hash_token(token)))
    now = utcnow()
    if (
        found is None
        or (found.expires_at is not None and found.expires_at <= now)
        or found.user.disabled_at is not None
    ):
        raise HTTPException(
            status.HTTP_401_UNAUTHORIZED,
            detail="Unknown or expired access token",
            headers={"WWW-Authenticate": "Bearer"},
        )
    if found.scope == "assistant":
        raise HTTPException(
            status.HTTP_403_FORBIDDEN, detail="This is an assistant token: it only works at /mcp"
        )
    if found.scope == "read" and request.method not in READ_METHODS:
        raise HTTPException(status.HTTP_403_FORBIDDEN, detail="This token can only read")
    if found.last_used_at is None or now - found.last_used_at > LAST_SEEN_RESOLUTION:
        found.last_used_at = now
        db.commit()
    return found.user


def get_current_user(request: Request, db: DbSession, auth: OptionalAuthSession) -> User:
    """The signed-in user: from a personal access token when the request carries one (a
    script or phone shortcut), else from the browser's session cookie."""
    token = bearer_token(request)
    if token is not None:
        return _token_user(request, db, token)
    if auth is None:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, detail="Not signed in")
    return auth.user


CurrentUser = Annotated[User, Depends(get_current_user)]


def refuse_access_tokens(request: Request) -> None:
    """Sign-in, two-factor and token settings are for people in a browser, never scripts."""
    if bearer_token(request) is not None:
        raise HTTPException(
            status.HTTP_403_FORBIDDEN, detail="Access tokens can't be used for this"
        )


BrowserOnly = Depends(refuse_access_tokens)


async def use_user_catalog(user: CurrentUser, db: DbSession) -> None:
    """Make the user's own activity types and metrics valid for this request.

    Async on purpose: it runs in the request's own task before the body is validated, so the
    catalog it binds is seen by validation and by the endpoint (which gets a copy of the
    request's context in its worker thread).
    """
    types, metrics = await run_in_threadpool(load_user_catalog, db, user.id)
    bind_user_catalog(types, metrics)


# For routers whose requests name activity types or metrics.
UserCatalog = Depends(use_user_catalog)


def too_many_attempts(retry_after: int) -> HTTPException:
    return HTTPException(
        status.HTTP_429_TOO_MANY_REQUESTS,
        detail="Too many failed attempts. Try again later.",
        headers={"Retry-After": str(retry_after)},
    )


def failure_key(request: Request, key: str, username: str) -> str:
    """Whose failed attempts count together, from ``key`` (a username or an address). A
    device that signed in as ``username`` before counts on its own, so someone else's
    guesses can't lock it out; any other device counts with the rest."""
    secrets_dir = request.app.state.settings.secrets_dir
    device = known_device(secrets_dir, username, request.cookies.get(DEVICE_COOKIE))
    return f"{key} {device}" if device else key


def require_password(request: Request, user: User, password: str) -> None:
    """Re-check the password before a sensitive change. Failures count toward throttling."""
    throttle = request.app.state.login_throttle_by_user
    key = failure_key(request, user.username, user.username)
    if wait := throttle.retry_after(key):
        raise too_many_attempts(wait)
    if not verify_password(user.password_hash, password):
        throttle.record_failure(key)
        raise HTTPException(status.HTTP_403_FORBIDDEN, detail="Incorrect password")


def require_second_factor(
    request: Request, db: Session, user: User, code: str, settings: Settings
) -> None:
    """Re-check an authenticator or recovery code before a sensitive change."""
    throttle = request.app.state.two_factor_throttle
    key = failure_key(request, user.username, user.username)
    if wait := throttle.retry_after(key):
        raise too_many_attempts(wait)
    if not verify_second_factor(db, user, code, settings):
        throttle.record_failure(key)
        raise HTTPException(status.HTTP_403_FORBIDDEN, detail="Incorrect code")
