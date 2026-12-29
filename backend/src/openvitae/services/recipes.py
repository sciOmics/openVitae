"""Recipes add up: a serving's numbers are the ingredients' together, divided by the servings
the recipe makes, and they follow the foods in it when those change."""

import uuid
from collections import deque

from sqlalchemy import select
from sqlalchemy.orm import Session

from openvitae.models import Food, RecipeIngredient

NUTRIENTS = ("calories", "protein_g", "carbs_g", "fat_g", "fiber_g")
# A serving stays within what any food may have.
MOST = {"calories": 10_000, "protein_g": 2000, "carbs_g": 2000, "fat_g": 2000, "fiber_g": 2000}


class RecipeProblem(ValueError):
    """A recipe that can't be: one in itself, or too much in a serving."""


def ingredients(db: Session, recipe_id: uuid.UUID) -> list[RecipeIngredient]:
    return list(
        db.scalars(
            select(RecipeIngredient)
            .where(RecipeIngredient.recipe_id == recipe_id)
            .order_by(RecipeIngredient.position)
        )
    )


def take_from(item: RecipeIngredient, food: Food) -> None:
    """An ingredient's name and numbers from its food, for the servings used."""
    item.name = food.name if not food.brand else f"{food.name} ({food.brand})"
    for name in NUTRIENTS:
        value = getattr(food, name)
        setattr(item, name, round(value * item.servings, 1) if value is not None else None)


def add_up(db: Session, recipe: Food) -> None:
    """A serving's numbers: the ingredients' together, divided by the servings the recipe
    makes. An amount no ingredient has stays unknown; otherwise unknown ones count as none."""
    items = ingredients(db, recipe.id)
    for name in NUTRIENTS:
        known = [getattr(item, name) for item in items if getattr(item, name) is not None]
        value = round(sum(known) / (recipe.makes or 1), 1) if known else None
        if value is not None and value > MOST[name]:
            unit = "kcal" if name == "calories" else f"g of {name.removesuffix('_g')}"
            raise RecipeProblem(
                f"A serving of {recipe.name} comes to over {MOST[name]:,} {unit}: "
                "make it more servings"
            )
        setattr(recipe, name, value if value is not None or name != "calories" else 0)


def uses(db: Session, food_id: uuid.UUID, recipe_id: uuid.UUID) -> bool:
    """Whether the food is the recipe, or has it in it, however deep."""
    queue, seen = deque([food_id]), set()
    while queue:
        current = queue.popleft()
        if current == recipe_id:
            return True
        if current not in seen:
            seen.add(current)
            queue.extend(
                db.scalars(
                    select(RecipeIngredient.food_id).where(
                        RecipeIngredient.recipe_id == current,
                        RecipeIngredient.food_id.is_not(None),
                    )
                )
            )
    return False


def follow(db: Session, food: Food) -> None:
    """After a food changes, the recipes with it in them catch up, however deep: a recipe's
    own recipes before it."""
    # Each recipe it's in, with what in it changed.
    waiting: dict[uuid.UUID, set[uuid.UUID]] = {}
    queue = deque([food.id])
    while queue:
        current = queue.popleft()
        for recipe_id in db.scalars(
            select(RecipeIngredient.recipe_id).where(RecipeIngredient.food_id == current).distinct()
        ):
            if recipe_id not in waiting:
                waiting[recipe_id] = set()
                queue.append(recipe_id)
            waiting[recipe_id].add(current)
    while waiting:
        # The ones with nothing still to catch up in them go first (an imported loop just goes).
        ready = [r for r, inside in waiting.items() if not inside & waiting.keys()]
        for recipe_id in ready or [next(iter(waiting))]:
            del waiting[recipe_id]
            for item in ingredients(db, recipe_id):
                if item.food_id is not None and (part := db.get(Food, item.food_id)):
                    take_from(item, part)
            add_up(db, db.get(Food, recipe_id))
