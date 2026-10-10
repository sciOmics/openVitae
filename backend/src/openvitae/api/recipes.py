"""Recipes: foods made of other foods, logged like any food. A serving's numbers add up from the
ingredients, divided by the servings the recipe makes, and follow the foods in it."""

import uuid
from typing import Annotated

from fastapi import APIRouter, HTTPException, status
from pydantic import BaseModel, ConfigDict, Field, model_validator
from sqlalchemy import delete, func, select

from openvitae.api.common import get_owned
from openvitae.api.deps import CurrentUser, DbSession
from openvitae.api.food import NUTRIENTS, Name
from openvitae.models import Food, RecipeIngredient
from openvitae.services.recipes import RecipeProblem, add_up, follow, ingredients, take_from, uses

router = APIRouter(prefix="/recipes", tags=["food"])

Makes = Annotated[float, Field(gt=0, le=200, description="How many servings the recipe makes")]
# Servings of a food in a recipe, and so what an ingredient can come to.
Amount = Annotated[float, Field(gt=0, le=1000, description="Servings of the food")]
AmountCalories = Annotated[float, Field(ge=0, le=10_000 * 1000, description="kcal")]
AmountGrams = Annotated[float, Field(ge=0, le=2000 * 1000)]


class IngredientIn(BaseModel):
    # Servings of one of your foods (its numbers follow the food), or else a name and the
    # numbers for the amount used.
    food_id: uuid.UUID | None = None
    servings: Amount = 1
    name: Name | None = None
    calories: AmountCalories | None = None
    protein_g: AmountGrams | None = None
    carbs_g: AmountGrams | None = None
    fat_g: AmountGrams | None = None
    fiber_g: AmountGrams | None = None

    @model_validator(mode="after")
    def _a_food_or_numbers(self) -> "IngredientIn":
        if self.food_id is None and (self.name is None or self.calories is None):
            raise ValueError("Give a food, or a name and its calories")
        return self


class IngredientOut(BaseModel):
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)

    food_id: uuid.UUID | None
    name: str
    servings: float
    # The food's serving ("1/2 cup") and what it weighs, while the food is there.
    serving: str | None
    serving_g: float | None
    # For the amount used.
    calories: float
    protein_g: float | None
    carbs_g: float | None
    fat_g: float | None
    fiber_g: float | None


class RecipeIn(BaseModel):
    name: Name
    # What a serving is ("1 serving", "1 bowl", "1 slice").
    serving: Annotated[str, Field(min_length=1, max_length=50)] = "1 serving"
    makes: Makes
    notes: Annotated[str, Field(max_length=2000)] | None = None
    archived: bool = False
    ingredients: Annotated[list[IngredientIn], Field(min_length=1, max_length=100)]


class RecipeOut(BaseModel):
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)

    id: uuid.UUID
    name: str
    serving: str
    makes: float
    notes: str | None
    archived: bool
    # A serving's numbers, as it's logged.
    calories: float
    protein_g: float | None
    carbs_g: float | None
    fat_g: float | None
    fiber_g: float | None
    ingredients: list[IngredientOut]


def _ingredient_out(item: RecipeIngredient, food: Food | None) -> IngredientOut:
    return IngredientOut(
        food_id=item.food_id,
        name=item.name,
        servings=item.servings,
        serving=food.serving if food else None,
        serving_g=food.serving_g if food else None,
        **{name: getattr(item, name) for name in NUTRIENTS},
    )


def _out(db, recipe: Food) -> RecipeOut:
    items = ingredients(db, recipe.id)
    ids = {item.food_id for item in items if item.food_id is not None}
    foods = {food.id: food for food in db.scalars(select(Food).where(Food.id.in_(ids)))}
    return RecipeOut(
        id=recipe.id,
        name=recipe.name,
        serving=recipe.serving,
        makes=recipe.makes,
        notes=recipe.notes,
        archived=recipe.archived,
        **{name: getattr(recipe, name) for name in NUTRIENTS},
        ingredients=[_ingredient_out(item, foods.get(item.food_id)) for item in items],
    )


def _recipe(db, recipe_id: uuid.UUID, user) -> Food:
    recipe = get_owned(db, Food, recipe_id, user)
    if recipe.makes is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Not a recipe")
    return recipe


def _save(db, user, recipe: Food, body: RecipeIn) -> RecipeOut:
    recipe.name = body.name.strip()
    recipe.serving = body.serving.strip()
    recipe.makes = body.makes
    recipe.notes = body.notes
    recipe.archived = body.archived
    db.execute(delete(RecipeIngredient).where(RecipeIngredient.recipe_id == recipe.id))
    for position, given in enumerate(body.ingredients):
        item = RecipeIngredient(
            recipe_id=recipe.id, position=position, food_id=given.food_id, servings=given.servings
        )
        if given.food_id is not None:
            food = get_owned(db, Food, given.food_id, user)
            if uses(db, food.id, recipe.id):
                detail = (
                    f"{recipe.name} can't go in itself"
                    if food.id == recipe.id
                    else f"{food.name} has {recipe.name} in it, so it can't go in {recipe.name}"
                )
                raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, detail=detail)
            take_from(item, food)
        else:
            item.name = (given.name or "").strip()
            for name in NUTRIENTS:
                setattr(item, name, getattr(given, name))
        db.add(item)
    db.flush()
    try:
        add_up(db, recipe)
        follow(db, recipe)  # the recipes with this one in them
    except RecipeProblem as problem:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, detail=str(problem)) from None
    db.commit()
    return _out(db, recipe)


@router.get("")
def list_recipes(user: CurrentUser, db: DbSession, archived: bool = False) -> list[RecipeOut]:
    """Recipes by name; archived ones only when asked for. They're among the foods too."""
    query = select(Food).where(Food.user_id == user.id, Food.makes.is_not(None))
    if not archived:
        query = query.where(Food.archived.is_(False))
    return [_out(db, recipe) for recipe in db.scalars(query.order_by(func.lower(Food.name)))]


@router.post("", status_code=status.HTTP_201_CREATED)
def create_recipe(body: RecipeIn, user: CurrentUser, db: DbSession) -> RecipeOut:
    recipe = Food(user_id=user.id, name=body.name.strip(), makes=body.makes, calories=0)
    db.add(recipe)
    db.flush()
    return _save(db, user, recipe, body)


@router.get("/{recipe_id}")
def get_recipe(recipe_id: uuid.UUID, user: CurrentUser, db: DbSession) -> RecipeOut:
    return _out(db, _recipe(db, recipe_id, user))


@router.put("/{recipe_id}")
def update_recipe(
    recipe_id: uuid.UUID, body: RecipeIn, user: CurrentUser, db: DbSession
) -> RecipeOut:
    """Replaces the recipe. What was already logged keeps its numbers; recipes with this one in
    them follow it."""
    return _save(db, user, _recipe(db, recipe_id, user), body)


@router.delete("/{recipe_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_recipe(recipe_id: uuid.UUID, user: CurrentUser, db: DbSession) -> None:
    """What was logged with it keeps its numbers, and so do recipes with it in them."""
    db.delete(_recipe(db, recipe_id, user))
    db.commit()
