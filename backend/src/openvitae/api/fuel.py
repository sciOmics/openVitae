"""The fuel library."""

import uuid
from typing import Annotated, Literal

from fastapi import APIRouter, status
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import func, select

from openvitae.api.activities import Notes
from openvitae.api.common import changed_fields, get_owned
from openvitae.api.deps import CurrentUser, DbSession
from openvitae.models import FuelProduct

router = APIRouter(prefix="/fuel", tags=["fuel"])

FuelCategory = Literal["gel", "chew", "bar", "drink_mix", "real_food", "other"]
Name = Annotated[str, Field(min_length=1, max_length=200)]
Short = Annotated[str, Field(min_length=1, max_length=100)]
# Per serving; the limits catch unit mix-ups (grams typed as milligrams).
Grams = Annotated[float, Field(ge=0, le=500)]
Milligrams = Annotated[float, Field(ge=0, le=10_000)]
Calories = Annotated[float, Field(ge=0, le=5_000)]
Rating = Annotated[int, Field(ge=1, le=5)]


class FuelIn(BaseModel):
    """A product, with what one serving contains."""

    category: FuelCategory = "gel"
    brand: Short | None = None
    name: Name
    flavor: Short | None = None
    serving: Short | None = Field(default=None, description='e.g. "1 gel" or "1 scoop in 500 ml"')
    carbs_g: Grams | None = None
    sodium_mg: Milligrams | None = None
    caffeine_mg: Milligrams | None = None
    calories: Calories | None = None
    rating: Rating | None = None
    buy_again: bool | None = None
    notes: Notes | None = None
    archived: bool = False


class FuelUpdate(BaseModel):
    category: FuelCategory | None = None
    brand: Short | None = None
    name: Name | None = None
    flavor: Short | None = None
    serving: Short | None = None
    carbs_g: Grams | None = None
    sodium_mg: Milligrams | None = None
    caffeine_mg: Milligrams | None = None
    calories: Calories | None = None
    rating: Rating | None = None
    buy_again: bool | None = None
    notes: Notes | None = None
    archived: bool | None = None


class FuelOut(FuelIn):
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)

    id: uuid.UUID


def _out(product: FuelProduct) -> FuelOut:
    return FuelOut(id=product.id, **{name: getattr(product, name) for name in FuelIn.model_fields})


@router.get("")
def list_fuel(user: CurrentUser, db: DbSession) -> list[FuelOut]:
    """By category, then brand and name."""
    products = db.scalars(
        select(FuelProduct)
        .where(FuelProduct.user_id == user.id)
        .order_by(
            FuelProduct.category,
            func.lower(func.coalesce(FuelProduct.brand, "")),
            func.lower(FuelProduct.name),
        )
    )
    return [_out(p) for p in products]


@router.post("", status_code=status.HTTP_201_CREATED)
def create_fuel(body: FuelIn, user: CurrentUser, db: DbSession) -> FuelOut:
    product = FuelProduct(user_id=user.id, **body.model_dump())
    db.add(product)
    db.commit()
    return _out(product)


@router.patch("/{product_id}")
def update_fuel(
    product_id: uuid.UUID, body: FuelUpdate, user: CurrentUser, db: DbSession
) -> FuelOut:
    product = get_owned(db, FuelProduct, product_id, user)
    updates = changed_fields(body, required=frozenset({"category", "name", "archived"}))
    for name, value in updates.items():
        setattr(product, name, value)
    db.commit()
    return _out(product)


@router.delete("/{product_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_fuel(product_id: uuid.UUID, user: CurrentUser, db: DbSession) -> None:
    db.delete(get_owned(db, FuelProduct, product_id, user))
    db.commit()
