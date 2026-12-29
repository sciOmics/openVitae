"""Martial-arts techniques, class plans made of them, and what each session covered."""

import uuid

from sqlalchemy import JSON, ForeignKey, String, Text, text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from openvitae.models.base import Base, Timestamps, UUIDPrimaryKey


class Technique(UUIDPrimaryKey, Timestamps, Base):
    """An entry in the library: a position ("Side control top"), a technique from it
    ("Americana") or a drill. Entries nest under a parent, so a position holds its techniques
    and a technique can hold its variations. Each has notes, links (videos) and a level."""

    __tablename__ = "techniques"

    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True
    )
    parent_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("techniques.id", ondelete="SET NULL"), index=True
    )
    discipline: Mapped[str] = mapped_column(String(32), default="bjj")  # an activity type
    name: Mapped[str] = mapped_column(String(200))
    # position | submission | sweep | escape | pass | takedown | transition | control |
    # defense | drill | movement | other
    kind: Mapped[str | None] = mapped_column(String(20))
    level: Mapped[str | None] = mapped_column(String(12))  # basic | intermediate | advanced
    position: Mapped[int] = mapped_column(default=0)  # order among its siblings
    notes: Mapped[str | None] = mapped_column(Text)
    links: Mapped[list[str]] = mapped_column(JSON, default=list, server_default=text("'[]'"))
    archived: Mapped[bool] = mapped_column(default=False)


class SessionPlan(UUIDPrimaryKey, Timestamps, Base):
    """A plan for a class or a practice session: blocks in order, each a technique from the
    library or anything written in, with minutes and notes."""

    __tablename__ = "session_plans"

    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True
    )
    name: Mapped[str] = mapped_column(String(100))
    discipline: Mapped[str] = mapped_column(String(32), default="bjj")
    notes: Mapped[str | None] = mapped_column(Text)
    links: Mapped[list[str]] = mapped_column(JSON, default=list, server_default=text("'[]'"))
    archived: Mapped[bool] = mapped_column(default=False)

    items: Mapped[list["SessionPlanItem"]] = relationship(
        order_by="SessionPlanItem.position", cascade="all, delete-orphan"
    )


class SessionPlanItem(UUIDPrimaryKey, Base):
    """One block of a plan."""

    __tablename__ = "session_plan_items"

    plan_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("session_plans.id", ondelete="CASCADE"), index=True
    )
    position: Mapped[int]
    # warmup | drill | technique | positional | rolling | other
    block: Mapped[str] = mapped_column(String(20), default="technique")
    technique_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("techniques.id", ondelete="SET NULL"), index=True
    )
    title: Mapped[str | None] = mapped_column(String(200))  # when it isn't from the library
    minutes: Mapped[int | None]
    notes: Mapped[str | None] = mapped_column(Text)


class ActivityTechnique(UUIDPrimaryKey, Base):
    """Something a session covered: a technique from the library, or anything written in. The
    title is kept, so the session still reads right if the technique is deleted."""

    __tablename__ = "activity_techniques"

    activity_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("activities.id", ondelete="CASCADE"), index=True
    )
    position: Mapped[int]
    block: Mapped[str] = mapped_column(String(20), default="technique")
    technique_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("techniques.id", ondelete="SET NULL"), index=True
    )
    plan_item_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("session_plan_items.id", ondelete="SET NULL")
    )
    title: Mapped[str] = mapped_column(String(200))
    notes: Mapped[str | None] = mapped_column(Text)
