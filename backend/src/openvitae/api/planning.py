"""Races, training plans and planned workouts."""

import datetime as dt
import uuid
from typing import Annotated, Literal
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Body, HTTPException, Query, status
from pydantic import AfterValidator, BaseModel, ConfigDict, Field, model_validator
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from openvitae.api.activities import ActivityTypeKey, Metres, Notes, Seconds, Title
from openvitae.api.common import changed_fields, get_owned
from openvitae.api.deps import CurrentUser, DbSession, UserCatalog
from openvitae.api.profile import get_profile
from openvitae.ids import uuid7
from openvitae.models import (
    Activity,
    FuelProduct,
    PlannedWorkout,
    Race,
    ScheduleSlot,
    TrainingPlan,
    User,
    WorkoutTemplate,
)
from openvitae.services.planning import Status, link_planned, status_of

router = APIRouter(tags=["planning"], dependencies=[UserCatalog])

RaceKind = Literal["road", "trail", "ultra", "track", "other"]
RaceStatus = Literal["interested", "registered", "completed", "did_not_start", "did_not_finish"]
TimeOfDay = Literal["morning", "evening", "any"]
Name = Annotated[str, Field(min_length=1, max_length=200)]
RotationGroup = Annotated[str, Field(min_length=1, max_length=100)]
Weekday = Annotated[int, Field(ge=0, le=6, description="0 = Monday … 6 = Sunday")]
Url = Annotated[str, Field(max_length=500)]
BlockWeeks = Annotated[
    int, Field(ge=2, le=40, description="The build-up's weeks, race week included")
]


def _clean_tags(tags: list[str]) -> list[str]:
    return list(dict.fromkeys(tag.strip() for tag in tags if tag.strip()))


Tags = Annotated[
    list[Annotated[str, Field(max_length=40)]],
    Field(max_length=20),
    AfterValidator(_clean_tags),
]


def _today(db: Session, user: User) -> dt.date:
    return dt.datetime.now(ZoneInfo(get_profile(db, user).timezone)).date()


def _check_owned(db: Session, user: User, model: type, record_id: uuid.UUID | None, what: str):
    if record_id is None:
        return
    record = db.get(model, record_id)
    if record is None or record.user_id != user.id:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, detail=f"Unknown {what}")


def _check_products(db: Session, user: User, plan: "FuelPlan | None") -> None:
    if plan is None:
        return
    owned = db.scalars(
        select(FuelProduct.id).where(
            FuelProduct.id.in_(plan.products), FuelProduct.user_id == user.id
        )
    )
    if set(owned) != set(plan.products):
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, detail="Unknown fuel product")


# --- Races -------------------------------------------------------------------------------------


class FuelPlan(BaseModel):
    """How race-day fueling is planned: products from the fuel library, taken in turn, at a
    rate of carbs an hour from a first minute, keeping caffeine under a cap. The schedule is
    worked out from these and the products as they are now."""

    products: Annotated[list[uuid.UUID], Field(min_length=1, max_length=8)]
    carbs_per_hour: Annotated[int, Field(ge=20, le=150)] = 60
    first_minute: Annotated[int, Field(ge=0, le=180)] = 30
    caffeine_cap_mg: Annotated[int, Field(ge=0, le=1000)] | None = None
    # How long the race should take, when it isn't the goal time.
    expected_s: Seconds | None = None


class RaceIn(BaseModel):
    name: Name
    date: dt.date
    distance_m: Metres | None = None
    kind: RaceKind = "road"
    location: Annotated[str, Field(max_length=200)] | None = None
    url: Url | None = None
    status: RaceStatus = "interested"
    goal_time_s: Seconds | None = None
    result_time_s: Seconds | None = None
    activity_id: uuid.UUID | None = None
    notes: Notes | None = None
    fuel_plan: FuelPlan | None = None
    block_weeks: BlockWeeks | None = None


class RaceUpdate(BaseModel):
    name: Name | None = None
    date: dt.date | None = None
    distance_m: Metres | None = None
    kind: RaceKind | None = None
    location: Annotated[str, Field(max_length=200)] | None = None
    url: Url | None = None
    status: RaceStatus | None = None
    goal_time_s: Seconds | None = None
    result_time_s: Seconds | None = None
    activity_id: uuid.UUID | None = None
    notes: Notes | None = None
    fuel_plan: FuelPlan | None = None
    block_weeks: BlockWeeks | None = None


class RaceOut(RaceIn):
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)

    id: uuid.UUID
    # Days from today to race day (negative once it's past).
    days_until: int


def _plan(plan: FuelPlan | None) -> dict | None:
    """As stored: JSON, with the product ids as text."""
    return plan.model_dump(mode="json") if plan else None


def _race_out(race: Race, today: dt.date) -> RaceOut:
    return RaceOut(
        id=race.id,
        days_until=(race.date - today).days,
        **{name: getattr(race, name) for name in RaceIn.model_fields},
    )


@router.get("/races")
def list_races(user: CurrentUser, db: DbSession) -> list[RaceOut]:
    """In date order."""
    today = _today(db, user)
    races = db.scalars(select(Race).where(Race.user_id == user.id).order_by(Race.date))
    return [_race_out(r, today) for r in races]


@router.post("/races", status_code=status.HTTP_201_CREATED)
def create_race(body: RaceIn, user: CurrentUser, db: DbSession) -> RaceOut:
    _check_owned(db, user, Activity, body.activity_id, "activity")
    _check_products(db, user, body.fuel_plan)
    race = Race(
        user_id=user.id, **body.model_dump(exclude={"fuel_plan"}), fuel_plan=_plan(body.fuel_plan)
    )
    db.add(race)
    db.commit()
    return _race_out(race, _today(db, user))


@router.patch("/races/{race_id}")
def update_race(race_id: uuid.UUID, body: RaceUpdate, user: CurrentUser, db: DbSession) -> RaceOut:
    race = get_owned(db, Race, race_id, user)
    updates = changed_fields(body, required=frozenset({"name", "date", "kind", "status"}))
    _check_owned(db, user, Activity, updates.get("activity_id"), "activity")
    if "fuel_plan" in updates:
        _check_products(db, user, body.fuel_plan)
        updates["fuel_plan"] = _plan(body.fuel_plan)
    for name, value in updates.items():
        setattr(race, name, value)
    db.commit()
    return _race_out(race, _today(db, user))


@router.delete("/races/{race_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_race(race_id: uuid.UUID, user: CurrentUser, db: DbSession) -> None:
    db.delete(get_owned(db, Race, race_id, user))
    db.commit()


# --- Plans -------------------------------------------------------------------------------------


class PlanIn(BaseModel):
    name: Name
    goal_race_id: uuid.UUID | None = None
    notes: Notes | None = None
    archived: bool = False


class PlanUpdate(BaseModel):
    name: Name | None = None
    goal_race_id: uuid.UUID | None = None
    notes: Notes | None = None
    archived: bool | None = None


class PlanOut(PlanIn):
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)

    id: uuid.UUID
    goal_race: RaceOut | None
    # Derived from its planned workouts.
    first_date: dt.date | None
    last_date: dt.date | None
    workout_count: int


def _plan_outs(db: Session, user: User, plans: list[TrainingPlan]) -> list[PlanOut]:
    today = _today(db, user)
    stats = {
        plan_id: (first, last, count)
        for plan_id, first, last, count in db.execute(
            select(
                PlannedWorkout.plan_id,
                func.min(PlannedWorkout.date),
                func.max(PlannedWorkout.date),
                func.count(),
            )
            .where(PlannedWorkout.user_id == user.id, PlannedWorkout.plan_id.is_not(None))
            .group_by(PlannedWorkout.plan_id)
        )
    }
    outs = []
    for plan in plans:
        first, last, count = stats.get(plan.id, (None, None, 0))
        race = db.get(Race, plan.goal_race_id) if plan.goal_race_id else None
        outs.append(
            PlanOut(
                id=plan.id,
                name=plan.name,
                goal_race_id=plan.goal_race_id,
                notes=plan.notes,
                archived=plan.archived,
                goal_race=_race_out(race, today) if race else None,
                first_date=first,
                last_date=last,
                workout_count=count,
            )
        )
    return outs


@router.get("/plans")
def list_plans(user: CurrentUser, db: DbSession) -> list[PlanOut]:
    plans = db.scalars(
        select(TrainingPlan)
        .where(TrainingPlan.user_id == user.id)
        .order_by(TrainingPlan.created_at.desc())
    )
    return _plan_outs(db, user, list(plans))


@router.post("/plans", status_code=status.HTTP_201_CREATED)
def create_plan(body: PlanIn, user: CurrentUser, db: DbSession) -> PlanOut:
    _check_owned(db, user, Race, body.goal_race_id, "race")
    plan = TrainingPlan(user_id=user.id, **body.model_dump())
    db.add(plan)
    db.commit()
    return _plan_outs(db, user, [plan])[0]


@router.patch("/plans/{plan_id}")
def update_plan(plan_id: uuid.UUID, body: PlanUpdate, user: CurrentUser, db: DbSession) -> PlanOut:
    plan = get_owned(db, TrainingPlan, plan_id, user)
    updates = changed_fields(body, required=frozenset({"name", "archived"}))
    _check_owned(db, user, Race, updates.get("goal_race_id"), "race")
    for name, value in updates.items():
        setattr(plan, name, value)
    db.commit()
    return _plan_outs(db, user, [plan])[0]


@router.delete("/plans/{plan_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_plan(plan_id: uuid.UUID, user: CurrentUser, db: DbSession) -> None:
    """Deletes its planned workouts too; logged activities are kept."""
    db.delete(get_owned(db, TrainingPlan, plan_id, user))
    db.commit()


# --- Planned workouts ----------------------------------------------------------------------------


class PlannedIn(BaseModel):
    id: uuid.UUID | None = Field(
        default=None, description="Optional client-generated id; repeating a create is harmless."
    )
    plan_id: uuid.UUID | None = None
    date: dt.date
    time_of_day: TimeOfDay = "any"
    type: ActivityTypeKey
    title: Title | None = None
    template_id: uuid.UUID | None = None
    target_distance_m: Metres | None = None
    target_duration_s: Seconds | None = None
    notes: Notes | None = None
    tags: Tags = Field(default_factory=list)
    manual_status: Literal["done", "skipped"] | None = None


class PlannedUpdate(BaseModel):
    plan_id: uuid.UUID | None = None
    date: dt.date | None = None
    time_of_day: TimeOfDay | None = None
    type: ActivityTypeKey | None = None
    title: Title | None = None
    template_id: uuid.UUID | None = None
    target_distance_m: Metres | None = None
    target_duration_s: Seconds | None = None
    notes: Notes | None = None
    tags: Tags | None = None
    manual_status: Literal["done", "skipped"] | None = None
    activity_id: uuid.UUID | None = Field(
        default=None, description="Link a logged activity by hand, or null to unlink."
    )


class LinkedActivity(BaseModel):
    id: uuid.UUID
    type: str
    title: str | None
    distance_m: float | None
    duration_s: float | None


class PlannedOut(BaseModel):
    id: uuid.UUID
    plan_id: uuid.UUID | None
    date: dt.date
    time_of_day: TimeOfDay
    type: str
    title: str | None
    template_id: uuid.UUID | None
    target_distance_m: float | None
    target_duration_s: float | None
    notes: str | None
    tags: list[str]
    manual_status: Literal["done", "skipped"] | None
    status: Status
    activity: LinkedActivity | None


PLANNED_FIELDS = (
    "plan_id", "date", "time_of_day", "type", "title", "template_id", "target_distance_m",
    "target_duration_s", "notes", "tags", "manual_status",
)  # fmt: skip
SLOT_ORDER = {"morning": 0, "any": 1, "evening": 2}


def _planned_out(db: Session, planned: PlannedWorkout, today: dt.date) -> PlannedOut:
    activity = db.get(Activity, planned.activity_id) if planned.activity_id else None
    return PlannedOut(
        id=planned.id,
        status=status_of(planned, today),
        activity=LinkedActivity(
            id=activity.id,
            type=activity.type,
            title=activity.title,
            distance_m=activity.distance_m,
            duration_s=activity.duration_s,
        )
        if activity
        else None,
        **{name: getattr(planned, name) for name in PLANNED_FIELDS},
    )


def _check_refs(db: Session, user: User, values: dict) -> None:
    _check_owned(db, user, TrainingPlan, values.get("plan_id"), "plan")
    _check_owned(db, user, WorkoutTemplate, values.get("template_id"), "template")
    _check_owned(db, user, Activity, values.get("activity_id"), "activity")


@router.get("/planned-workouts")
def list_planned_workouts(
    user: CurrentUser,
    db: DbSession,
    start: Annotated[dt.date | None, Query()] = None,
    end: Annotated[dt.date | None, Query()] = None,
    plan_id: Annotated[uuid.UUID | None, Query()] = None,
) -> list[PlannedOut]:
    """In date order, mornings first."""
    query = select(PlannedWorkout).where(PlannedWorkout.user_id == user.id)
    if start:
        query = query.where(PlannedWorkout.date >= start)
    if end:
        query = query.where(PlannedWorkout.date <= end)
    if plan_id:
        query = query.where(PlannedWorkout.plan_id == plan_id)
    planned = sorted(db.scalars(query), key=lambda p: (p.date, SLOT_ORDER.get(p.time_of_day, 1)))
    today = _today(db, user)
    return [_planned_out(db, p, today) for p in planned]


@router.post("/planned-workouts", status_code=status.HTTP_201_CREATED)
def create_planned_workouts(
    body: Annotated[list[PlannedIn], Body(min_length=1, max_length=500)],
    user: CurrentUser,
    db: DbSession,
) -> list[PlannedOut]:
    """Add one or many (e.g. a whole plan). Each is linked to a matching logged activity."""
    created = []
    for item in body:
        if item.id is not None and (existing := db.get(PlannedWorkout, item.id)) is not None:
            if existing.user_id != user.id:
                raise HTTPException(status.HTTP_409_CONFLICT, detail="Id already in use")
            created.append(existing)  # a retried request
            continue
        values = item.model_dump(exclude={"id"})
        _check_refs(db, user, values)
        planned = PlannedWorkout(id=item.id or uuid7(), user_id=user.id, **values)
        db.add(planned)
        db.flush()
        link_planned(db, planned)
        created.append(planned)
    db.commit()
    today = _today(db, user)
    return [_planned_out(db, p, today) for p in created]


@router.patch("/planned-workouts/{planned_id}")
def update_planned_workout(
    planned_id: uuid.UUID, body: PlannedUpdate, user: CurrentUser, db: DbSession
) -> PlannedOut:
    planned = get_owned(db, PlannedWorkout, planned_id, user)
    updates = changed_fields(body, required=frozenset({"date", "time_of_day", "type", "tags"}))
    _check_refs(db, user, updates)
    if updates.get("activity_id") is not None:
        # A link made by hand moves the activity from any other planned workout, and replaces
        # a "done" or "skipped" mark.
        for other in db.scalars(
            select(PlannedWorkout).where(
                PlannedWorkout.activity_id == updates["activity_id"],
                PlannedWorkout.user_id == user.id,
            )
        ):
            other.activity_id = None
            other.linked_by_hand = False
        db.flush()
        updates.setdefault("manual_status", None)
    if "activity_id" in updates:
        # Kept when the activity's day or kind changes later; unlinking ends that.
        planned.linked_by_hand = updates["activity_id"] is not None
    for name, value in updates.items():
        setattr(planned, name, value)
    if "activity_id" not in updates and {"date", "type", "manual_status"} & updates.keys():
        link_planned(db, planned)
    db.commit()
    return _planned_out(db, planned, _today(db, user))


@router.delete("/planned-workouts/{planned_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_planned_workout(planned_id: uuid.UUID, user: CurrentUser, db: DbSession) -> None:
    db.delete(get_owned(db, PlannedWorkout, planned_id, user))
    db.commit()


# --- Weekly schedule -----------------------------------------------------------------------------


class SlotIn(BaseModel):
    """A recurring weekly workout. Give a template, or a rotation group to rotate through."""

    weekday: Weekday
    time_of_day: TimeOfDay = "any"
    type: ActivityTypeKey
    title: Title | None = None
    template_id: uuid.UUID | None = None
    rotation_group: RotationGroup | None = None
    target_distance_m: Metres | None = None
    target_duration_s: Seconds | None = None
    notes: Notes | None = None

    @model_validator(mode="after")
    def _template_or_rotation(self) -> "SlotIn":
        if self.template_id is not None and self.rotation_group is not None:
            raise ValueError("Choose a template or a rotation group, not both")
        return self


class SlotUpdate(BaseModel):
    weekday: Weekday | None = None
    time_of_day: TimeOfDay | None = None
    type: ActivityTypeKey | None = None
    title: Title | None = None
    template_id: uuid.UUID | None = None
    rotation_group: RotationGroup | None = None
    target_distance_m: Metres | None = None
    target_duration_s: Seconds | None = None
    notes: Notes | None = None


class SlotOut(SlotIn):
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)

    id: uuid.UUID


def _slot_out(slot: ScheduleSlot) -> SlotOut:
    return SlotOut(id=slot.id, **{name: getattr(slot, name) for name in SlotIn.model_fields})


@router.get("/schedule")
def list_schedule(user: CurrentUser, db: DbSession) -> list[SlotOut]:
    """By weekday from Monday, mornings first."""
    slots = db.scalars(
        select(ScheduleSlot)
        .where(ScheduleSlot.user_id == user.id)
        .order_by(ScheduleSlot.weekday, ScheduleSlot.created_at)
    )
    ordered = sorted(slots, key=lambda s: (s.weekday, SLOT_ORDER.get(s.time_of_day, 1)))
    return [_slot_out(s) for s in ordered]


@router.post("/schedule", status_code=status.HTTP_201_CREATED)
def create_slot(body: SlotIn, user: CurrentUser, db: DbSession) -> SlotOut:
    _check_owned(db, user, WorkoutTemplate, body.template_id, "template")
    values = body.model_dump()
    if values["rotation_group"]:
        values["rotation_group"] = values["rotation_group"].strip()
    slot = ScheduleSlot(user_id=user.id, **values)
    db.add(slot)
    db.commit()
    return _slot_out(slot)


@router.patch("/schedule/{slot_id}")
def update_slot(slot_id: uuid.UUID, body: SlotUpdate, user: CurrentUser, db: DbSession) -> SlotOut:
    slot = get_owned(db, ScheduleSlot, slot_id, user)
    updates = changed_fields(body, required=frozenset({"weekday", "time_of_day", "type"}))
    _check_owned(db, user, WorkoutTemplate, updates.get("template_id"), "template")
    if updates.get("rotation_group"):
        updates["rotation_group"] = updates["rotation_group"].strip()
    for name, value in updates.items():
        setattr(slot, name, value)
    if slot.template_id is not None and slot.rotation_group is not None:
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="Choose a template or a rotation group, not both",
        )
    db.commit()
    return _slot_out(slot)


@router.delete("/schedule/{slot_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_slot(slot_id: uuid.UUID, user: CurrentUser, db: DbSession) -> None:
    db.delete(get_owned(db, ScheduleSlot, slot_id, user))
    db.commit()
