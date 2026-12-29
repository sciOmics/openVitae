"""Two-factor sign-in settings: set up, turn on, turn off, and recovery codes."""

from datetime import datetime

from fastapi import APIRouter, HTTPException, Request, status
from pydantic import BaseModel

from openvitae.api.auth import CurrentPassword, SecondFactorCode
from openvitae.api.deps import (
    AppSettings,
    BrowserOnly,
    CurrentSession,
    CurrentUser,
    DbSession,
    require_password,
    require_second_factor,
)
from openvitae.crypto import decrypt, encrypt
from openvitae.models.base import utcnow
from openvitae.services.accounts import (
    clear_two_factor,
    replace_recovery_codes,
    revoke_other_sessions,
    unused_recovery_codes,
)
from openvitae.totp import match_totp, new_secret, provisioning_uri, qr_code_data_uri

router = APIRouter(prefix="/auth/2fa", tags=["two-factor"], dependencies=[BrowserOnly])


class TwoFactorStatus(BaseModel):
    enabled: bool
    enabled_at: datetime | None
    recovery_codes_remaining: int


class PasswordIn(BaseModel):
    password: CurrentPassword


class CodeIn(BaseModel):
    code: SecondFactorCode


class PasswordAndCodeIn(BaseModel):
    password: CurrentPassword
    code: SecondFactorCode


class TwoFactorSetup(BaseModel):
    secret: str
    otpauth_uri: str
    qr_code: str  # SVG data URI


class RecoveryCodes(BaseModel):
    recovery_codes: list[str]


def _conflict(detail: str) -> HTTPException:
    return HTTPException(status.HTTP_409_CONFLICT, detail=detail)


@router.get("")
def two_factor_status(user: CurrentUser, db: DbSession) -> TwoFactorStatus:
    return TwoFactorStatus(
        enabled=user.two_factor_enabled,
        enabled_at=user.totp_enabled_at,
        recovery_codes_remaining=unused_recovery_codes(db, user) if user.two_factor_enabled else 0,
    )


@router.post("/setup")
def begin_setup(
    body: PasswordIn, request: Request, user: CurrentUser, db: DbSession, settings: AppSettings
) -> TwoFactorSetup:
    """Start setup: returns a new secret to add to an authenticator app."""
    if user.two_factor_enabled:
        raise _conflict("Two-factor sign-in is already on")
    require_password(request, user, body.password)
    secret = new_secret()
    user.totp_pending_secret = encrypt(settings.secrets_dir, secret)
    db.commit()
    uri = provisioning_uri(secret, user.username)
    return TwoFactorSetup(secret=secret, otpauth_uri=uri, qr_code=qr_code_data_uri(uri))


@router.post("/enable")
def enable(
    body: CodeIn, auth: CurrentSession, db: DbSession, settings: AppSettings
) -> RecoveryCodes:
    """Finish setup with a code from the app. Returns recovery codes, shown only this once."""
    user = auth.user
    if user.two_factor_enabled:
        raise _conflict("Two-factor sign-in is already on")
    if user.totp_pending_secret is None:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="Start two-factor setup first")
    counter = match_totp(decrypt(settings.secrets_dir, user.totp_pending_secret), body.code, None)
    if counter is None:
        raise HTTPException(
            status.HTTP_400_BAD_REQUEST,
            detail="That code didn't match. Check that your phone's clock is right and try again.",
        )
    user.totp_secret = user.totp_pending_secret
    user.totp_pending_secret = None
    user.totp_enabled_at = utcnow()
    user.totp_last_counter = counter
    codes = replace_recovery_codes(db, user, settings)
    # Browsers signed in without the second factor are signed out.
    revoke_other_sessions(db, user, keep=auth)
    db.commit()
    return RecoveryCodes(recovery_codes=codes)


@router.post("/disable", status_code=status.HTTP_204_NO_CONTENT)
def disable(
    body: PasswordAndCodeIn,
    request: Request,
    user: CurrentUser,
    db: DbSession,
    settings: AppSettings,
) -> None:
    if not user.two_factor_enabled:
        raise _conflict("Two-factor sign-in is already off")
    require_password(request, user, body.password)
    require_second_factor(request, db, user, body.code, settings)
    clear_two_factor(db, user)
    db.commit()


@router.post("/recovery-codes")
def regenerate_recovery_codes(
    body: PasswordAndCodeIn,
    request: Request,
    user: CurrentUser,
    db: DbSession,
    settings: AppSettings,
) -> RecoveryCodes:
    """Replace all recovery codes. The old ones stop working."""
    if not user.two_factor_enabled:
        raise _conflict("Two-factor sign-in is off")
    require_password(request, user, body.password)
    require_second_factor(request, db, user, body.code, settings)
    codes = replace_recovery_codes(db, user, settings)
    db.commit()
    return RecoveryCodes(recovery_codes=codes)
