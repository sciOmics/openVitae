"""Account operations shared by the sign-in endpoints, the settings endpoints and the CLI."""

import shutil
from datetime import timedelta
from pathlib import Path

from sqlalchemy import delete, func, or_, select, update
from sqlalchemy.orm import Session

from openvitae.config import Settings
from openvitae.crypto import decrypt, sign
from openvitae.models import (
    AccessToken,
    AccountLink,
    AuthSession,
    PushDevice,
    RecoveryCode,
    User,
)
from openvitae.models.base import utcnow
from openvitae.security import hash_password, hash_token, new_session_token
from openvitae.totp import match_totp, new_recovery_codes, recovery_code_digest

# What a recovery code's hash is signed for (crypto.sign); the migration that signed the old
# hashes uses the same.
RECOVERY_CODE_PURPOSE = "recovery-code"


def hash_recovery_code(settings: Settings, code: str) -> str:
    """A recovery code as it's stored: signed with the server key, so the database alone (a
    leaked backup, say) is no help in guessing the codes, which are short enough to try."""
    return sign(settings.secrets_dir, RECOVERY_CODE_PURPOSE, recovery_code_digest(code))


def create_session(db: Session, user: User, user_agent: str | None, settings: Settings) -> str:
    """Record a new signed-in session and return its token (for the cookie)."""
    token = new_session_token()
    now = utcnow()
    db.add(
        AuthSession(
            user=user,
            token_hash=hash_token(token),
            created_at=now,
            last_seen_at=now,
            expires_at=now + timedelta(days=settings.session_max_days),
            user_agent=(user_agent or "")[:256] or None,
        )
    )
    db.commit()
    return token


def revoke_other_sessions(db: Session, user: User, keep: AuthSession | None = None) -> None:
    """Sign the user out everywhere except ``keep`` (typically the current browser)."""
    query = delete(AuthSession).where(AuthSession.user_id == user.id)
    if keep is not None:
        query = query.where(AuthSession.id != keep.id)
    db.execute(query)


def revoke_access_tokens(db: Session, user: User) -> int:
    """Revoke every access token the user has made. Returns how many there were."""
    return db.execute(delete(AccessToken).where(AccessToken.user_id == user.id)).rowcount


def verify_second_factor(db: Session, user: User, code: str, settings: Settings) -> bool:
    """Check an authenticator code or an unused recovery code, consuming it if valid."""
    if not user.two_factor_enabled or user.totp_secret is None:
        return False
    compact = "".join(code.split())
    if compact.isdigit():
        secret = decrypt(settings.secrets_dir, user.totp_secret)
        counter = match_totp(secret, compact, user.totp_last_counter)
        if counter is None:
            return False
        # Consumed in one step, so two requests with the same code can't both get in: only the
        # one that moves the counter on succeeds.
        last = User.totp_last_counter
        moved = db.execute(
            update(User)
            .where(User.id == user.id, or_(last.is_(None), last < counter))
            .values(totp_last_counter=counter)
            .execution_options(synchronize_session=False)
        )
        db.commit()
        db.refresh(user)
        return moved.rowcount == 1

    used = db.execute(
        update(RecoveryCode)
        .where(
            RecoveryCode.user_id == user.id,
            RecoveryCode.code_hash == hash_recovery_code(settings, code),
            RecoveryCode.used_at.is_(None),
        )
        .values(used_at=utcnow())
        .execution_options(synchronize_session=False)
    )
    db.commit()
    return used.rowcount == 1


def replace_recovery_codes(db: Session, user: User, settings: Settings) -> list[str]:
    """Issue a fresh set of recovery codes, invalidating the old ones. Returns the plain codes."""
    db.execute(delete(RecoveryCode).where(RecoveryCode.user_id == user.id))
    codes = new_recovery_codes()
    db.add_all(
        RecoveryCode(user_id=user.id, code_hash=hash_recovery_code(settings, c)) for c in codes
    )
    return codes


def unused_recovery_codes(db: Session, user: User) -> int:
    return db.scalar(
        select(func.count())
        .select_from(RecoveryCode)
        .where(RecoveryCode.user_id == user.id, RecoveryCode.used_at.is_(None))
    )


def clear_two_factor(db: Session, user: User) -> None:
    user.totp_secret = None
    user.totp_pending_secret = None
    user.totp_enabled_at = None
    user.totp_last_counter = None
    db.execute(delete(RecoveryCode).where(RecoveryCode.user_id == user.id))


# --- People: accounts the owner adds, links it hands out, and accounts it removes -----------

INVITE = "invite"
RESET = "reset"


def new_account(
    db: Session,
    *,
    username: str,
    display_name: str,
    password: str,
    timezone: str | None,
    is_owner: bool = False,
) -> User:
    """A new account with its profile and the starter exercises."""
    # Imported here: the profile and exercise modules import from the API layer.
    from openvitae.api.profile import new_profile
    from openvitae.services.exercises import add_starter_exercises

    user = User(
        username=username.lower(),
        display_name=display_name.strip(),
        password_hash=hash_password(password),
        is_owner=is_owner,
    )
    db.add(user)
    db.flush()
    db.add(new_profile(user, timezone, starter=True))
    add_starter_exercises(db, user)
    return user


def new_link(
    db: Session,
    owner: User,
    kind: str,
    days: int,
    *,
    user: User | None = None,
    name: str | None = None,
    clear_two_factor: bool = False,
) -> tuple[AccountLink, str]:
    """A link for ``kind`` (an invite, or a reset for ``user``) and its token, which is only
    ever shown this once. A new reset for someone replaces any earlier one."""
    if kind == RESET and user is not None:
        db.execute(
            delete(AccountLink).where(
                AccountLink.kind == RESET,
                AccountLink.user_id == user.id,
                AccountLink.used_at.is_(None),
            )
        )
    token = new_session_token()
    link = AccountLink(
        kind=kind,
        token_hash=hash_token(token),
        created_by=owner.id,
        user_id=user.id if user else None,
        name=name,
        clear_two_factor=clear_two_factor,
        expires_at=utcnow() + timedelta(days=days),
    )
    db.add(link)
    db.commit()
    return link, token


def open_link(db: Session, token: str, kind: str | None = None) -> AccountLink | None:
    """The unused, unexpired link with this token (of ``kind``, if given)."""
    link = db.scalar(select(AccountLink).where(AccountLink.token_hash == hash_token(token)))
    if link is None or link.used_at is not None or link.expires_at <= utcnow():
        return None
    if kind is not None and link.kind != kind:
        return None
    return link


def use_link(db: Session, link: AccountLink) -> bool:
    """Mark the link used. False if another request used it first."""
    used = db.execute(
        update(AccountLink)
        .where(AccountLink.id == link.id, AccountLink.used_at.is_(None))
        .values(used_at=utcnow())
        .execution_options(synchronize_session=False)
    )
    return used.rowcount == 1


def set_password(db: Session, user: User, password: str) -> None:
    """A new password: signed out everywhere, and every access token revoked."""
    user.password_hash = hash_password(password)
    revoke_other_sessions(db, user)
    revoke_access_tokens(db, user)


def turn_off(db: Session, user: User) -> None:
    """Turn the account off: signed out everywhere, its tokens stop working while it's off,
    and its notifications stop coming to the browsers it used, which someone else may use."""
    user.disabled_at = utcnow()
    revoke_other_sessions(db, user)
    db.execute(delete(PushDevice).where(PushDevice.user_id == user.id))


def account_folders(user: User, settings: Settings) -> list[Path]:
    """Where an account keeps files besides the database: recordings, meal photos, the Garmin
    sign-in, and its import folder (so files left there don't go to a later account with the
    same name)."""
    folders = [
        settings.files_dir / str(user.id),
        settings.files_dir / "photos" / str(user.id),
        settings.secrets_dir / "garmin" / str(user.id),
    ]
    if not user.is_owner:  # the owner's is the import folder itself
        folders.append(settings.import_dir / user.username)
    return folders


def delete_account(db: Session, user: User, settings: Settings) -> None:
    """Delete the account, everything in it and its files. Backups made before keep a copy
    until they're rotated out."""
    folders = account_folders(user, settings)
    db.delete(user)  # the rest goes with it (ON DELETE CASCADE)
    db.commit()
    for folder in folders:
        shutil.rmtree(folder, ignore_errors=True)
