"""Where to send notifications (an ntfy topic), and what has been sent."""

import uuid
from datetime import date
from typing import Any

from sqlalchemy import JSON, ForeignKey, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from openvitae.models.base import Base, Timestamps


class NotificationSettings(Timestamps, Base):
    __tablename__ = "notification_settings"

    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    # An ntfy topic URL, e.g. https://ntfy.example.com/my-training (a server you run, or a
    # hard-to-guess topic on a public one).
    url: Mapped[str] = mapped_column(String(500))
    # For a protected topic; encrypted with the server key (see openvitae.crypto).
    token_encrypted: Mapped[str | None] = mapped_column(Text)
    weekly_summary: Mapped[bool] = mapped_column(default=True)
    gear_alerts: Mapped[bool] = mapped_column(default=True)
    # The week (its first day) last summarised, and the gear already reported worn out.
    last_summary_week: Mapped[date | None]
    gear_alerted: Mapped[list[Any]] = mapped_column(JSON, default=list)
