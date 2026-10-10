"""Food: foods and drinks with their nutrition, what was eaten when, and daily totals (with the
nutrition in supplements, such as protein shakes) against the targets in the profile."""

import datetime as dt
import uuid
from collections import defaultdict
from typing import Annotated, Literal

from fastapi import APIRouter, HTTPException, Path, Query, Request, status
from pydantic import BaseModel, ConfigDict, Field, ValidationError, model_validator
from sqlalchemy import func, or_, select

from openvitae.analysis import adaptive_expenditure, exponential_trend, slope_per_day
from openvitae.api.common import changed_fields, get_owned
from openvitae.api.deps import AppSettings, CurrentUser, DbSession
from openvitae.api.measurements import _day_position
from openvitae.api.planning import _today
from openvitae.api.profile import get_profile
from openvitae.models import Activity, Food, FoodEntry, FuelTaken, Measurement, SupplementIntake
from openvitae.services.food_lookup import LookupFailed, look_up, search_usda
from openvitae.services.recipes import RecipeProblem, follow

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
    # Typed in, found in Open Food Facts by its barcode, or in USDA FoodData Central.
    source: Literal["manual", "openfoodfacts", "usda"] = "manual"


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
    # For a recipe, how many servings it makes (see /recipes).
    makes: float | None = None


class BarcodeResult(BaseModel):
    # One of your foods with that barcode; or else what Open Food Facts knows, to confirm.
    food: FoodOut | None
    found: FoodIn | None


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


class FuelPart(BaseModel):
    """Fuel taken during an activity that day (a gel on a long run, say)."""

    name: str
    servings: float
    calories: float
    carbs_g: float


class NutritionDay(BaseModel):
    date: dt.date
    entries: int
    # From what was eaten, from supplements, from fuel during activities, and all together.
    food: Totals
    supplements: list[SupplementPart]
    fuel: list[FuelPart]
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


@router.get("/foods/barcode/{barcode}")
def food_by_barcode(
    barcode: Annotated[str, Path(pattern=r"^\d{6,14}$")],
    request: Request,
    user: CurrentUser,
    db: DbSession,
    settings: AppSettings,
) -> BarcodeResult:
    """One of your foods with this barcode, or else the product as Open Food Facts knows it, to
    confirm and save as a new food. Only the barcode is sent there."""
    mine = db.scalar(
        select(Food)
        .where(Food.user_id == user.id, Food.barcode == barcode, Food.archived.is_(False))
        .limit(1)
    )
    if mine is not None:
        return BarcodeResult(food=FoodOut.model_validate(mine), found=None)
    try:
        found = look_up(settings.food_lookup_url, barcode, request.app.state.food_lookup_get)
    except LookupFailed as error:
        raise HTTPException(status.HTTP_502_BAD_GATEWAY, detail=str(error)) from None
    try:
        food = FoodIn.model_validate(found) if found else None
    except ValidationError:
        food = None
    if food is None:
        raise HTTPException(
            status.HTTP_404_NOT_FOUND, detail="Open Food Facts doesn't know that barcode"
        )
    return BarcodeResult(food=None, found=food)


@router.get("/foods/search-usda")
def search_usda_foods(
    q: Annotated[str, Query(min_length=2, max_length=100)],
    request: Request,
    user: CurrentUser,
    settings: AppSettings,
) -> list[FoodIn]:
    """Generic foods (fruit, rice, chicken breast…) in USDA FoodData Central, per 100 g, to
    confirm and save as new foods. Only the search is sent there."""
    try:
        found = search_usda(
            settings.usda_url, settings.usda_api_key, q.strip(), request.app.state.food_lookup_get
        )
    except LookupFailed as error:
        raise HTTPException(status.HTTP_502_BAD_GATEWAY, detail=str(error)) from None
    foods = []
    for item in found:
        try:
            foods.append(FoodIn.model_validate(item))
        except ValidationError:
            continue
    return foods


@router.post("/foods", status_code=status.HTTP_201_CREATED)
def create_food(body: FoodIn, user: CurrentUser, db: DbSession) -> FoodOut:
    food = Food(user_id=user.id, **{**body.model_dump(), "name": body.name.strip()})
    db.add(food)
    db.commit()
    return FoodOut.model_validate(food)


@router.patch("/foods/{food_id}")
def update_food(food_id: uuid.UUID, body: FoodUpdate, user: CurrentUser, db: DbSession) -> FoodOut:
    """What was already logged keeps its numbers; recipes with the food in them follow it."""
    food = get_owned(db, Food, food_id, user)
    required = frozenset({"name", "serving", "calories", "archived"})
    changes = changed_fields(body, required=required)
    if food.makes is not None and changes.keys() & set(NUTRIENTS):
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="A recipe's numbers add up from its ingredients",
        )
    for name, value in changes.items():
        setattr(food, name, value.strip() if name == "name" else value)
    try:
        follow(db, food)
    except RecipeProblem as problem:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, detail=str(problem)) from None
    db.commit()
    return FoodOut.model_validate(food)


@router.delete("/foods/{food_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_food(food_id: uuid.UUID, user: CurrentUser, db: DbSession) -> None:
    """What was logged with it stays, with its numbers, and so do recipes with it in them."""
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
    with nutrition per dose count too, in proportion to the amount taken, and so does fuel
    taken during the day's activities."""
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
    fueled: dict[dt.date, list[FuelPart]] = defaultdict(list)
    for item, day in db.execute(
        select(FuelTaken, Activity.local_date)
        .join(Activity, Activity.id == FuelTaken.activity_id)
        .where(Activity.user_id == user.id, Activity.local_date.between(start, end))
        .order_by(Activity.start_at, FuelTaken.minute)
    ).all():
        if item.calories or item.carbs_g:
            fueled[day].append(
                FuelPart(
                    name=item.name,
                    servings=item.servings,
                    calories=item.calories or 0,
                    carbs_g=item.carbs_g or 0,
                )
            )
    days = []
    day = start
    while day <= end:
        food_rows = [{n: getattr(e, n) for n in NUTRIENTS} for e in eaten[day]]
        supplement_rows = [{"calories": s.calories, "protein_g": s.protein_g} for s in taken[day]]
        fuel_rows = [{"calories": f.calories, "carbs_g": f.carbs_g} for f in fueled[day]]
        days.append(
            NutritionDay(
                date=day,
                entries=len(food_rows),
                food=_totals(food_rows),
                supplements=taken[day],
                fuel=fueled[day],
                total=_totals(food_rows + supplement_rows + fuel_rows),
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


# --- Energy balance ---------------------------------------------------------------------------

# The estimate of what's burned looks back four weeks, and needs most days logged and a few
# weigh-ins to go on.
ESTIMATE_DAYS = 28
MIN_LOGGED_DAYS = 21
MIN_WEIGH_INS = 4


class EnergyDay(BaseModel):
    date: dt.date
    # What was eaten (supplements included); none on days nothing was logged.
    intake: float | None
    # The watch's estimate of all the energy used, resting included, when it has one.
    burned: float | None
    # Body weight, smoothed (kg), on days with a reading.
    weight_trend: float | None


class EnergyEstimate(BaseModel):
    """What's actually burned a day, worked out from what was eaten and how the weight moved
    over the last four weeks."""

    first: dt.date
    last: dt.date
    burned: float
    logged_days: int
    # Averages over the days logged, and the weight's change over the four weeks (kg).
    intake: float
    weight_change_kg: float
    # The watch's average over the same days, to compare.
    watch: float | None


class EnergyBalance(BaseModel):
    days: list[EnergyDay]
    estimate: EnergyEstimate | None
    # Why there's no estimate yet.
    missing: str | None


@router.get("/nutrition/energy")
def energy_balance(
    user: CurrentUser,
    db: DbSession,
    start: Annotated[dt.date | None, Query()] = None,
    end: Annotated[dt.date | None, Query()] = None,
) -> EnergyBalance:
    """Each day's intake, the watch's estimate of energy burned and the weight trend, with an
    estimate of what's actually burned from the last four weeks. By default the eight weeks up
    to yesterday: today isn't over."""
    yesterday = _today(db, user) - dt.timedelta(days=1)
    end = min(end or yesterday, yesterday)
    start = start or end - dt.timedelta(days=55)
    if start > end:
        start = end
    eaten = {
        day.date: day.total.calories if day.entries else None
        for day in nutrition(user, db, start=start, end=end).days
    }
    burned: dict[dt.date, list[float]] = defaultdict(list)
    for reading in db.scalars(
        select(Measurement).where(
            Measurement.user_id == user.id,
            Measurement.metric == "energy_out",
            Measurement.local_date.between(start, end),
        )
    ):
        burned[reading.local_date].append(reading.value)
    readings = sorted(
        db.scalars(
            select(Measurement).where(
                Measurement.user_id == user.id,
                Measurement.metric == "body_weight",
                Measurement.local_date <= end,
                # Earlier readings settle the trend before the range starts.
                Measurement.local_date >= start - dt.timedelta(days=60),
            )
        ),
        key=_day_position,
    )
    positions = [_day_position(m) for m in readings]
    trend = exponential_trend(positions, [m.value for m in readings]) if readings else []
    trend_on = {m.local_date: value for m, value in zip(readings, trend, strict=True)}
    days = [
        EnergyDay(
            date=day,
            intake=eaten.get(day),
            burned=round(sum(burned[day]) / len(burned[day])) if burned[day] else None,
            weight_trend=round(trend_on[day], 2) if day in trend_on else None,
        )
        for day in (start + dt.timedelta(days=n) for n in range((end - start).days + 1))
    ]

    first = end - dt.timedelta(days=ESTIMATE_DAYS - 1)
    window = [d for d in days if d.date >= first]
    logged = [d.intake for d in window if d.intake is not None]
    weigh_ins = [
        (p, m.value) for p, m in zip(positions, readings, strict=True) if m.local_date >= first
    ]
    missing = None
    if len(logged) < MIN_LOGGED_DAYS:
        missing = (
            f"Log what you eat on at least {MIN_LOGGED_DAYS} of the last {ESTIMATE_DAYS} days "
            f"({len(logged)} so far)."
        )
    elif len({int(p) for p, _ in weigh_ins}) < MIN_WEIGH_INS:
        missing = f"Weigh in on at least {MIN_WEIGH_INS} days in the last {ESTIMATE_DAYS}."
    estimate = None
    if missing is None:
        slope = slope_per_day([p for p, _ in weigh_ins], [v for _, v in weigh_ins]) or 0.0
        intake = sum(logged) / len(logged)
        watched = [d.burned for d in window if d.burned is not None]
        estimate = EnergyEstimate(
            first=first,
            last=end,
            burned=round(adaptive_expenditure(intake, slope)),
            logged_days=len(logged),
            intake=round(intake),
            weight_change_kg=round(slope * ESTIMATE_DAYS, 2),
            watch=round(sum(watched) / len(watched)) if watched else None,
        )
    return EnergyBalance(days=days, estimate=estimate, missing=missing)
