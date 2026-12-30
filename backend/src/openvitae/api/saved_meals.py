"""Saved meals: foods often eaten together, such as a usual breakfast, to log in one go. Each
food becomes an entry of its own; the phone sends them (see food entries), so logging one works
without a connection too."""

import uuid
from typing import Annotated

from fastapi import APIRouter, status
from pydantic import BaseModel, ConfigDict, Field, model_validator
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from openvitae.api.common import get_owned
from openvitae.api.deps import CurrentUser, DbSession
from openvitae.api.food import NUTRIENTS, Calories, Grams, Name, Servings
from openvitae.models import Food, SavedMeal, SavedMealItem, User

router = APIRouter(prefix="/saved-meals", tags=["food"])


class SavedMealItemIn(BaseModel):
    # Servings of one of your foods, or else a name and the numbers for the amount.
    food_id: uuid.UUID | None = None
    servings: Servings = 1
    name: Name | None = None
    calories: Calories | None = None
    protein_g: Grams | None = None
    carbs_g: Grams | None = None
    fat_g: Grams | None = None
    fiber_g: Grams | None = None

    @model_validator(mode="after")
    def _a_food_or_numbers(self) -> "SavedMealItemIn":
        if self.food_id is None and (self.name is None or self.calories is None):
            raise ValueError("Give a food, or a name and its calories")
        return self


class SavedMealIn(BaseModel):
    name: Name
    items: Annotated[list[SavedMealItemIn], Field(min_length=1, max_length=50)]


class SavedMealItemOut(BaseModel):
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)

    food_id: uuid.UUID | None
    name: str
    servings: float
    # For the amount: the food's numbers times the servings, while the food is there.
    calories: float
    protein_g: float | None
    carbs_g: float | None
    fat_g: float | None
    fiber_g: float | None


class SavedMealOut(BaseModel):
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)

    id: uuid.UUID
    name: str
    items: list[SavedMealItemOut]
    calories: float
    protein_g: float | None


def _food_name(food: Food) -> str:
    return food.name if not food.brand else f"{food.name} ({food.brand})"


def _amount(food: Food, servings: float) -> dict[str, float | None]:
    return {
        n: round(getattr(food, n) * servings, 1) if getattr(food, n) is not None else None
        for n in NUTRIENTS
    }


def _item_out(db: Session, item: SavedMealItem) -> SavedMealItemOut:
    food = db.get(Food, item.food_id) if item.food_id else None
    numbers = _amount(food, item.servings) if food else {n: getattr(item, n) for n in NUTRIENTS}
    return SavedMealItemOut(
        food_id=item.food_id,
        name=_food_name(food) if food else item.name,
        servings=item.servings,
        **numbers,
    )


def _out(db: Session, meal: SavedMeal) -> SavedMealOut:
    items = [
        _item_out(db, item)
        for item in db.scalars(
            select(SavedMealItem)
            .where(SavedMealItem.saved_meal_id == meal.id)
            .order_by(SavedMealItem.position)
        )
    ]
    proteins = [i.protein_g for i in items if i.protein_g is not None]
    return SavedMealOut(
        id=meal.id,
        name=meal.name,
        items=items,
        calories=round(sum(i.calories for i in items), 1),
        protein_g=round(sum(proteins), 1) if proteins else None,
    )


def _store_items(db: Session, user: User, meal: SavedMeal, items: list[SavedMealItemIn]) -> None:
    db.execute(delete(SavedMealItem).where(SavedMealItem.saved_meal_id == meal.id))
    for position, item in enumerate(items):
        values: dict = {}
        if item.food_id is not None:
            food = get_owned(db, Food, item.food_id, user)
            values = {"name": _food_name(food), **_amount(food, item.servings)}
        # Numbers given with a food are kept for when it's gone; the food's own win meanwhile.
        for name in ("name", *NUTRIENTS):
            if getattr(item, name) is not None and (name not in values or item.food_id is None):
                values[name] = getattr(item, name)
        db.add(
            SavedMealItem(
                saved_meal_id=meal.id,
                position=position,
                food_id=item.food_id,
                servings=item.servings,
                **values,
            )
        )


@router.get("")
def list_saved_meals(user: CurrentUser, db: DbSession) -> list[SavedMealOut]:
    meals = db.scalars(
        select(SavedMeal).where(SavedMeal.user_id == user.id).order_by(SavedMeal.name)
    )
    return [_out(db, meal) for meal in meals]


@router.post("", status_code=status.HTTP_201_CREATED)
def create_saved_meal(body: SavedMealIn, user: CurrentUser, db: DbSession) -> SavedMealOut:
    meal = SavedMeal(user_id=user.id, name=body.name.strip())
    db.add(meal)
    db.flush()
    _store_items(db, user, meal, body.items)
    db.commit()
    return _out(db, meal)


@router.put("/{meal_id}")
def update_saved_meal(
    meal_id: uuid.UUID, body: SavedMealIn, user: CurrentUser, db: DbSession
) -> SavedMealOut:
    meal = get_owned(db, SavedMeal, meal_id, user)
    meal.name = body.name.strip()
    _store_items(db, user, meal, body.items)
    db.commit()
    return _out(db, meal)


@router.delete("/{meal_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_saved_meal(meal_id: uuid.UUID, user: CurrentUser, db: DbSession) -> None:
    db.delete(get_owned(db, SavedMeal, meal_id, user))
    db.commit()
