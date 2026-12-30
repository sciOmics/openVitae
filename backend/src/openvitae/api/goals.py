"""Goals, with their progress derived from the data, and milestones."""

import datetime as dt
import uuid
from dataclasses import replace
from typing import Annotated, Any, Literal

from fastapi import APIRouter, HTTPException, status
from pydantic import BaseModel, ConfigDict, Field, ValidationError, model_validator
from sqlalchemy import select
from sqlalchemy.orm import Session

from openvitae.analysis import estimated_1rm, exponential_trend
from openvitae.api.activities import ActivityTypeKey, Metres, Notes
from openvitae.api.common import changed_fields, get_owned
from openvitae.api.deps import CurrentUser, DbSession, UserCatalog
from openvitae.api.measurements import MetricKey, _day_position
from openvitae.api.planning import _check_owned, _today
from openvitae.catalog import metrics
from openvitae.models import (
    Activity,
    Exercise,
    Goal,
    Measurement,
    Milestone,
    Race,
    StrengthSet,
    User,
)
from openvitae.services.goals import (
    MilestoneSpan,
    Progress,
    best_effort_progress,
    milestone_windows,
    projected_date,
    projected_time,
    series_progress,
)
from openvitae.services.planning import RUN_TYPES

router = APIRouter(tags=["goals"], dependencies=[UserCatalog])

GoalKind = Literal["metric", "run", "lift", "completion"]
Direction = Literal["at_most", "at_least"]
MilestoneKind = Literal["rank", "membership", "achievement", "other"]
Stripes = Annotated[int, Field(ge=0, le=10, description="A rank's stripes or degrees")]
Title = Annotated[str, Field(min_length=1, max_length=200)]

# The fields each kind of goal uses; the others are cleared when a goal is saved.
KIND_FIELDS: dict[str, tuple[str, ...]] = {
    "metric": ("metric", "direction", "target_value"),
    "run": ("distance_m", "target_value"),
    "lift": ("exercise_id", "target_value"),
    "completion": ("race_id", "done_on"),
}
OPTIONAL_FOR_KIND = {"race_id", "done_on"}
ALL_KIND_FIELDS = {name for names in KIND_FIELDS.values() for name in names}


class GoalIn(BaseModel):
    """A goal. Metric targets are in the metric's unit, run targets in seconds, lift targets
    in kilograms (an estimated one-rep max)."""

    title: Title
    kind: GoalKind
    metric: MetricKey | None = None
    direction: Direction | None = None
    distance_m: Metres | None = None
    exercise_id: uuid.UUID | None = None
    race_id: uuid.UUID | None = None
    target_value: Annotated[float, Field(gt=0, le=1_000_000)] | None = None
    start_date: dt.date | None = Field(default=None, description="Defaults to today")
    target_date: dt.date | None = None
    done_on: dt.date | None = None
    archived: bool = False
    notes: Notes | None = None

    @model_validator(mode="after")
    def _fields_for_kind(self) -> "GoalIn":
        missing = [
            name
            for name in KIND_FIELDS[self.kind]
            if name not in OPTIONAL_FOR_KIND and getattr(self, name) is None
        ]
        if missing:
            raise ValueError(f"A {self.kind} goal needs {', '.join(missing)}")
        if self.kind == "metric":
            metric = metrics()[self.metric]  # type: ignore[index]
            low, high = metric.min_value, metric.max_value
            if not low <= self.target_value <= high:  # type: ignore[operator]
                raise ValueError(f"{metric.name} targets are {low} to {high}")
        return self


class GoalUpdate(BaseModel):
    title: Title | None = None
    kind: GoalKind | None = None
    metric: MetricKey | None = None
    direction: Direction | None = None
    distance_m: Metres | None = None
    exercise_id: uuid.UUID | None = None
    race_id: uuid.UUID | None = None
    target_value: Annotated[float, Field(gt=0, le=1_000_000)] | None = None
    start_date: dt.date | None = None
    target_date: dt.date | None = None
    done_on: dt.date | None = None
    archived: bool | None = None
    notes: Notes | None = None


class GoalOut(BaseModel):
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)

    id: uuid.UUID
    title: str
    kind: GoalKind
    metric: str | None
    direction: Direction | None
    distance_m: float | None
    exercise_id: uuid.UUID | None
    race_id: uuid.UUID | None
    target_value: float | None
    start_date: dt.date
    target_date: dt.date | None
    done_on: dt.date | None
    archived: bool
    notes: str | None
    # Derived: where it started and stands (in the target's unit), and when it was reached.
    current: float | None
    start_value: float | None
    as_of: dt.date | None
    fraction: float | None
    achieved_on: dt.date | None
    days_left: int | None
    # Measurement goals: when the target would be reached at the rate of the last four weeks.
    projected_on: dt.date | None


GOAL_FIELDS = (
    "title", "kind", "metric", "direction", "distance_m", "exercise_id", "race_id",
    "target_value", "start_date", "target_date", "done_on", "archived", "notes",
)  # fmt: skip


def _metric_progress(db: Session, user: User, goal: Goal) -> Progress:
    readings = sorted(
        db.scalars(
            select(Measurement).where(
                Measurement.user_id == user.id, Measurement.metric == goal.metric
            )
        ),
        key=_day_position,
    )
    trend = exponential_trend([_day_position(m) for m in readings], [m.value for m in readings])
    points = [(m.local_date, t) for m, t in zip(readings, trend, strict=True)]
    lower = goal.direction == "at_most"
    progress = series_progress(points, goal.target_value, lower, goal.start_date)
    if progress.achieved_on is not None:
        return progress
    return replace(progress, projected_on=projected_date(points, goal.target_value, lower))


def _run_progress(db: Session, user: User, goal: Goal) -> Progress:
    efforts: list[tuple[dt.date, float]] = []
    runs = db.scalars(
        select(Activity).where(Activity.user_id == user.id, Activity.type.in_(RUN_TYPES))
    )
    for run in runs:
        seconds = run.moving_s or run.duration_s
        if run.distance_m and seconds:
            time = projected_time(run.distance_m, seconds, goal.distance_m)
            if time is not None:
                efforts.append((run.local_date, time))
    races = db.scalars(select(Race).where(Race.user_id == user.id, Race.result_time_s.is_not(None)))
    for race in races:
        if race.distance_m:
            time = projected_time(race.distance_m, race.result_time_s, goal.distance_m)
            if time is not None:
                efforts.append((race.date, time))
    efforts.sort()
    return best_effort_progress(efforts, goal.target_value, True, goal.start_date)


def _lift_progress(db: Session, user: User, goal: Goal) -> Progress:
    rows = db.execute(
        select(Activity.local_date, StrengthSet.load_kg, StrengthSet.reps)
        .join(StrengthSet, StrengthSet.activity_id == Activity.id)
        .where(Activity.user_id == user.id, StrengthSet.exercise_id == goal.exercise_id)
        .order_by(Activity.local_date)
    )
    efforts = [
        (day, estimate)
        for day, load, reps in rows
        if load and reps and (estimate := estimated_1rm(load, reps)) is not None
    ]
    return best_effort_progress(efforts, goal.target_value, False, goal.start_date)


def _completion_progress(db: Session, goal: Goal) -> Progress:
    race = db.get(Race, goal.race_id) if goal.race_id else None
    done = race.date if race is not None and race.status == "completed" else goal.done_on
    return Progress(fraction=1.0 if done else 0.0, achieved_on=done)


def _progress(db: Session, user: User, goal: Goal) -> Progress:
    if goal.kind == "metric":
        return _metric_progress(db, user, goal)
    if goal.kind == "run":
        return _run_progress(db, user, goal)
    if goal.kind == "lift" and goal.exercise_id is not None:
        return _lift_progress(db, user, goal)
    if goal.kind == "completion":
        return _completion_progress(db, goal)
    return Progress()


def _goal_out(db: Session, user: User, goal: Goal, today: dt.date) -> GoalOut:
    progress = _progress(db, user, goal)
    return GoalOut(
        id=goal.id,
        **{name: getattr(goal, name) for name in GOAL_FIELDS},
        current=progress.current,
        start_value=progress.start_value,
        as_of=progress.as_of,
        fraction=progress.fraction,
        achieved_on=progress.achieved_on,
        days_left=(goal.target_date - today).days if goal.target_date else None,
        projected_on=progress.projected_on,
    )


def _validated(values: dict[str, Any]) -> GoalIn:
    try:
        return GoalIn.model_validate(values)
    except ValidationError as error:
        first = error.errors()[0]
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_CONTENT, detail=first["msg"].removeprefix("Value error, ")
        ) from None


def _goal_values(db: Session, user: User, body: GoalIn, today: dt.date) -> dict[str, Any]:
    """What to store: the fields of its kind, the others cleared, references checked."""
    _check_owned(db, user, Exercise, body.exercise_id, "exercise")
    _check_owned(db, user, Race, body.race_id, "race")
    values = body.model_dump()
    for name in ALL_KIND_FIELDS - set(KIND_FIELDS[body.kind]):
        values[name] = None
    values["start_date"] = body.start_date or today
    return values


@router.get("/goals")
def list_goals(user: CurrentUser, db: DbSession) -> list[GoalOut]:
    """Soonest deadline first; goals without one after them."""
    today = _today(db, user)
    goals = db.scalars(select(Goal).where(Goal.user_id == user.id).order_by(Goal.created_at))
    ordered = sorted(goals, key=lambda g: (g.target_date is None, g.target_date or today))
    return [_goal_out(db, user, g, today) for g in ordered]


@router.post("/goals", status_code=status.HTTP_201_CREATED)
def create_goal(body: GoalIn, user: CurrentUser, db: DbSession) -> GoalOut:
    today = _today(db, user)
    goal = Goal(user_id=user.id, **_goal_values(db, user, body, today))
    db.add(goal)
    db.commit()
    return _goal_out(db, user, goal, today)


@router.patch("/goals/{goal_id}")
def update_goal(goal_id: uuid.UUID, body: GoalUpdate, user: CurrentUser, db: DbSession) -> GoalOut:
    goal = get_owned(db, Goal, goal_id, user)
    updates = changed_fields(body, required=frozenset({"title", "kind", "start_date", "archived"}))
    # The goal as it would be, checked as a whole: a kind needs its own fields.
    merged = _validated({**{name: getattr(goal, name) for name in GOAL_FIELDS}, **updates})
    today = _today(db, user)
    for name, value in _goal_values(db, user, merged, today).items():
        setattr(goal, name, value)
    db.commit()
    return _goal_out(db, user, goal, today)


@router.delete("/goals/{goal_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_goal(goal_id: uuid.UUID, user: CurrentUser, db: DbSession) -> None:
    db.delete(get_owned(db, Goal, goal_id, user))
    db.commit()


# --- Milestones ----------------------------------------------------------------------------------


class MilestoneIn(BaseModel):
    date: dt.date
    end_date: dt.date | None = None
    kind: MilestoneKind = "achievement"
    title: Title
    activity_type: ActivityTypeKey | None = Field(
        default=None, description="Count the training of this type since (or during) it"
    )
    stripes: Stripes | None = None
    notes: Notes | None = None

    @model_validator(mode="after")
    def _ends_after_it_starts(self) -> "MilestoneIn":
        if self.end_date is not None and self.end_date < self.date:
            raise ValueError("It can't end before it starts")
        return self


class MilestoneUpdate(BaseModel):
    date: dt.date | None = None
    end_date: dt.date | None = None
    kind: MilestoneKind | None = None
    title: Title | None = None
    activity_type: ActivityTypeKey | None = None
    stripes: Stripes | None = None
    notes: Notes | None = None


class MilestoneOut(MilestoneIn):
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)

    id: uuid.UUID
    # Derived, with an activity type: its span (until the next one of the same kind, or
    # today) and the training of that type in it.
    until: dt.date | None
    sessions: int | None
    hours: float | None


def _milestone_outs(db: Session, user: User) -> list[MilestoneOut]:
    milestones = list(
        db.scalars(select(Milestone).where(Milestone.user_id == user.id).order_by(Milestone.date))
    )
    windows = milestone_windows(
        [MilestoneSpan(m.id, m.kind, m.activity_type, m.date, m.end_date) for m in milestones],
        _today(db, user),
    )
    activities = list(
        db.scalars(
            select(Activity).where(
                Activity.user_id == user.id,
                Activity.type.in_({m.activity_type for m in milestones if m.activity_type}),
            )
        )
    )
    outs = []
    for m in milestones:
        start, end = windows[m.id]
        during = [
            a for a in activities if a.type == m.activity_type and start <= a.local_date <= end
        ]
        outs.append(
            MilestoneOut(
                id=m.id,
                **{name: getattr(m, name) for name in MilestoneIn.model_fields},
                until=end if m.activity_type else None,
                sessions=len(during) if m.activity_type else None,
                hours=(
                    round(sum(a.duration_s or 0 for a in during) / 3600, 1)
                    if m.activity_type
                    else None
                ),
            )
        )
    # Newest first.
    return outs[::-1]


@router.get("/milestones")
def list_milestones(user: CurrentUser, db: DbSession) -> list[MilestoneOut]:
    """Newest first."""
    return _milestone_outs(db, user)


@router.post("/milestones", status_code=status.HTTP_201_CREATED)
def create_milestone(body: MilestoneIn, user: CurrentUser, db: DbSession) -> MilestoneOut:
    milestone = Milestone(user_id=user.id, **body.model_dump())
    db.add(milestone)
    db.commit()
    return next(m for m in _milestone_outs(db, user) if m.id == milestone.id)


@router.patch("/milestones/{milestone_id}")
def update_milestone(
    milestone_id: uuid.UUID, body: MilestoneUpdate, user: CurrentUser, db: DbSession
) -> MilestoneOut:
    milestone = get_owned(db, Milestone, milestone_id, user)
    updates = changed_fields(body, required=frozenset({"date", "kind", "title"}))
    for name, value in updates.items():
        setattr(milestone, name, value)
    if milestone.end_date is not None and milestone.end_date < milestone.date:
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_CONTENT, detail="It can't end before it starts"
        )
    db.commit()
    return next(m for m in _milestone_outs(db, user) if m.id == milestone.id)


@router.delete("/milestones/{milestone_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_milestone(milestone_id: uuid.UUID, user: CurrentUser, db: DbSession) -> None:
    db.delete(get_owned(db, Milestone, milestone_id, user))
    db.commit()
