"""The fuel library: what you eat and drink during long efforts."""

import uuid

from sqlalchemy import ForeignKey, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from openvitae.models.base import Base, Timestamps, UUIDPrimaryKey


class FuelProduct(UUIDPrimaryKey, Timestamps, Base):
    """A gel, chew, bar, drink mix or real food, with what one serving contains."""

    __tablename__ = "fuel_products"

    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True
    )
    # gel | chew | bar | drink_mix | real_food | other
    category: Mapped[str] = mapped_column(String(20))
    brand: Mapped[str | None] = mapped_column(String(100))
    name: Mapped[str] = mapped_column(String(200))
    flavor: Mapped[str | None] = mapped_column(String(100))
    # What one serving is, e.g. "1 gel" or "1 scoop in 500 ml".
    serving: Mapped[str | None] = mapped_column(String(100))
    carbs_g: Mapped[float | None]
    sodium_mg: Mapped[float | None]
    caffeine_mg: Mapped[float | None]
    calories: Mapped[float | None]
    rating: Mapped[int | None]  # 1 to 5
    buy_again: Mapped[bool | None]
    notes: Mapped[str | None] = mapped_column(Text)
    archived: Mapped[bool] = mapped_column(default=False)


class FuelTaken(UUIDPrimaryKey, Timestamps, Base):
    """Fuel taken during an activity: servings of a product (or something without one), when
    in the activity, and what it contained, kept as logged."""

    __tablename__ = "fuel_taken"

    activity_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("activities.id", ondelete="CASCADE"), index=True
    )
    fuel_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("fuel_products.id", ondelete="SET NULL")
    )
    name: Mapped[str] = mapped_column(String(200))
    servings: Mapped[float] = mapped_column(default=1)
    # Minutes into the activity, when known.
    minute: Mapped[int | None]
    carbs_g: Mapped[float | None]
    sodium_mg: Mapped[float | None]
    caffeine_mg: Mapped[float | None]
    calories: Mapped[float | None]
