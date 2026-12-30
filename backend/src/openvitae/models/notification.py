"""Where to send notifications (an ntfy topic, a service through Apprise, or the app's own on
your devices), which ones, and what has been sent."""

import uuid
from datetime import date, datetime
from typing import TYPE_CHECKING, Any

from sqlalchemy import JSON, ForeignKey, String, Text, false
from sqlalchemy.orm import Mapped, mapped_column, relationship

from openvitae.models.base import Base, Timestamps, UUIDPrimaryKey, utcnow

if TYPE_CHECKING:
    from openvitae.models.user import User


class NotificationSettings(Timestamps, Base):
    __tablename__ = "notification_settings"

    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    # Loaded with it, so whether its addresses may be local is known where it's used.
    user: Mapped["User"] = relationship(lazy="joined")
    # ntfy, apprise, or app: none of those, only the devices with the app's own (PushDevice).
    channel: Mapped[str] = mapped_column(String(10), default="ntfy", server_default="ntfy")
    # An ntfy topic URL, e.g. https://ntfy.example.com/my-training (a server you run, or a
    # hard-to-guess topic on a public one); empty with Apprise.
    url: Mapped[str] = mapped_column(String(500))
    # For a protected topic; encrypted with the server key (see openvitae.crypto).
    token_encrypted: Mapped[str | None] = mapped_column(Text)
    # Apprise's address for the service (e.g. tgram://…), which carries its credentials, so
    # it's encrypted the same way.
    apprise_encrypted: Mapped[str | None] = mapped_column(Text)
    weekly_summary: Mapped[bool] = mapped_column(default=True)
    gear_alerts: Mapped[bool] = mapped_column(default=True)
    # A reminder after this many days without a weigh-in (none when empty).
    weigh_in_days: Mapped[int | None]
    # A word when the training load jumps: the 7-day load well above the 28-day one.
    load_alerts: Mapped[bool] = mapped_column(default=False, server_default=false())
    # The week (its first day) last summarised, and the gear already reported worn out.
    last_summary_week: Mapped[date | None]
    gear_alerted: Mapped[list[Any]] = mapped_column(JSON, default=list)
    # The day of the weigh-in already reminded about, and whether a load jump has been reported
    # (cleared once the ratio is back in the usual range).
    weigh_in_reminded_for: Mapped[date | None]
    load_alerted: Mapped[bool] = mapped_column(default=False, server_default=false())


class PushDevice(UUIDPrimaryKey, Base):
    """A phone or computer where notifications from the app itself are on: its browser's
    subscription at a push service (see services/push.py). It gets them while they're set to go
    through the app."""

    __tablename__ = "push_devices"

    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True
    )
    endpoint: Mapped[str] = mapped_column(Text, unique=True)
    p256dh: Mapped[str] = mapped_column(String(200))
    auth: Mapped[str] = mapped_column(String(100))
    # This app's address when it was turned on, which the messages give as their sender.
    origin: Mapped[str] = mapped_column(String(300))
    # Which browser, to tell devices apart in the list.
    user_agent: Mapped[str | None] = mapped_column(String(256))
    created_at: Mapped[datetime] = mapped_column(default=utcnow)
