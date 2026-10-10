import uuid
from datetime import date, datetime

from sqlalchemy import ForeignKey, Index, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column, relationship

from openvitae.models.base import Base, Timestamps, UUIDPrimaryKey


class Supplement(UUIDPrimaryKey, Timestamps, Base):
    """Something taken regularly, such as creatine or a protein shake."""

    __tablename__ = "supplements"
    __table_args__ = (UniqueConstraint("user_id", "name"),)

    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    name: Mapped[str] = mapped_column(String(100))
    # The usual amount per intake, in ``unit`` (g, mg, scoop, capsule, ml…).
    dose: Mapped[float]
    unit: Mapped[str] = mapped_column(String(20))
    # daily | training_days | as_needed
    schedule: Mapped[str] = mapped_column(String(20), default="daily")
    # Per dose, so shakes can count toward food totals later.
    protein_g: Mapped[float | None]
    calories: Mapped[float | None]
    notes: Mapped[str | None] = mapped_column(Text)
    archived: Mapped[bool] = mapped_column(default=False)
    barcode: Mapped[str | None] = mapped_column(String(32), index=True)


class SupplementIntake(UUIDPrimaryKey, Timestamps, Base):
    """One time a supplement was taken."""

    __tablename__ = "supplement_intakes"
    __table_args__ = (
        UniqueConstraint("user_id", "source", "external_id"),
        Index("ix_supplement_intakes_user_id_local_date", "user_id", "local_date"),
    )

    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    supplement_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("supplements.id"), index=True)
    local_date: Mapped[date]
    taken_at: Mapped[datetime | None]
    timezone: Mapped[str | None] = mapped_column(String(64))
    amount: Mapped[float]  # in the supplement's unit
    note: Mapped[str | None] = mapped_column(String(500))

    source: Mapped[str] = mapped_column(String(20), default="manual")
    external_id: Mapped[str | None] = mapped_column(String(100))

    supplement: Mapped[Supplement] = relationship()
