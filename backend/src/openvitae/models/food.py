"""Food: the foods and drinks a person eats, and what they ate when."""

import uuid
from datetime import date

from sqlalchemy import ForeignKey, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from openvitae.models.base import Base, Timestamps, UUIDPrimaryKey


class Food(UUIDPrimaryKey, Timestamps, Base):
    """A food or drink, with its nutrition per serving."""

    __tablename__ = "foods"

    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True
    )
    name: Mapped[str] = mapped_column(String(200))
    brand: Mapped[str | None] = mapped_column(String(100))
    # What one serving is ("1 cup", "1 bar", "100 g"), and what it weighs when that's known.
    serving: Mapped[str] = mapped_column(String(50), default="1 serving")
    serving_g: Mapped[float | None]
    # Per serving.
    calories: Mapped[float]
    protein_g: Mapped[float | None]
    carbs_g: Mapped[float | None]
    fat_g: Mapped[float | None]
    fiber_g: Mapped[float | None]
    barcode: Mapped[str | None] = mapped_column(String(32), index=True)
    # manual, or where it was looked up (e.g. openfoodfacts), with its id there.
    source: Mapped[str] = mapped_column(String(20), default="manual")
    external_id: Mapped[str | None] = mapped_column(String(100))
    notes: Mapped[str | None] = mapped_column(Text)
    archived: Mapped[bool] = mapped_column(default=False)
    # For a recipe, how many servings it makes: its numbers add up from its ingredients.
    makes: Mapped[float | None]


class RecipeIngredient(UUIDPrimaryKey, Base):
    """What goes into a recipe: servings of a food, with the numbers for that amount (they
    follow the food, and stay as they were if it's deleted), or a name and numbers of its own.
    Owned by its recipe."""

    __tablename__ = "recipe_ingredients"

    recipe_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("foods.id", ondelete="CASCADE"), index=True
    )
    position: Mapped[int]
    food_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("foods.id", ondelete="SET NULL"), index=True
    )
    name: Mapped[str] = mapped_column(String(200))
    servings: Mapped[float] = mapped_column(default=1)
    # For the amount used.
    calories: Mapped[float]
    protein_g: Mapped[float | None]
    carbs_g: Mapped[float | None]
    fat_g: Mapped[float | None]
    fiber_g: Mapped[float | None]


class FoodEntry(UUIDPrimaryKey, Timestamps, Base):
    """Something eaten: servings of a food, or a quick entry with numbers of its own. The
    numbers are kept as logged, so changing a food later doesn't rewrite what was eaten."""

    __tablename__ = "food_entries"

    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True
    )
    local_date: Mapped[date] = mapped_column(index=True)
    meal: Mapped[str] = mapped_column(String(10))  # breakfast | lunch | dinner | snack
    food_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("foods.id", ondelete="SET NULL"))
    name: Mapped[str] = mapped_column(String(200))
    servings: Mapped[float] = mapped_column(default=1)
    calories: Mapped[float]
    protein_g: Mapped[float | None]
    carbs_g: Mapped[float | None]
    fat_g: Mapped[float | None]
    fiber_g: Mapped[float | None]
    note: Mapped[str | None] = mapped_column(String(500))


class MealPhoto(UUIDPrimaryKey, Timestamps, Base):
    """A photo of a meal: a resized JPEG, without its location or camera details, kept under
    the files folder (see services.photos)."""

    __tablename__ = "meal_photos"

    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True
    )
    local_date: Mapped[date] = mapped_column(index=True)
    meal: Mapped[str] = mapped_column(String(10))  # breakfast | lunch | dinner | snack
    # Under the files folder, e.g. photos/<user id>/2026/<id>.jpg
    path: Mapped[str] = mapped_column(String(200))
    width: Mapped[int]
    height: Mapped[int]
    size: Mapped[int]


class SavedMeal(UUIDPrimaryKey, Timestamps, Base):
    """Foods often eaten together, such as a usual breakfast, logged in one go: each becomes an
    entry of its own."""

    __tablename__ = "saved_meals"

    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True
    )
    name: Mapped[str] = mapped_column(String(200))


class SavedMealItem(UUIDPrimaryKey, Base):
    """One food in a saved meal: servings of a food (its numbers follow the food), or a name and
    numbers of its own, kept for when the food is gone. Owned by its saved meal."""

    __tablename__ = "saved_meal_items"

    saved_meal_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("saved_meals.id", ondelete="CASCADE"), index=True
    )
    position: Mapped[int]
    food_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("foods.id", ondelete="SET NULL"), index=True
    )
    name: Mapped[str] = mapped_column(String(200))
    servings: Mapped[float] = mapped_column(default=1)
    # For the amount.
    calories: Mapped[float]
    protein_g: Mapped[float | None]
    carbs_g: Mapped[float | None]
    fat_g: Mapped[float | None]
    fiber_g: Mapped[float | None]
