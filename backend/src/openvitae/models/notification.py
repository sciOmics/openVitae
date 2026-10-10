"""Where to send notifications (an ntfy topic, or a service through Apprise), which ones, and
what has been sent."""

import uuid
from datetime import date
from typing import Any

from sqlalchemy import JSON, ForeignKey, String, Text, false
from sqlalchemy.orm import Mapped, mapped_column

from openvitae.models.base import Base, Timestamps


class NotificationSettings(Timestamps, Base):
    __tablename__ = "notification_settings"

    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    # ntfy or apprise.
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
