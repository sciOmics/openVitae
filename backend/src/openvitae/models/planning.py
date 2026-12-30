"""Races, training plans and planned workouts."""

import uuid
from datetime import date
from typing import Any

from sqlalchemy import JSON, ForeignKey, Index, String, Text, false
from sqlalchemy.orm import Mapped, mapped_column

from openvitae.models.base import Base, Timestamps, UUIDPrimaryKey


class Race(UUIDPrimaryKey, Timestamps, Base):
    """An event: one you might enter, are registered for, or have run."""

    __tablename__ = "races"

    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True
    )
    name: Mapped[str] = mapped_column(String(200))
    date: Mapped[date]
    distance_m: Mapped[float | None]
    kind: Mapped[str] = mapped_column(String(20), default="road")  # road | trail | ultra | …
    location: Mapped[str | None] = mapped_column(String(200))
    url: Mapped[str | None] = mapped_column(String(500))
    # interested | registered | completed | did_not_start | did_not_finish
    status: Mapped[str] = mapped_column(String(20), default="interested")
    goal_time_s: Mapped[float | None]
    result_time_s: Mapped[float | None]
    # The activity recorded on race day, once it's done.
    activity_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("activities.id", ondelete="SET NULL")
    )
    notes: Mapped[str | None] = mapped_column(Text)
    # How fueling on race day is planned (see openvitae.api.planning.FuelPlan).
    fuel_plan: Mapped[dict[str, Any] | None] = mapped_column(JSON)
    # The build-up's length in weeks, race week included, when its race-block view is on.
    block_weeks: Mapped[int | None]


class TrainingPlan(UUIDPrimaryKey, Timestamps, Base):
    """A block of planned workouts, usually building toward a race."""

    __tablename__ = "training_plans"

    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True
    )
    name: Mapped[str] = mapped_column(String(200))
    goal_race_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("races.id", ondelete="SET NULL")
    )
    notes: Mapped[str | None] = mapped_column(Text)
    archived: Mapped[bool] = mapped_column(default=False)


class PlannedWorkout(UUIDPrimaryKey, Timestamps, Base):
    """A workout planned for a day. Its status is derived, never stored:

    completed when an activity is linked (or it was marked done by hand), skipped when marked
    so, missed once its day has passed, otherwise planned.
    """

    __tablename__ = "planned_workouts"
    __table_args__ = (Index("ix_planned_workouts_user_id_date", "user_id", "date"),)

    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    plan_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("training_plans.id", ondelete="CASCADE"), index=True
    )
    date: Mapped[date]
    time_of_day: Mapped[str] = mapped_column(String(10), default="any")  # morning | evening | any
    type: Mapped[str] = mapped_column(String(32))  # an activity type key
    title: Mapped[str | None] = mapped_column(String(200))
    template_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("workout_templates.id", ondelete="SET NULL")
    )
    target_distance_m: Mapped[float | None]
    target_duration_s: Mapped[float | None]
    notes: Mapped[str | None] = mapped_column(Text)
    # e.g. ["Recovery week", "Taper", "Hills"]
    tags: Mapped[list[str]] = mapped_column(JSON, default=list)
    # The activity that fulfilled it; an activity fulfils at most one planned workout.
    activity_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("activities.id", ondelete="SET NULL"), unique=True
    )
    # Set by hand: "done" (without a logged activity) or "skipped".
    manual_status: Mapped[str | None] = mapped_column(String(10))
    # The link to activity_id was made by hand, so it stays when the activity no longer fits
    # (another day or type) and isn't replaced by an automatic one.
    linked_by_hand: Mapped[bool] = mapped_column(default=False, server_default=false())


class ScheduleSlot(UUIDPrimaryKey, Timestamps, Base):
    """One entry in the weekly routine, e.g. "Tuesday morning: strength from the Upper rotation".

    Slots are never copied into the calendar: on any day without a planned workout of the same
    kind, the day's slots are suggested instead. A slot names a template, or a rotation group
    whose least recently done template is suggested when the day comes.
    """

    __tablename__ = "schedule_slots"

    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True
    )
    weekday: Mapped[int]  # 0 = Monday … 6 = Sunday
    time_of_day: Mapped[str] = mapped_column(String(10), default="any")  # morning | evening | any
    type: Mapped[str] = mapped_column(String(32))  # an activity type key
    title: Mapped[str | None] = mapped_column(String(200))
    template_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("workout_templates.id", ondelete="SET NULL")
    )
    rotation_group: Mapped[str | None] = mapped_column(String(100))
    target_distance_m: Mapped[float | None]
    target_duration_s: Mapped[float | None]
    notes: Mapped[str | None] = mapped_column(Text)
