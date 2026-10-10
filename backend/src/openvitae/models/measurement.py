import uuid
from datetime import date, datetime

from sqlalchemy import ForeignKey, Index, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from openvitae.models.base import Base, Timestamps, UUIDPrimaryKey


class Measurement(UUIDPrimaryKey, Timestamps, Base):
    """One reading of a metric (body weight, resting heart rate, …), in the metric's SI unit."""

    __tablename__ = "measurements"
    __table_args__ = (
        UniqueConstraint("user_id", "source", "external_id"),
        Index("ix_measurements_user_id_metric_local_date", "user_id", "metric", "local_date"),
    )

    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    metric: Mapped[str] = mapped_column(String(40))  # key from openvitae.catalog.METRICS
    value: Mapped[float]
    # The day it was taken where it was taken. measured_at is None when only the date is known.
    local_date: Mapped[date]
    measured_at: Mapped[datetime | None]
    timezone: Mapped[str | None] = mapped_column(String(64))
    note: Mapped[str | None] = mapped_column(Text)

    source: Mapped[str] = mapped_column(String(20), default="manual")
    external_id: Mapped[str | None] = mapped_column(String(100))
