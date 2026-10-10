"""Fuel taken during an activity, with its totals and how much an hour."""

import uuid
from typing import Annotated

from fastapi import APIRouter, HTTPException, status
from pydantic import BaseModel, ConfigDict, Field, model_validator
from sqlalchemy import select

from openvitae.api.common import get_owned
from openvitae.api.deps import CurrentUser, DbSession
from openvitae.api.fuel import Calories, Grams, Milligrams
from openvitae.models import Activity, FuelProduct, FuelTaken

router = APIRouter(prefix="/activities/{activity_id}/fuel", tags=["fuel"])

AMOUNTS = ("carbs_g", "sodium_mg", "caffeine_mg", "calories")
Servings = Annotated[float, Field(gt=0, le=50)]
Minute = Annotated[int, Field(ge=0, le=72 * 60, description="Minutes into the activity")]


class TakenIn(BaseModel):
    id: uuid.UUID | None = Field(
        default=None, description="Optional client-generated id; repeating a create is harmless."
    )
    # Servings of a product from the fuel library (its amounts are copied in), or without one,
    # a name and amounts.
    fuel_id: uuid.UUID | None = None
    servings: Servings = 1
    minute: Minute | None = None
    name: Annotated[str, Field(min_length=1, max_length=200)] | None = None
    carbs_g: Grams | None = None
    sodium_mg: Milligrams | None = None
    caffeine_mg: Milligrams | None = None
    calories: Calories | None = None

    @model_validator(mode="after")
    def _a_product_or_a_name(self) -> "TakenIn":
        if self.fuel_id is None and self.name is None:
            raise ValueError("Give a product from the fuel library, or a name")
        return self


class TakenOut(BaseModel):
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)

    id: uuid.UUID
    fuel_id: uuid.UUID | None
    name: str
    servings: float
    minute: int | None
    carbs_g: float | None
    sodium_mg: float | None
    caffeine_mg: float | None
    calories: float | None


class FuelAmounts(BaseModel):
    carbs_g: float
    sodium_mg: float
    caffeine_mg: float
    calories: float


class ActivityFuel(BaseModel):
    items: list[TakenOut]
    totals: FuelAmounts
    # Carbs and sodium an hour, over the activity's time, when it has one.
    carbs_g_per_hour: float | None
    sodium_mg_per_hour: float | None


def _out(item: FuelTaken) -> TakenOut:
    return TakenOut(
        id=item.id,
        fuel_id=item.fuel_id,
        name=item.name,
        servings=item.servings,
        minute=item.minute,
        **{name: getattr(item, name) for name in AMOUNTS},
    )


def product_name(product: FuelProduct) -> str:
    """ "Brand Gel · Flavor", as the fuel library shows it."""
    name = f"{product.brand} {product.name}" if product.brand else product.name
    return f"{name} · {product.flavor}" if product.flavor else name


def activity_fuel(db, activity: Activity) -> ActivityFuel:
    items = db.scalars(
        select(FuelTaken)
        .where(FuelTaken.activity_id == activity.id)
        .order_by(FuelTaken.minute.is_(None), FuelTaken.minute, FuelTaken.created_at)
    ).all()
    totals = FuelAmounts(**{n: round(sum(getattr(i, n) or 0 for i in items), 1) for n in AMOUNTS})
    hours = (activity.duration_s or activity.moving_s or 0) / 3600
    return ActivityFuel(
        items=[_out(i) for i in items],
        totals=totals,
        carbs_g_per_hour=round(totals.carbs_g / hours) if hours and items else None,
        sodium_mg_per_hour=round(totals.sodium_mg / hours) if hours and items else None,
    )


@router.get("")
def list_fuel_taken(activity_id: uuid.UUID, user: CurrentUser, db: DbSession) -> ActivityFuel:
    """What was taken, in the order taken, with the totals and how much an hour."""
    return activity_fuel(db, get_owned(db, Activity, activity_id, user))


@router.post("", status_code=status.HTTP_201_CREATED)
def add_fuel_taken(
    activity_id: uuid.UUID, body: TakenIn, user: CurrentUser, db: DbSession
) -> ActivityFuel:
    activity = get_owned(db, Activity, activity_id, user)
    if body.id is not None and (existing := db.get(FuelTaken, body.id)) is not None:
        if existing.activity_id != activity.id:
            raise HTTPException(status.HTTP_409_CONFLICT, detail="Id already in use")
        return activity_fuel(db, activity)  # a retried request
    values: dict = {}
    if body.fuel_id is not None:
        product = get_owned(db, FuelProduct, body.fuel_id, user)
        values = {
            "name": product_name(product),
            **{
                n: round(getattr(product, n) * body.servings, 1)
                for n in AMOUNTS
                if getattr(product, n) is not None
            },
        }
    # Amounts given override the product's (a half-used flask, say).
    for name in ("name", *AMOUNTS):
        if getattr(body, name) is not None:
            values[name] = getattr(body, name)
    db.add(
        FuelTaken(
            **({"id": body.id} if body.id else {}),
            activity_id=activity.id,
            fuel_id=body.fuel_id,
            servings=body.servings,
            minute=body.minute,
            **values,
        )
    )
    db.commit()
    return activity_fuel(db, activity)


@router.delete("/{item_id}")
def remove_fuel_taken(
    activity_id: uuid.UUID, item_id: uuid.UUID, user: CurrentUser, db: DbSession
) -> ActivityFuel:
    activity = get_owned(db, Activity, activity_id, user)
    item = db.get(FuelTaken, item_id)
    if item is None or item.activity_id != activity.id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Not found")
    db.delete(item)
    db.commit()
    return activity_fuel(db, activity)
