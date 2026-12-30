"""Goals and milestones."""

import uuid
from datetime import date

from sqlalchemy import ForeignKey, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from openvitae.models.base import Base, Timestamps, UUIDPrimaryKey


class Goal(UUIDPrimaryKey, Timestamps, Base):
    """Something to reach. Progress is derived from the data, never stored:

    - metric: a measurement's smoothed trend at most or at least ``target_value``;
    - run: ``distance_m`` in ``target_value`` seconds or less, from runs and race results;
    - lift: an estimated one-rep max of ``target_value`` kg on ``exercise_id``;
    - completion: done when its race is finished, or when marked done (``done_on``).
    """

    __tablename__ = "goals"

    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True
    )
    title: Mapped[str] = mapped_column(String(200))
    kind: Mapped[str] = mapped_column(String(20))  # metric | run | lift | completion
    metric: Mapped[str | None] = mapped_column(String(32))
    direction: Mapped[str | None] = mapped_column(String(10))  # at_most | at_least
    distance_m: Mapped[float | None]
    exercise_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("exercises.id", ondelete="SET NULL")
    )
    race_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("races.id", ondelete="SET NULL"))
    target_value: Mapped[float | None]
    # Progress counts from this day.
    start_date: Mapped[date]
    target_date: Mapped[date | None]
    done_on: Mapped[date | None]
    archived: Mapped[bool] = mapped_column(default=False)
    notes: Mapped[str | None] = mapped_column(Text)


class Milestone(UUIDPrimaryKey, Timestamps, Base):
    """A dated achievement or period, such as a rank promotion or a gym membership. With an
    activity type, it shows the training of that type since (or during) it."""

    __tablename__ = "milestones"

    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True
    )
    date: Mapped[date]
    end_date: Mapped[date | None]
    kind: Mapped[str] = mapped_column(String(20))  # rank | membership | achievement | other
    title: Mapped[str] = mapped_column(String(200))
    activity_type: Mapped[str | None] = mapped_column(String(32))
    # A rank's stripes (or degrees) on its belt: "Blue belt" with 2 stripes.
    stripes: Mapped[int | None]
    notes: Mapped[str | None] = mapped_column(Text)
