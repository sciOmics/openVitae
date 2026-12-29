"""Account operations shared by the sign-in endpoints, the settings endpoints and the CLI."""

from datetime import timedelta

from sqlalchemy import delete, func, or_, select, update
from sqlalchemy.orm import Session

from openvitae.config import Settings
from openvitae.crypto import decrypt, sign
from openvitae.models import AccessToken, AuthSession, RecoveryCode, User
from openvitae.models.base import utcnow
from openvitae.security import hash_token, new_session_token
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
