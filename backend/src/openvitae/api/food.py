"""Food: foods and drinks with their nutrition, what was eaten when, and daily totals (with the
nutrition in supplements, such as protein shakes) against the targets in the profile."""

import datetime as dt
import uuid
from collections import defaultdict
from typing import Annotated, Literal

from fastapi import APIRouter, HTTPException, Query, status
from pydantic import BaseModel, ConfigDict, Field, model_validator
from sqlalchemy import func, or_, select

from openvitae.api.common import changed_fields, get_owned
from openvitae.api.deps import CurrentUser, DbSession
from openvitae.api.planning import _today
from openvitae.api.profile import get_profile
from openvitae.models import Food, FoodEntry, SupplementIntake

router = APIRouter(tags=["food"])

Meal = Literal["breakfast", "lunch", "dinner", "snack"]
MEALS: tuple[Meal, ...] = ("breakfast", "lunch", "dinner", "snack")
Name = Annotated[str, Field(min_length=1, max_length=200)]
Calories = Annotated[float, Field(ge=0, le=10_000, description="kcal")]
Grams = Annotated[float, Field(ge=0, le=2000)]
Servings = Annotated[float, Field(gt=0, le=100)]
Barcode = Annotated[str, Field(pattern=r"^\d{6,14}$", description="EAN or UPC digits")]
NUTRIENTS = ("calories", "protein_g", "carbs_g", "fat_g", "fiber_g")
# The foods offered for logging again come from this many days back.
RECENT_DAYS = 60


class FoodIn(BaseModel):
    name: Name
    brand: Annotated[str, Field(max_length=100)] | None = None
    # What one serving is ("1 cup", "1 bar", "100 g"), and what it weighs when known.
    serving: Annotated[str, Field(min_length=1, max_length=50)] = "1 serving"
    serving_g: Annotated[float, Field(gt=0, le=5000)] | None = None
    # Per serving.
    calories: Calories
    protein_g: Grams | None = None
    carbs_g: Grams | None = None
    fat_g: Grams | None = None
    fiber_g: Grams | None = None
    barcode: Barcode | None = None
    notes: Annotated[str, Field(max_length=2000)] | None = None
    archived: bool = False


class FoodUpdate(BaseModel):
    name: Name | None = None
    brand: Annotated[str, Field(max_length=100)] | None = None
    serving: Annotated[str, Field(min_length=1, max_length=50)] | None = None
    serving_g: Annotated[float, Field(gt=0, le=5000)] | None = None
    calories: Calories | None = None
    protein_g: Grams | None = None
    carbs_g: Grams | None = None
    fat_g: Grams | None = None
    fiber_g: Grams | None = None
    barcode: Barcode | None = None
    notes: Annotated[str, Field(max_length=2000)] | None = None
    archived: bool | None = None


class FoodOut(FoodIn):
    model_config = ConfigDict(
        from_attributes=True, json_schema_serialization_defaults_required=True
    )

    id: uuid.UUID
    # manual, or where it was looked up.
    source: str


class RecentFood(BaseModel):
    food: FoodOut
    # Over the last 60 days: how often it was logged, and the servings and meal last time.
    times: int
    servings: float
    meal: Meal


class EntryIn(BaseModel):
    id: uuid.UUID | None = Field(
        default=None, description="Optional client-generated id; repeating a create is harmless."
    )
    date: dt.date
    meal: Meal
    # Servings of a food (its numbers are copied in), or without one, a name and numbers.
    food_id: uuid.UUID | None = None
    servings: Servings = 1
    name: Name | None = None
    calories: Calories | None = None
    protein_g: Grams | None = None
    carbs_g: Grams | None = None
    fat_g: Grams | None = None
    fiber_g: Grams | None = None
    note: Annotated[str, Field(max_length=500)] | None = None

    @model_validator(mode="after")
    def _a_food_or_numbers(self) -> "EntryIn":
        if self.food_id is None and (self.name is None or self.calories is None):
            raise ValueError("Give a food, or a name and its calories")
        return self


class EntryUpdate(BaseModel):
    date: dt.date | None = None
    meal: Meal | None = None
    # Changing only the servings scales the numbers.
    servings: Servings | None = None
    name: Name | None = None
    calories: Calories | None = None
    protein_g: Grams | None = None
    carbs_g: Grams | None = None
    fat_g: Grams | None = None
    fiber_g: Grams | None = None
    note: Annotated[str, Field(max_length=500)] | None = None


class EntryOut(BaseModel):
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)

    id: uuid.UUID
    date: dt.date
    meal: Meal
    food_id: uuid.UUID | None
    name: str
    servings: float
    calories: float
    protein_g: float | None
    carbs_g: float | None
    fat_g: float | None
    fiber_g: float | None
    note: str | None


class Totals(BaseModel):
    calories: float
    protein_g: float
    carbs_g: float
    fat_g: float
    fiber_g: float


class SupplementPart(BaseModel):
    """A supplement taken that day with nutrition in it (a protein shake, say)."""

    name: str
    amount: float
    unit: str
    calories: float
    protein_g: float


class NutritionDay(BaseModel):
    date: dt.date
    entries: int
    # From what was eaten, from supplements, and both together.
    food: Totals
    supplements: list[SupplementPart]
    total: Totals


class Targets(BaseModel):
    calories: int | None
    protein_g: float | None
    carbs_g: float | None
    fat_g: float | None


class Nutrition(BaseModel):
    days: list[NutritionDay]
    targets: Targets


def _round(value: float | None) -> float | None:
    return round(value, 1) if value is not None else None


def _entry_out(entry: FoodEntry) -> EntryOut:
    return EntryOut(
        id=entry.id,
        date=entry.local_date,
        meal=entry.meal,
        food_id=entry.food_id,
        name=entry.name,
        servings=entry.servings,
        note=entry.note,
        **{name: getattr(entry, name) for name in NUTRIENTS},
    )


# --- Foods ------------------------------------------------------------------------------------


@router.get("/foods")
def list_foods(
    user: CurrentUser,
    db: DbSession,
    q: Annotated[str | None, Query(max_length=100, description="Part of a name or brand")] = None,
    archived: bool = False,
) -> list[FoodOut]:
    """Foods by name; archived ones only when asked for."""
    query = select(Food).where(Food.user_id == user.id)
    if not archived:
        query = query.where(Food.archived.is_(False))
    if q and q.strip():
        pattern = f"%{q.strip()}%"
        query = query.where(or_(Food.name.ilike(pattern), Food.brand.ilike(pattern)))
    foods = db.scalars(query.order_by(func.lower(Food.name)).limit(200))
    return [FoodOut.model_validate(f) for f in foods]


@router.get("/foods/recent")
def recent_foods(user: CurrentUser, db: DbSession) -> list[RecentFood]:
    """The foods logged in the last 60 days, the most often logged first, for logging again."""
    since = _today(db, user) - dt.timedelta(days=RECENT_DAYS)
    rows = db.execute(
        select(FoodEntry, Food)
        .join(Food, Food.id == FoodEntry.food_id)
        .where(
            FoodEntry.user_id == user.id,
            FoodEntry.local_date >= since,
            Food.archived.is_(False),
        )
        .order_by(FoodEntry.local_date, FoodEntry.created_at)
    ).all()
    counts: dict[uuid.UUID, int] = defaultdict(int)
    last: dict[uuid.UUID, tuple[FoodEntry, Food]] = {}
    for entry, food in rows:
        counts[food.id] += 1
        last[food.id] = (entry, food)
    ordered = sorted(last, key=lambda f: (counts[f], last[f][0].local_date), reverse=True)
    return [
        RecentFood(
            food=FoodOut.model_validate(last[f][1]),
            times=counts[f],
            servings=last[f][0].servings,
            meal=last[f][0].meal,
        )
        for f in ordered[:20]
    ]


@router.post("/foods", status_code=status.HTTP_201_CREATED)
def create_food(body: FoodIn, user: CurrentUser, db: DbSession) -> FoodOut:
    food = Food(user_id=user.id, **{**body.model_dump(), "name": body.name.strip()})
    db.add(food)
    db.commit()
    return FoodOut.model_validate(food)


@router.patch("/foods/{food_id}")
def update_food(food_id: uuid.UUID, body: FoodUpdate, user: CurrentUser, db: DbSession) -> FoodOut:
    """What was already logged keeps its numbers."""
    food = get_owned(db, Food, food_id, user)
    required = frozenset({"name", "serving", "calories", "archived"})
    for name, value in changed_fields(body, required=required).items():
        setattr(food, name, value.strip() if name == "name" else value)
    db.commit()
    return FoodOut.model_validate(food)


@router.delete("/foods/{food_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_food(food_id: uuid.UUID, user: CurrentUser, db: DbSession) -> None:
    """What was logged with it stays, with its numbers."""
    db.delete(get_owned(db, Food, food_id, user))
    db.commit()


# --- What was eaten ---------------------------------------------------------------------------


@router.get("/food-entries")
def list_entries(
    user: CurrentUser,
    db: DbSession,
    start: Annotated[dt.date | None, Query()] = None,
    end: Annotated[dt.date | None, Query()] = None,
) -> list[EntryOut]:
    """By day and meal, in the order logged. By default today."""
    today = _today(db, user)
    start, end = start or end or today, end or start or today
    entries = db.scalars(
        select(FoodEntry)
        .where(FoodEntry.user_id == user.id, FoodEntry.local_date.between(start, end))
        .order_by(FoodEntry.local_date, FoodEntry.created_at, FoodEntry.id)
    ).all()
    return sorted(
        (_entry_out(e) for e in entries), key=lambda e: (e.date, MEALS.index(e.meal))
    )  # stable: the order logged within a meal


@router.post("/food-entries", status_code=status.HTTP_201_CREATED)
def create_entry(body: EntryIn, user: CurrentUser, db: DbSession) -> EntryOut:
    if body.id is not None and (existing := db.get(FoodEntry, body.id)) is not None:
        if existing.user_id != user.id:
            raise HTTPException(status.HTTP_409_CONFLICT, detail="Id already in use")
        return _entry_out(existing)  # a retried request
    values: dict = {}
    if body.food_id is not None:
        food = get_owned(db, Food, body.food_id, user)
        values = {
            "name": food.name if not food.brand else f"{food.name} ({food.brand})",
            **{
                n: _round(getattr(food, n) * body.servings)
                if getattr(food, n) is not None
                else None
                for n in NUTRIENTS
            },
        }
    # Numbers given with a food override its own (a corrected label, say).
    for name in ("name", *NUTRIENTS):
        if getattr(body, name) is not None:
            values[name] = getattr(body, name)
    entry = FoodEntry(
        **({"id": body.id} if body.id else {}),
        user_id=user.id,
        local_date=body.date,
        meal=body.meal,
        food_id=body.food_id,
        servings=body.servings,
        note=body.note,
        **values,
    )
    db.add(entry)
    db.commit()
    return _entry_out(entry)


@router.patch("/food-entries/{entry_id}")
def update_entry(
    entry_id: uuid.UUID, body: EntryUpdate, user: CurrentUser, db: DbSession
) -> EntryOut:
    entry = get_owned(db, FoodEntry, entry_id, user)
    updates = changed_fields(
        body, required=frozenset({"date", "meal", "servings", "name", "calories"})
    )
    if "servings" in updates:
        # The numbers follow the servings, unless new ones are given too.
        factor = updates["servings"] / entry.servings
        for name in NUTRIENTS:
            if name not in updates and getattr(entry, name) is not None:
                setattr(entry, name, _round(getattr(entry, name) * factor))
    for name, value in updates.items():
        setattr(entry, "local_date" if name == "date" else name, value)
    db.commit()
    return _entry_out(entry)


@router.delete("/food-entries/{entry_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_entry(entry_id: uuid.UUID, user: CurrentUser, db: DbSession) -> None:
    db.delete(get_owned(db, FoodEntry, entry_id, user))
    db.commit()


# --- Totals ------------------------------------------------------------------------------------


def _totals(rows: list[dict[str, float | None]]) -> Totals:
    return Totals(**{name: round(sum(r.get(name) or 0 for r in rows), 1) for name in NUTRIENTS})


@router.get("/nutrition")
def nutrition(
    user: CurrentUser,
    db: DbSession,
    start: Annotated[dt.date | None, Query()] = None,
    end: Annotated[dt.date | None, Query()] = None,
) -> Nutrition:
    """Totals for each day (by default today), with the targets from the profile. Supplements
    with nutrition per dose count too, in proportion to the amount taken."""
    today = _today(db, user)
    start, end = start or end or today, end or start or today
    if (end - start).days > 400:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, detail="At most 400 days")
    eaten: dict[dt.date, list[FoodEntry]] = defaultdict(list)
    for entry in db.scalars(
        select(FoodEntry).where(
            FoodEntry.user_id == user.id, FoodEntry.local_date.between(start, end)
        )
    ):
        eaten[entry.local_date].append(entry)
    taken: dict[dt.date, list[SupplementPart]] = defaultdict(list)
    for intake in db.scalars(
        select(SupplementIntake).where(
            SupplementIntake.user_id == user.id, SupplementIntake.local_date.between(start, end)
        )
    ):
        supplement = intake.supplement
        if not (supplement.calories or supplement.protein_g) or not supplement.dose:
            continue
        doses = intake.amount / supplement.dose
        taken[intake.local_date].append(
            SupplementPart(
                name=supplement.name,
                amount=intake.amount,
                unit=supplement.unit,
                calories=round((supplement.calories or 0) * doses, 1),
                protein_g=round((supplement.protein_g or 0) * doses, 1),
            )
        )
    days = []
    day = start
    while day <= end:
        food_rows = [{n: getattr(e, n) for n in NUTRIENTS} for e in eaten[day]]
        supplement_rows = [{"calories": s.calories, "protein_g": s.protein_g} for s in taken[day]]
        days.append(
            NutritionDay(
                date=day,
                entries=len(food_rows),
                food=_totals(food_rows),
                supplements=taken[day],
                total=_totals(food_rows + supplement_rows),
            )
        )
        day += dt.timedelta(days=1)
    profile = get_profile(db, user)
    return Nutrition(
        days=days,
        targets=Targets(
            calories=profile.calorie_target,
            protein_g=profile.protein_target_g,
            carbs_g=profile.carbs_target_g,
            fat_g=profile.fat_target_g,
        ),
    )
