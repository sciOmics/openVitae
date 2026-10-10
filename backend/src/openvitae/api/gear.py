"""Shoes and other equipment, with distance derived from the activities that used them."""

import datetime as dt
import uuid
from typing import Annotated, Literal

from fastapi import APIRouter, HTTPException, status
from pydantic import AfterValidator, BaseModel, ConfigDict, Field
from sqlalchemy import func, select, update
from sqlalchemy.orm import Session

from openvitae.api.common import changed_fields, get_owned
from openvitae.api.deps import CurrentUser, DbSession, UserCatalog
from openvitae.catalog import activity_types
from openvitae.models import Activity, Gear, User

router = APIRouter(prefix="/gear", tags=["gear"], dependencies=[UserCatalog])

GearKind = Literal["shoes", "bike", "other"]
Name = Annotated[str, Field(min_length=1, max_length=100)]
OptionalText = Annotated[str, Field(max_length=100)]
Distance = Annotated[float, Field(ge=0, le=1_000_000_000)]


def _check_types(keys: list[str]) -> list[str]:
    known = activity_types()
    unknown = [key for key in keys if key not in known]
    if unknown:
        raise ValueError(f"Unknown activity types: {', '.join(unknown)}")
    return list(dict.fromkeys(keys))  # drop duplicates, keep order


def _clean_names(names: list[str]) -> list[str]:
    return list(dict.fromkeys(name.strip() for name in names if name.strip()))


ActivityTypes = Annotated[list[str], AfterValidator(_check_types)]
Aliases = Annotated[list[Annotated[str, Field(max_length=100)]], AfterValidator(_clean_names)]


class GearIn(BaseModel):
    kind: GearKind = "shoes"
    name: Name
    brand: OptionalText | None = None
    model: OptionalText | None = None
    started_on: dt.date | None = None
    retired_on: dt.date | None = None
    initial_distance_m: Distance = 0
    retire_at_m: Distance | None = None
    default_for: ActivityTypes = Field(default_factory=list)
    aliases: Aliases = Field(default_factory=list)
    notes: Annotated[str, Field(max_length=2000)] | None = None


class GearUpdate(BaseModel):
    kind: GearKind | None = None
    name: Name | None = None
    brand: OptionalText | None = None
    model: OptionalText | None = None
    started_on: dt.date | None = None
    retired_on: dt.date | None = None
    initial_distance_m: Distance | None = None
    retire_at_m: Distance | None = None
    default_for: ActivityTypes | None = None
    aliases: Aliases | None = None
    notes: Annotated[str, Field(max_length=2000)] | None = None


class GearOut(GearIn):
    # Every field is always present in responses, defaults included.
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)

    id: uuid.UUID
    # Derived from activities: starting distance plus everything logged with this gear.
    distance_m: float
    activity_count: int
    last_used_on: dt.date | None


class MergeIn(BaseModel):
    into: uuid.UUID


REQUIRED = frozenset({"kind", "name", "initial_distance_m", "default_for", "aliases"})


def _usage(db: Session, user: User) -> dict[uuid.UUID, tuple[float, int, dt.date | None]]:
    rows = db.execute(
        select(
            Activity.gear_id,
            func.coalesce(func.sum(Activity.distance_m), 0.0),
            func.count(),
            func.max(Activity.local_date),
        )
        .where(Activity.user_id == user.id, Activity.gear_id.is_not(None))
        .group_by(Activity.gear_id)
    )
    return {gear_id: (distance, count, last) for gear_id, distance, count, last in rows}


def _out(gear: Gear, usage: tuple[float, int, dt.date | None] | None) -> GearOut:
    distance, count, last = usage or (0.0, 0, None)
    return GearOut(
        id=gear.id,
        kind=gear.kind,
        name=gear.name,
        brand=gear.brand,
        model=gear.model,
        started_on=gear.started_on,
        retired_on=gear.retired_on,
        initial_distance_m=gear.initial_distance_m,
        retire_at_m=gear.retire_at_m,
        default_for=gear.default_for,
        aliases=gear.aliases,
        notes=gear.notes,
        distance_m=gear.initial_distance_m + distance,
        activity_count=count,
        last_used_on=last,
    )


def _out_one(db: Session, user: User, gear: Gear) -> GearOut:
    return _out(gear, _usage(db, user).get(gear.id))


def _take_defaults(db: Session, user: User, gear: Gear) -> None:
    """Each activity type has at most one default: claiming it removes it from other gear."""
    if not gear.default_for:
        return
    for other in db.scalars(select(Gear).where(Gear.user_id == user.id, Gear.id != gear.id)):
        remaining = [key for key in other.default_for if key not in gear.default_for]
        if remaining != other.default_for:
            other.default_for = remaining


@router.get("")
def list_gear(user: CurrentUser, db: DbSession) -> list[GearOut]:
    """Gear in use first, then retired gear; newest first within each."""
    usage = _usage(db, user)
    gear = db.scalars(
        select(Gear)
        .where(Gear.user_id == user.id)
        .order_by(Gear.retired_on.is_not(None), Gear.started_on.desc().nulls_last(), Gear.name)
    )
    return [_out(g, usage.get(g.id)) for g in gear]


@router.post("", status_code=status.HTTP_201_CREATED)
def create_gear(body: GearIn, user: CurrentUser, db: DbSession) -> GearOut:
    gear = Gear(user_id=user.id, **body.model_dump())
    db.add(gear)
    db.flush()
    _take_defaults(db, user, gear)
    db.commit()
    return _out_one(db, user, gear)


@router.get("/{gear_id}")
def read_gear(gear_id: uuid.UUID, user: CurrentUser, db: DbSession) -> GearOut:
    return _out_one(db, user, get_owned(db, Gear, gear_id, user))


@router.patch("/{gear_id}")
def update_gear(gear_id: uuid.UUID, body: GearUpdate, user: CurrentUser, db: DbSession) -> GearOut:
    gear = get_owned(db, Gear, gear_id, user)
    for name, value in changed_fields(body, required=REQUIRED).items():
        setattr(gear, name, value)
    _take_defaults(db, user, gear)
    db.commit()
    return _out_one(db, user, gear)


@router.delete("/{gear_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_gear(gear_id: uuid.UUID, user: CurrentUser, db: DbSession) -> None:
    """Activities that used the gear are kept, without it."""
    db.delete(get_owned(db, Gear, gear_id, user))
    db.commit()


@router.post("/{gear_id}/merge")
def merge_gear(gear_id: uuid.UUID, body: MergeIn, user: CurrentUser, db: DbSession) -> GearOut:
    """Fold this gear into another (the same item entered twice). Returns the merged gear."""
    source = get_owned(db, Gear, gear_id, user)
    target = get_owned(db, Gear, body.into, user)
    if source.id == target.id:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, detail="Can't merge into itself")
    db.execute(
        update(Activity)
        .where(Activity.user_id == user.id, Activity.gear_id == source.id)
        .values(gear_id=target.id)
    )
    target.aliases = _clean_names([*target.aliases, source.name, *source.aliases])
    target.default_for = list(dict.fromkeys([*target.default_for, *source.default_for]))
    target.initial_distance_m += source.initial_distance_m
    db.delete(source)
    db.commit()
    return _out_one(db, user, target)
