"""Strength training: an exercise library, workout templates, and the sets actually performed."""

import uuid

from sqlalchemy import JSON, ForeignKey, String, Text, UniqueConstraint, text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from openvitae.models.base import Base, Timestamps, UUIDPrimaryKey


class Exercise(UUIDPrimaryKey, Timestamps, Base):
    """One movement, and how a set of it is recorded.

    ``load`` is what resists you: a weight (kg, entered in kg or lb), a level (a cable-stack pin
    such as "#7", or a band colour), or nothing (bodyweight). ``counts`` is what a set counts:
    reps, time or distance. ``implements`` is 2 when the weight is a pair of dumbbells or
    kettlebells; the load is then recorded per implement.
    """

    __tablename__ = "exercises"
    __table_args__ = (UniqueConstraint("user_id", "name"),)

    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    name: Mapped[str] = mapped_column(String(100))
    category: Mapped[str] = mapped_column(String(20))  # push, pull, legs, core, mobility, …
    equipment: Mapped[str] = mapped_column(String(20))  # barbell, dumbbell, cable, band, …
    load: Mapped[str] = mapped_column(String(10))  # weight | level | none
    counts: Mapped[str] = mapped_column(String(10), default="reps")  # reps | time | distance
    per_side: Mapped[bool] = mapped_column(default=False)  # reps or time counted per side
    implements: Mapped[int] = mapped_column(default=1)
    # kg | lb for this exercise's weights; None follows the profile's lifting unit.
    default_unit: Mapped[str | None] = mapped_column(String(2))
    # What it trains (keys from openvitae.api.strength_fields.Muscle): the main muscles, and
    # those that help, for which a set counts half.
    muscles: Mapped[list[str]] = mapped_column(JSON, default=list, server_default=text("'[]'"))
    secondary_muscles: Mapped[list[str]] = mapped_column(
        JSON, default=list, server_default=text("'[]'")
    )
    notes: Mapped[str | None] = mapped_column(Text)
    archived: Mapped[bool] = mapped_column(default=False)
    # How its sets' effort is rated (rir | rpe | feel | none), and the rest after a set in
    # seconds (0 for none); None for both follows the profile.
    effort: Mapped[str | None] = mapped_column(String(4))
    rest_s: Mapped[int | None]


class WorkoutTemplate(UUIDPrimaryKey, Timestamps, Base):
    """A planned session, done top to bottom: each item is one set, in order.

    Templates in the same ``rotation_group`` alternate; the one done least recently is next.
    """

    __tablename__ = "workout_templates"
    __table_args__ = (UniqueConstraint("user_id", "name"),)

    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    name: Mapped[str] = mapped_column(String(100))
    # Activity type the logged workout gets: strength, mobility, rehab, yoga…
    activity_type: Mapped[str] = mapped_column(String(32), default="strength")
    rotation_group: Mapped[str | None] = mapped_column(String(100))
    notes: Mapped[str | None] = mapped_column(Text)
    archived: Mapped[bool] = mapped_column(default=False)

    items: Mapped[list["TemplateItem"]] = relationship(
        order_by="TemplateItem.position", cascade="all, delete-orphan"
    )


class TemplateItem(UUIDPrimaryKey, Base):
    """One planned set, with optional targets. Owned by its template."""

    __tablename__ = "template_items"

    template_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("workout_templates.id", ondelete="CASCADE"), index=True
    )
    position: Mapped[int]
    exercise_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("exercises.id"), index=True)
    reps: Mapped[int | None]
    duration_s: Mapped[float | None]
    distance_m: Mapped[float | None]
    load_kg: Mapped[float | None]  # per implement
    load_unit: Mapped[str | None] = mapped_column(String(2))  # as the user enters it
    implements: Mapped[int | None]  # overrides the exercise's default
    level: Mapped[str | None] = mapped_column(String(20))
    # Shown while doing it: a cue, how to set up, a link to a video.
    notes: Mapped[str | None] = mapped_column(String(500))

    exercise: Mapped[Exercise] = relationship()


class StrengthSet(UUIDPrimaryKey, Base):
    """One set as performed, in the order it was done. Owned by its activity."""

    __tablename__ = "strength_sets"

    activity_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("activities.id", ondelete="CASCADE"), index=True
    )
    position: Mapped[int]
    exercise_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("exercises.id"), index=True)
    # The template line it came from, which is how "last time" pre-fills are found.
    template_item_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("template_items.id", ondelete="SET NULL"), index=True
    )
    reps: Mapped[int | None]
    duration_s: Mapped[float | None]
    distance_m: Mapped[float | None]
    load_kg: Mapped[float | None]  # per implement
    load_unit: Mapped[str | None] = mapped_column(String(2))
    implements: Mapped[int | None]
    level: Mapped[str | None] = mapped_column(String(20))
    per_side: Mapped[bool] = mapped_column(default=False)
    notes: Mapped[str | None] = mapped_column(String(200))
    # How hard it was, rated one way at most: reps left in the tank (0 is to failure, 4 is four
    # or more), RPE out of 10, or easy | moderate | hard.
    rir: Mapped[int | None]
    rpe: Mapped[float | None]
    feel: Mapped[str | None] = mapped_column(String(8))

    exercise: Mapped[Exercise] = relationship()
