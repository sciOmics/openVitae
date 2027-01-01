"""First-run setup, sign-in (with an optional second factor), sign-out and password changes."""

import ipaddress
import uuid
from typing import Annotated, Literal

from fastapi import APIRouter, HTTPException, Query, Request, Response, status
from fastapi.responses import HTMLResponse, RedirectResponse
from pydantic import AfterValidator, BaseModel, ConfigDict, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from openvitae.api.common import TimeZoneName
from openvitae.api.deps import (
    SESSION_COOKIE,
    AppSettings,
    BrowserOnly,
    CurrentSession,
    CurrentUser,
    DbSession,
    OptionalAuthSession,
    failure_key,
    require_password,
    too_many_attempts,
)
from openvitae.config import Settings
from openvitae.models import User
from openvitae.security import (
    DEVICE_COOKIE,
    burn_password_check,
    hash_password,
    known_device,
    new_device_token,
    password_needs_rehash,
    same_code,
    trust_link_valid,
    verify_password,
)
from openvitae.services.accounts import (
    INVITE,
    RESET,
    clear_two_factor,
    create_session,
    new_account,
    open_link,
    revoke_access_tokens,
    revoke_other_sessions,
    set_password,
    use_link,
    verify_second_factor,
)
from openvitae.services.import_folder import RESERVED_NAMES

router = APIRouter(prefix="/auth", tags=["auth"], dependencies=[BrowserOnly])

# Holds a pending two-factor sign-in between the password step and the code step.
TWO_FACTOR_COOKIE = "openvitae_2fa"
TWO_FACTOR_COOKIE_PATH = "/api/v1/auth"
# How long a browser is remembered as one that signed in (the most browsers keep a cookie).
DEVICE_COOKIE_DAYS = 400


def _not_reserved(name: str) -> str:
    if name.lower() in RESERVED_NAMES:
        raise ValueError("That name is kept for the import folder: choose another")
    return name


Username = Annotated[
    str,
    Field(min_length=3, max_length=64, pattern=r"^[A-Za-z0-9_.-]+$"),
    AfterValidator(_not_reserved),
]
NewPassword = Annotated[str, Field(min_length=12, max_length=1024)]
# Re-entering an existing password: no length rule beyond a sanity cap.
CurrentPassword = Annotated[str, Field(max_length=1024)]
SecondFactorCode = Annotated[str, Field(min_length=6, max_length=32)]


class UserOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    username: str
    display_name: str
    is_owner: bool
    two_factor_enabled: bool
    # May set addresses on the server's own network (the coach's model, notifications).
    local_network: bool = Field(validation_alias="reaches_local_network")
    # Has agreed to the current disclaimer and terms of use; the app asks first if not.
    terms_accepted: bool


class AuthStatus(BaseModel):
    setup_required: bool
    user: UserOut | None


class SetupIn(BaseModel):
    # From the server's log (see openvitae.main), so only whoever runs the server can set it up.
    setup_code: Annotated[str, Field(max_length=64)]
    username: Username
    display_name: Annotated[str, Field(min_length=1, max_length=128)]
    password: NewPassword
    # The browser's time zone, a better default than the server's (often UTC in a container).
    timezone: TimeZoneName | None = None
    # Agreed to the disclaimer and terms of use. Without it the app asks at the first visit.
    accept_terms: bool = False


class LoginIn(BaseModel):
    username: Annotated[str, Field(max_length=64)]
    password: CurrentPassword


class LoginResult(BaseModel):
    """Either the signed-in user, or a request for the second-factor code."""

    model_config = ConfigDict(json_schema_serialization_defaults_required=True)

    user: UserOut | None = None
    two_factor_required: bool = False


class SecondFactorIn(BaseModel):
    code: SecondFactorCode


class PasswordChangeIn(BaseModel):
    current_password: CurrentPassword
    new_password: NewPassword
    revoke_tokens: bool = Field(
        default=True,
        description="Revoke every access token too: whoever had the password could have made one",
    )


def _has_users(db: Session) -> bool:
    return db.scalar(select(User.id).limit(1)) is not None


def _client_ip(request: Request) -> str:
    """The address attempts count against. An IPv6 network hands each home a /64 to pick
    addresses from, so its attempts count together."""
    host = request.client.host if request.client else "unknown"
    try:
        address = ipaddress.ip_address(host)
    except ValueError:
        return host
    if address.version == 6 and address.ipv4_mapped is None:
        return str(ipaddress.ip_network(f"{address}/64", strict=False))
    return host


def _sign_in(
    db: Session, user: User, request: Request, response: Response, settings: Settings
) -> LoginResult:
    token = create_session(db, user, request.headers.get("user-agent"), settings)
    response.set_cookie(
        SESSION_COOKIE,
        token,
        max_age=settings.session_max_days * 86400,
        httponly=True,
        secure=settings.cookie_secure,
        samesite="lax",
    )
    # This browser signed in as this user: from now on its failed attempts count on their own
    # (see failure_key).
    if not known_device(settings.secrets_dir, user.username, request.cookies.get(DEVICE_COOKIE)):
        _remember_device(response, settings, user.username)
    return LoginResult(user=UserOut.model_validate(user))


def _remember_device(response: Response, settings: Settings, username: str) -> None:
    response.set_cookie(
        DEVICE_COOKIE,
        new_device_token(settings.secrets_dir, username),
        max_age=DEVICE_COOKIE_DAYS * 86400,
        path="/api",
        httponly=True,
        secure=settings.cookie_secure,
        samesite="strict",
    )


@router.get("/trust-device", include_in_schema=False)
def trust_device(
    settings: AppSettings,
    user: Annotated[str, Query(max_length=64)] = "",
    token: Annotated[str, Query(max_length=200)] = "",
) -> Response:
    """Opened from a link `openvitae trust-device` printed: this browser becomes a known
    device for the user, so someone else's guesses no longer hold up its sign-in. Signing in
    still takes the password, and the code."""
    username = user.lower()
    if not trust_link_valid(settings.secrets_dir, username, token):
        return HTMLResponse(
            "<!doctype html><title>openVitae</title><p>This link has expired or isn't complete."
            " Run <code>openvitae trust-device</code> again for a new one.</p>",
            status_code=status.HTTP_400_BAD_REQUEST,
        )
    response = RedirectResponse("/", status_code=status.HTTP_303_SEE_OTHER)
    _remember_device(response, settings, username)
    return response


@router.get("/status")
def auth_status(db: DbSession, auth: OptionalAuthSession) -> AuthStatus:
    return AuthStatus(
        setup_required=not _has_users(db),
        user=UserOut.model_validate(auth.user) if auth else None,
    )


@router.post("/setup", status_code=status.HTTP_201_CREATED)
def setup(
    body: SetupIn, request: Request, response: Response, db: DbSession, settings: AppSettings
) -> UserOut:
    """Create the owner account. Only allowed while no account exists, with the setup code."""
    if _has_users(db):
        raise HTTPException(status.HTTP_409_CONFLICT, detail="Setup has already been completed")
    by_ip = request.app.state.login_throttle_by_ip
    ip = _client_ip(request)
    if wait := by_ip.retry_after(ip):
        raise too_many_attempts(wait)
    if not same_code(body.setup_code, request.app.state.setup_code):
        by_ip.record_failure(ip)
        raise HTTPException(
            status.HTTP_403_FORBIDDEN,
            detail="Wrong setup code. It's in the server's log, written when it starts.",
        )
    user = new_account(
        db,
        username=body.username,
        display_name=body.display_name,
        password=body.password,
        timezone=body.timezone,
        is_owner=True,
    )
    if body.accept_terms:
        user.accept_terms()
    return _sign_in(db, user, request, response, settings).user


@router.post("/login")
def login(
    body: LoginIn, request: Request, response: Response, db: DbSession, settings: AppSettings
) -> LoginResult:
    username = body.username.strip().lower()
    by_ip = request.app.state.login_throttle_by_ip
    by_user = request.app.state.login_throttle_by_user
    ip = failure_key(request, _client_ip(request), username)
    user_key = failure_key(request, username, username)
    # Each attempt counts before the password is checked, so a burst of them at once can't all
    # slip past the limit; a right password takes its count back.
    if wait := by_ip.begin(ip):
        raise too_many_attempts(wait)
    if wait := by_user.begin(user_key):
        by_ip.forgive(ip)
        raise too_many_attempts(wait)

    user = db.scalar(select(User).where(User.username == username))
    if user is None:
        burn_password_check(body.password)
    if user is None or not verify_password(user.password_hash, body.password):
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, detail="Incorrect username or password")
    by_ip.forgive(ip)
    by_user.forgive(user_key)
    if user.disabled_at is not None:
        raise HTTPException(
            status.HTTP_403_FORBIDDEN,
            detail="This account is turned off. Ask whoever runs this server to turn it back on.",
        )

    if password_needs_rehash(user.password_hash):
        user.password_hash = hash_password(body.password)
        db.commit()

    if user.two_factor_enabled:
        # Throttles are only reset once the code is also right, so a stolen password
        # doesn't buy unlimited code guesses.
        token = request.app.state.two_factor_challenges.create(user.id, username)
        response.set_cookie(
            TWO_FACTOR_COOKIE,
            token,
            max_age=int(request.app.state.two_factor_challenges.ttl_seconds),
            path=TWO_FACTOR_COOKIE_PATH,
            httponly=True,
            secure=settings.cookie_secure,
            samesite="strict",
        )
        return LoginResult(two_factor_required=True)

    by_ip.reset(ip)
    by_user.reset(user_key)
    return _sign_in(db, user, request, response, settings)


@router.post("/login/2fa")
def login_second_factor(
    body: SecondFactorIn,
    request: Request,
    response: Response,
    db: DbSession,
    settings: AppSettings,
) -> LoginResult:
    """Finish a sign-in with an authenticator code or a recovery code."""
    challenges = request.app.state.two_factor_challenges
    token = request.cookies.get(TWO_FACTOR_COOKIE)
    pending = challenges.get(token) if token else None
    if pending is None:
        raise HTTPException(
            status.HTTP_401_UNAUTHORIZED, detail="Sign-in timed out. Enter your password again."
        )
    throttle = request.app.state.two_factor_throttle
    user_key = failure_key(request, pending.username, pending.username)
    if wait := throttle.begin(user_key):
        raise too_many_attempts(wait)

    user = db.get(User, pending.user_id)
    if user is None or not verify_second_factor(db, user, body.code, settings):
        challenges.record_failure(token)
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, detail="Incorrect code")

    challenges.discard(token)
    throttle.reset(user_key)
    ip = failure_key(request, _client_ip(request), pending.username)
    request.app.state.login_throttle_by_ip.reset(ip)
    request.app.state.login_throttle_by_user.reset(user_key)
    response.delete_cookie(
        TWO_FACTOR_COOKIE,
        path=TWO_FACTOR_COOKIE_PATH,
        httponly=True,
        secure=settings.cookie_secure,
        samesite="strict",
    )
    return _sign_in(db, user, request, response, settings)


@router.post("/logout", status_code=status.HTTP_204_NO_CONTENT)
def logout(
    response: Response, db: DbSession, auth: OptionalAuthSession, settings: AppSettings
) -> None:
    if auth is not None:
        db.delete(auth)
        db.commit()
    response.delete_cookie(
        SESSION_COOKIE, httponly=True, secure=settings.cookie_secure, samesite="lax"
    )


@router.get("/me")
def me(user: CurrentUser) -> UserOut:
    return UserOut.model_validate(user)


@router.post("/terms")
def accept_terms(user: CurrentUser, db: DbSession) -> UserOut:
    """Agree to the current disclaimer and terms of use."""
    user.accept_terms()
    db.commit()
    return UserOut.model_validate(user)


@router.post("/password", status_code=status.HTTP_204_NO_CONTENT)
def change_password(
    body: PasswordChangeIn, request: Request, db: DbSession, auth: CurrentSession
) -> None:
    """Change the password and sign out every other browser; and, unless asked not to, revoke
    the access tokens."""
    user = auth.user
    require_password(request, user, body.current_password)
    user.password_hash = hash_password(body.new_password)
    revoke_other_sessions(db, user, keep=auth)
    if body.revoke_tokens:
        revoke_access_tokens(db, user)
    db.commit()


# --- Links from the owner: joining, and setting a new password ----------------------------


class LinkIn(BaseModel):
    token: Annotated[str, Field(max_length=100)]


class LinkCheckOut(BaseModel):
    kind: Literal["invite", "reset"]
    # A reset: the account it's for.
    username: str | None
    # Who sent it.
    from_name: str


class JoinIn(LinkIn):
    username: Username
    display_name: Annotated[str, Field(min_length=1, max_length=128)]
    password: NewPassword
    timezone: TimeZoneName | None = None
    accept_terms: bool = False


class PasswordResetIn(LinkIn):
    password: NewPassword


def _link(db: Session, request: Request, token: str, kind: str | None = None):
    """The link for ``token``, or 404. Wrong tokens count against the address, like failed
    sign-ins, though a token is far too long to guess."""
    by_ip = request.app.state.login_throttle_by_ip
    ip = _client_ip(request)
    if wait := by_ip.retry_after(ip):
        raise too_many_attempts(wait)
    link = open_link(db, token, kind)
    if link is None:
        by_ip.record_failure(ip)
        raise HTTPException(
            status.HTTP_404_NOT_FOUND,
            detail="This link has expired or has been used. Ask for a new one.",
        )
    return link


# POST, so the token stays out of the server's access log.
@router.post("/links/check")
def check_link(body: LinkIn, request: Request, db: DbSession) -> LinkCheckOut:
    """What a link from the owner is for, before it's used."""
    link = _link(db, request, body.token)
    owner = db.get(User, link.created_by)
    target = db.get(User, link.user_id) if link.user_id else None
    return LinkCheckOut(
        kind=link.kind,
        username=target.username if target else None,
        from_name=owner.display_name if owner else "",
    )


@router.post("/join", status_code=status.HTTP_201_CREATED)
def join(
    body: JoinIn, request: Request, response: Response, db: DbSession, settings: AppSettings
) -> UserOut:
    """Make an account with an invite from the owner, and sign in."""
    link = _link(db, request, body.token, INVITE)
    username = body.username.lower()
    if db.scalar(select(User.id).where(User.username == username)) is not None:
        raise HTTPException(status.HTTP_409_CONFLICT, detail="That username is taken")
    if not use_link(db, link):
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="This link has just been used")
    user = new_account(
        db,
        username=username,
        display_name=body.display_name,
        password=body.password,
        timezone=body.timezone,
    )
    if body.accept_terms:
        user.accept_terms()
    return _sign_in(db, user, request, response, settings).user


@router.post("/reset", status_code=status.HTTP_204_NO_CONTENT)
def reset_password(body: PasswordResetIn, request: Request, db: DbSession) -> None:
    """Set a new password with a link from the owner. Signs out everywhere and revokes the
    access tokens; the person then signs in as usual."""
    link = _link(db, request, body.token, RESET)
    user = db.get(User, link.user_id)
    if user is None or not use_link(db, link):
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="This link has just been used")
    set_password(db, user, body.password)
    if link.clear_two_factor:
        clear_two_factor(db, user)
    db.commit()
