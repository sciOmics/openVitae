"""Activity types and metrics: the built-in ones, and users' own."""

from typing import Annotated, Literal

from fastapi import APIRouter, HTTPException, status
from pydantic import BaseModel, Field, model_validator
from sqlalchemy import func, select

from openvitae.api.common import changed_fields
from openvitae.api.deps import CurrentUser, DbSession, UserCatalog
from openvitae.api.measurements import MetricOut
from openvitae.catalog import (
    Category,
    activity_types,
    custom_key,
    metrics,
    remember_user_metric,
    remember_user_type,
)
from openvitae.models import (
    Activity,
    CustomActivityType,
    CustomMetric,
    Gear,
    Goal,
    Measurement,
    Milestone,
    PlannedWorkout,
    ScheduleSlot,
    User,
    WorkoutTemplate,
)
from openvitae.services.catalog import as_activity_type, as_metric

router = APIRouter(tags=["catalog"], dependencies=[UserCatalog])

Name = Annotated[str, Field(min_length=1, max_length=100)]
MetricCategory = Literal["body", "heart", "sleep", "other"]
Better = Literal["up", "down", "none"]
Limit = Annotated[float, Field(ge=-1_000_000, le=1_000_000)]


def _conflict(message: str) -> HTTPException:
    return HTTPException(status.HTTP_409_CONFLICT, detail=message)


# --- Activity types ------------------------------------------------------------------------------


class ActivityTypeOut(BaseModel):
    key: str
    name: str
    category: Category
    has_distance: bool
    # A user's own type (the others are built in), and whether it's hidden from pickers.
    custom: bool
    archived: bool


class ActivityTypeIn(BaseModel):
    name: Name
    category: Category = "other"
    has_distance: bool = False


class ActivityTypeUpdate(BaseModel):
    name: Name | None = None
    category: Category | None = None
    has_distance: bool | None = None
    archived: bool | None = None


def _own_type(db: DbSession, user: User, key: str) -> CustomActivityType:
    row = db.scalar(
        select(CustomActivityType).where(
            CustomActivityType.user_id == user.id, CustomActivityType.key == key
        )
    )
    if row is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Not one of your own types")
    return row


def _type_uses(db: DbSession, user: User, key: str) -> int:
    counted = [
        (Activity, Activity.type),
        (PlannedWorkout, PlannedWorkout.type),
        (ScheduleSlot, ScheduleSlot.type),
        (Milestone, Milestone.activity_type),
        (WorkoutTemplate, WorkoutTemplate.activity_type),
    ]
    uses = sum(
        db.scalar(
            select(func.count()).select_from(model).where(model.user_id == user.id, column == key)
        )
        or 0
        for model, column in counted
    )
    gear = db.scalars(select(Gear).where(Gear.user_id == user.id))
    return uses + sum(key in g.default_for for g in gear)


@router.get("/activity-types")
def list_activity_types() -> list[ActivityTypeOut]:
    """The built-in types, then your own."""
    return [ActivityTypeOut(**vars(t)) for t in activity_types().values()]


@router.post("/activity-types", status_code=status.HTTP_201_CREATED)
def create_activity_type(body: ActivityTypeIn, user: CurrentUser, db: DbSession) -> ActivityTypeOut:
    key = custom_key(body.name)
    if key in activity_types():
        raise _conflict("You already have a type with that name")
    row = CustomActivityType(user_id=user.id, key=key, **body.model_dump())
    db.add(row)
    db.commit()
    remember_user_type(as_activity_type(row))
    return ActivityTypeOut(**vars(as_activity_type(row)))


@router.patch("/activity-types/{key}")
def update_activity_type(
    key: str, body: ActivityTypeUpdate, user: CurrentUser, db: DbSession
) -> ActivityTypeOut:
    """Renaming keeps the type's key, so what was logged with it stays with it."""
    row = _own_type(db, user, key)
    updates = changed_fields(body, required=frozenset(ActivityTypeUpdate.model_fields))
    for name, value in updates.items():
        setattr(row, name, value)
    db.commit()
    return ActivityTypeOut(**vars(as_activity_type(row)))


@router.delete("/activity-types/{key}", status_code=status.HTTP_204_NO_CONTENT)
def delete_activity_type(key: str, user: CurrentUser, db: DbSession) -> None:
    row = _own_type(db, user, key)
    if uses := _type_uses(db, user, key):
        raise _conflict(f"It's used in {uses} places; archive it instead")
    db.delete(row)
    db.commit()


# --- Metrics -------------------------------------------------------------------------------------


class MetricIn(BaseModel):
    """A measurement of your own. Readings outside min_value to max_value are refused."""

    name: Name
    unit: Annotated[str, Field(min_length=1, max_length=20)]
    category: MetricCategory = "other"
    better: Better = Field(default="none", description="Which way is good, for colouring changes")
    decimals: Annotated[int, Field(ge=0, le=3)] = 1
    min_value: Limit
    max_value: Limit

    @model_validator(mode="after")
    def _a_range(self) -> "MetricIn":
        if self.min_value >= self.max_value:
            raise ValueError("The lowest value must be below the highest")
        return self


class MetricUpdate(BaseModel):
    name: Name | None = None
    unit: Annotated[str, Field(min_length=1, max_length=20)] | None = None
    category: MetricCategory | None = None
    better: Better | None = None
    decimals: Annotated[int, Field(ge=0, le=3)] | None = None
    min_value: Limit | None = None
    max_value: Limit | None = None
    archived: bool | None = None


def _own_metric(db: DbSession, user: User, key: str) -> CustomMetric:
    row = db.scalar(
        select(CustomMetric).where(CustomMetric.user_id == user.id, CustomMetric.key == key)
    )
    if row is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Not one of your own metrics")
    return row


@router.get("/metrics")
def list_metrics() -> list[MetricOut]:
    """The built-in metrics, then your own."""
    return [MetricOut(**vars(m)) for m in metrics().values()]


@router.post("/metrics", status_code=status.HTTP_201_CREATED)
def create_metric(body: MetricIn, user: CurrentUser, db: DbSession) -> MetricOut:
    key = custom_key(body.name)
    if key in metrics():
        raise _conflict("You already have a metric with that name")
    row = CustomMetric(user_id=user.id, key=key, **body.model_dump())
    db.add(row)
    db.commit()
    remember_user_metric(as_metric(row))
    return MetricOut(**vars(as_metric(row)))


@router.patch("/metrics/{key}")
def update_metric(key: str, body: MetricUpdate, user: CurrentUser, db: DbSession) -> MetricOut:
    row = _own_metric(db, user, key)
    updates = changed_fields(body, required=frozenset(MetricUpdate.model_fields))
    for name, value in updates.items():
        setattr(row, name, value)
    if row.min_value >= row.max_value:
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="The lowest value must be below the highest",
        )
    # Readings outside the range would be refused by an import of your own export.
    outside = db.scalar(
        select(func.count()).where(
            Measurement.user_id == user.id,
            Measurement.metric == key,
            (Measurement.value < row.min_value) | (Measurement.value > row.max_value),
        )
    )
    if outside:
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=(
                f"{outside} reading{'s are' if outside > 1 else ' is'} outside "
                f"{row.min_value:g} to {row.max_value:g} {row.unit}: change "
                f"{'them' if outside > 1 else 'it'} first, or keep the range wider"
            ),
        )
    db.commit()
    return MetricOut(**vars(as_metric(row)))


@router.delete("/metrics/{key}", status_code=status.HTTP_204_NO_CONTENT)
def delete_metric(key: str, user: CurrentUser, db: DbSession) -> None:
    row = _own_metric(db, user, key)
    readings = db.scalar(
        select(func.count()).where(Measurement.user_id == user.id, Measurement.metric == key)
    )
    goals = db.scalar(select(func.count()).where(Goal.user_id == user.id, Goal.metric == key))
    if readings or goals:
        raise _conflict(f"It has {readings} readings and {goals} goals; archive it instead")
    db.delete(row)
    db.commit()
