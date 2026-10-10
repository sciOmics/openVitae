"""Users' own activity types and metrics, alongside the built-in ones in openvitae.catalog."""

import uuid

from sqlalchemy import ForeignKey, String, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from openvitae.models.base import Base, Timestamps, UUIDPrimaryKey


class CustomActivityType(UUIDPrimaryKey, Timestamps, Base):
    """An activity type a user added, e.g. rock climbing. Its key starts with "my_"."""

    __tablename__ = "custom_activity_types"
    __table_args__ = (UniqueConstraint("user_id", "key"),)

    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    key: Mapped[str] = mapped_column(String(32))
    name: Mapped[str] = mapped_column(String(100))
    category: Mapped[str] = mapped_column(String(20))  # endurance | strength | martial_arts | …
    has_distance: Mapped[bool] = mapped_column(default=False)
    archived: Mapped[bool] = mapped_column(default=False)


class CustomMetric(UUIDPrimaryKey, Timestamps, Base):
    """A measurement a user added, e.g. systolic blood pressure, with its unit and limits."""

    __tablename__ = "custom_metrics"
    __table_args__ = (UniqueConstraint("user_id", "key"),)

    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    key: Mapped[str] = mapped_column(String(40))
    name: Mapped[str] = mapped_column(String(100))
    unit: Mapped[str] = mapped_column(String(20))
    category: Mapped[str] = mapped_column(String(20))  # body | heart | sleep | other
    better: Mapped[str] = mapped_column(String(10))  # up | down | none
    decimals: Mapped[int] = mapped_column(default=1)
    # Readings outside these are refused, to catch typos.
    min_value: Mapped[float]
    max_value: Mapped[float]
    archived: Mapped[bool] = mapped_column(default=False)
