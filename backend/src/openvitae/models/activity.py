import uuid
from datetime import date, datetime
from typing import Any

from sqlalchemy import JSON, ForeignKey, Index, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from openvitae.models.base import Base, Timestamps, UUIDPrimaryKey


class Gear(UUIDPrimaryKey, Timestamps, Base):
    """Shoes and other equipment. Distance is derived from the activities that use it."""

    __tablename__ = "gear"

    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True
    )
    kind: Mapped[str] = mapped_column(String(20), default="shoes")  # shoes | bike | other
    name: Mapped[str] = mapped_column(String(100))
    brand: Mapped[str | None] = mapped_column(String(100))
    model: Mapped[str | None] = mapped_column(String(100))
    started_on: Mapped[date | None]
    retired_on: Mapped[date | None]
    # Distance already on the gear before it was added here (e.g. bought used).
    initial_distance_m: Mapped[float] = mapped_column(default=0)
    # Suggested retirement distance, e.g. 500 km for running shoes.
    retire_at_m: Mapped[float | None]
    # Activity types this gear is pre-selected for.
    default_for: Mapped[list[str]] = mapped_column(JSON, default=list)
    # Other names it has gone by, used to match names during imports.
    aliases: Mapped[list[str]] = mapped_column(JSON, default=list)
    notes: Mapped[str | None] = mapped_column(Text)


class Activity(UUIDPrimaryKey, Timestamps, Base):
    """One session of any type: a run, a lifting session, a BJJ class, a stretch routine…

    Measured values are SI (seconds, metres, °C). Derived values such as pace are never stored.
    """

    __tablename__ = "activities"
    __table_args__ = (
        UniqueConstraint("user_id", "source", "external_id"),
        Index("ix_activities_user_id_local_date", "user_id", "local_date"),
    )

    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    type: Mapped[str] = mapped_column(String(32))  # key from openvitae.catalog.ACTIVITY_TYPES
    title: Mapped[str | None] = mapped_column(String(200))

    # The day it happened where it happened. start_at is None when only the date is known.
    local_date: Mapped[date]
    start_at: Mapped[datetime | None]
    timezone: Mapped[str | None] = mapped_column(String(64))

    duration_s: Mapped[float | None]  # elapsed time
    moving_s: Mapped[float | None]
    distance_m: Mapped[float | None]
    elevation_gain_m: Mapped[float | None]
    elevation_loss_m: Mapped[float | None]
    start_altitude_m: Mapped[float | None]
    avg_hr: Mapped[int | None]
    max_hr: Mapped[int | None]
    recovery_hr: Mapped[int | None]  # heart-rate drop in the two minutes after stopping
    avg_cadence: Mapped[int | None]  # steps (or pedal revolutions) per minute
    calories: Mapped[int | None]
    rpe: Mapped[int | None]  # rate of perceived exertion, 1 to 10

    temperature_c: Mapped[float | None]
    humidity_pct: Mapped[float | None]
    location: Mapped[str | None] = mapped_column(String(200))
    terrain: Mapped[str | None] = mapped_column(String(20))
    gear_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("gear.id", ondelete="SET NULL"), index=True
    )
    notes: Mapped[str | None] = mapped_column(Text)
    # The workout template it was started from, if any.
    template_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("workout_templates.id", ondelete="SET NULL"), index=True
    )
    # Type-specific extras, e.g. {"rounds": 6, "round_s": 180} for martial arts.
    extra: Mapped[dict[str, Any]] = mapped_column(JSON, default=dict)

    source: Mapped[str] = mapped_column(String(20), default="manual")
    external_id: Mapped[str | None] = mapped_column(String(100))
