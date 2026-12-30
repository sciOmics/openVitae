"""Links to outside services (Garmin Connect) and what has been fetched from them."""

import uuid
from datetime import date, datetime

from sqlalchemy import JSON, ForeignKey, String, Text, UniqueConstraint, text
from sqlalchemy.orm import Mapped, mapped_column

from openvitae.models.base import Base, Timestamps, UUIDPrimaryKey, utcnow


class Connection(UUIDPrimaryKey, Timestamps, Base):
    """One user's link to a service. The sign-in tokens are files in the secrets folder, never
    in the database; the password is never kept anywhere."""

    __tablename__ = "connections"
    __table_args__ = (UniqueConstraint("user_id", "provider"),)

    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    provider: Mapped[str] = mapped_column(String(20))  # garmin
    # The account's name at the service, to show which account is linked.
    account_name: Mapped[str | None] = mapped_column(String(200))
    # connected | signed_out (the service stopped accepting the tokens: sign in again)
    status: Mapped[str] = mapped_column(String(20), default="connected")
    sync_activities: Mapped[bool] = mapped_column(default=True)
    sync_wellness: Mapped[bool] = mapped_column(default=True)
    # What not to bring in: daily numbers by metric key, "training_status", "race_predictions"
    # (see services/garmin_sync.py). Anything not listed is brought in, new kinds included.
    left_out: Mapped[list[str]] = mapped_column(JSON, default=list, server_default=text("'[]'"))

    last_sync_at: Mapped[datetime | None]  # last sync that finished without an error
    last_attempt_at: Mapped[datetime | None]
    last_error: Mapped[str | None] = mapped_column(Text)
    # Set when the service asks to slow down: no requests before then.
    paused_until: Mapped[datetime | None]

    # Activities that started at or before this have been fetched.
    activities_until: Mapped[datetime | None]
    # Daily wellness data has been fetched up to this day (recent days are fetched again,
    # because the service finalises sleep and HRV after you wake up).
    wellness_until: Mapped[date | None]
    # History to fetch, going back to this day; None when not asked for.
    history_from: Mapped[date | None]
    # How far back history has been fetched so far.
    activities_history_to: Mapped[date | None]
    wellness_history_to: Mapped[date | None]

    # What the service last said about your training, fetched once a day: its training
    # status (productive, maintaining, recovery, …) and its race predictions, seconds by
    # distance in metres ({"5000": 1260, …}).
    training_status: Mapped[str | None] = mapped_column(String(20))
    training_status_on: Mapped[date | None]
    race_predictions: Mapped[dict[str, float] | None] = mapped_column(JSON)
    predictions_on: Mapped[date | None]
    # The day they were last asked for, found or not.
    status_checked_on: Mapped[date | None]


class ConnectorItem(UUIDPrimaryKey, Base):
    """A record fetched from a service, so it isn't fetched again (even if you deleted what it
    became)."""

    __tablename__ = "connector_items"
    __table_args__ = (UniqueConstraint("user_id", "provider", "kind", "external_id"),)

    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    provider: Mapped[str] = mapped_column(String(20))
    kind: Mapped[str] = mapped_column(String(20))  # activity
    external_id: Mapped[str] = mapped_column(String(100))
    activity_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("activities.id", ondelete="SET NULL"), index=True
    )
    # added | merged | duplicate | skipped | failed: what the import made of it.
    status: Mapped[str] = mapped_column(String(20))
    message: Mapped[str | None] = mapped_column(Text)
    fetched_at: Mapped[datetime] = mapped_column(default=utcnow)
