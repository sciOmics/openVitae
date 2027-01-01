import uuid
from datetime import datetime

from sqlalchemy import JSON, ForeignKey, String, Text, false
from sqlalchemy.orm import Mapped, mapped_column, relationship

from openvitae.models.base import Base, Timestamps, UUIDPrimaryKey, utcnow


class User(UUIDPrimaryKey, Timestamps, Base):
    __tablename__ = "users"

    # Stored lowercase; sign-in is case-insensitive.
    username: Mapped[str] = mapped_column(String(64), unique=True)
    display_name: Mapped[str] = mapped_column(String(128))
    password_hash: Mapped[str] = mapped_column(String(255))
    is_owner: Mapped[bool] = mapped_column(default=False)
    # Set by the owner to turn an account off: it can't sign in, and its tokens stop working.
    disabled_at: Mapped[datetime | None]
    # Whether addresses this person sets (the coach's model server, notification servers) may
    # be on the server's own network. Always so for the owner; for others, the owner decides
    # (see openvitae.outgoing).
    local_network: Mapped[bool] = mapped_column(default=False, server_default=false())
    # The disclaimer and terms of use (openvitae.terms): which version was agreed to, and when.
    # An account made before there were terms, or by the command line, agrees at its next visit.
    terms_version: Mapped[int | None]
    terms_accepted_at: Mapped[datetime | None]

    # Two-factor sign-in. Secrets are encrypted with the server key (see openvitae.crypto).
    totp_secret: Mapped[str | None] = mapped_column(Text)
    # Set while the user is scanning the QR code; becomes totp_secret once a code is confirmed.
    totp_pending_secret: Mapped[str | None] = mapped_column(Text)
    totp_enabled_at: Mapped[datetime | None]
    # Time step of the last accepted code, so a code can't be replayed.
    totp_last_counter: Mapped[int | None]

    @property
    def two_factor_enabled(self) -> bool:
        return self.totp_enabled_at is not None

    @property
    def terms_accepted(self) -> bool:
        from openvitae.terms import TERMS_VERSION

        return self.terms_version == TERMS_VERSION

    def accept_terms(self) -> None:
        from openvitae.terms import TERMS_VERSION

        self.terms_version = TERMS_VERSION
        self.terms_accepted_at = utcnow()

    @property
    def reaches_local_network(self) -> bool:
        return self.is_owner or self.local_network


class AuthSession(UUIDPrimaryKey, Base):
    """A signed-in browser. The cookie holds a random token; only its SHA-256 is stored."""

    __tablename__ = "auth_sessions"

    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True
    )
    token_hash: Mapped[str] = mapped_column(String(64), unique=True)
    created_at: Mapped[datetime]
    last_seen_at: Mapped[datetime]
    expires_at: Mapped[datetime]
    user_agent: Mapped[str | None] = mapped_column(String(256))

    user: Mapped[User] = relationship()


class RecoveryCode(UUIDPrimaryKey, Base):
    """A single-use code for signing in without the authenticator app. Only the hash is stored."""

    __tablename__ = "recovery_codes"

    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True
    )
    code_hash: Mapped[str] = mapped_column(String(64))
    created_at: Mapped[datetime] = mapped_column(default=utcnow)
    used_at: Mapped[datetime | None]


class AccessToken(UUIDPrimaryKey, Base):
    """A personal access token for scripts and phone shortcuts, sent as a Bearer header.

    Only its SHA-256 is stored; the token itself is shown once, when it's made. Read-only tokens
    can only fetch; assistant tokens only reach the MCP tools, for the kinds of data chosen. No
    token reaches sign-in, two-factor or token settings.
    """

    __tablename__ = "access_tokens"

    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True
    )
    name: Mapped[str] = mapped_column(String(100))
    token_hash: Mapped[str] = mapped_column(String(64), unique=True)
    # The start of the token, to recognise it by.
    prefix: Mapped[str] = mapped_column(String(16))
    scope: Mapped[str] = mapped_column(String(10))  # read | write | assistant
    # An assistant token (MCP only): the kinds of data it may see (see openvitae.assistant).
    shared: Mapped[list[str] | None] = mapped_column(JSON)
    created_at: Mapped[datetime]
    expires_at: Mapped[datetime | None]
    last_used_at: Mapped[datetime | None]

    user: Mapped[User] = relationship()


class AccountLink(UUIDPrimaryKey, Base):
    """A link the owner hands someone: an invite to make an account, or a way back in for a
    person who forgot their password. Used once, and good for a few days. The link holds a
    random token; only its SHA-256 is stored."""

    __tablename__ = "account_links"

    kind: Mapped[str] = mapped_column(String(10))  # invite | reset
    token_hash: Mapped[str] = mapped_column(String(64), unique=True)
    created_by: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    # A reset: whose password it sets.
    user_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True
    )
    # An invite: who it's for, as a reminder to the owner.
    name: Mapped[str | None] = mapped_column(String(100))
    # A reset: turn two-factor sign-in off too, for someone who lost their authenticator.
    clear_two_factor: Mapped[bool] = mapped_column(default=False)
    created_at: Mapped[datetime] = mapped_column(default=utcnow)
    expires_at: Mapped[datetime]
    used_at: Mapped[datetime | None]
