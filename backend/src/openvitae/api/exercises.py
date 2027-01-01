"""The exercise library, and each exercise's progress over time."""

import datetime as dt
import uuid
from collections import defaultdict
from typing import Annotated

from fastapi import APIRouter, HTTPException, status
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError

from openvitae.analysis import estimated_1rm
from openvitae.api.common import changed_fields, get_owned
from openvitae.api.deps import CurrentUser, DbSession
from openvitae.api.strength_fields import (
    Counts,
    EffortScale,
    Equipment,
    ExerciseCategory,
    Feel,
    Implements,
    LoadKind,
    MassUnit,
    Muscle,
    Muscles,
    RestSeconds,
    reps_left,
)
from openvitae.models import Activity, Exercise, StrengthSet, TemplateItem
from openvitae.services.exercises import ensure_library

router = APIRouter(prefix="/exercises", tags=["strength"])

Name = Annotated[str, Field(min_length=1, max_length=100)]
Notes = Annotated[str, Field(max_length=2000)]


class ExerciseIn(BaseModel):
    name: Name
    category: ExerciseCategory = "other"
    equipment: Equipment = "other"
    load: LoadKind = "weight"
    counts: Counts = "reps"
    per_side: bool = False
    implements: Implements = 1
    # None follows the profile's lifting unit; set it for e.g. kettlebells sold in kg.
    default_unit: MassUnit | None = None
    # The main muscles it trains, and those that help (a set counts half for them).
    muscles: Muscles = []
    secondary_muscles: Muscles = []
    notes: Notes | None = None
    archived: bool = False
    # None follows the profile's.
    effort: EffortScale | None = None
    rest_s: RestSeconds | None = None


class ExerciseUpdate(BaseModel):
    name: Name | None = None
    category: ExerciseCategory | None = None
    equipment: Equipment | None = None
    load: LoadKind | None = None
    counts: Counts | None = None
    per_side: bool | None = None
    implements: Implements | None = None
    default_unit: MassUnit | None = None
    muscles: Muscles | None = None
    secondary_muscles: Muscles | None = None
    notes: Notes | None = None
    archived: bool | None = None
    effort: EffortScale | None = None
    rest_s: RestSeconds | None = None


class ExerciseOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    name: str
    category: ExerciseCategory
    equipment: Equipment
    load: LoadKind
    counts: Counts
    per_side: bool
    implements: int
    default_unit: MassUnit | None
    muscles: list[Muscle]
    secondary_muscles: list[Muscle]
    notes: str | None
    archived: bool
    effort: EffortScale | None
    rest_s: int | None


REQUIRED = frozenset(ExerciseUpdate.model_fields) - {"notes", "default_unit", "effort", "rest_s"}


def _name_taken() -> HTTPException:
    return HTTPException(status.HTTP_409_CONFLICT, detail="An exercise with that name exists")


@router.get("")
def list_exercises(user: CurrentUser, db: DbSession) -> list[ExerciseOut]:
    """The whole library, alphabetically. New accounts start with a set of common exercises."""
    ensure_library(db, user)
    exercises = db.scalars(
        select(Exercise).where(Exercise.user_id == user.id).order_by(func.lower(Exercise.name))
    )
    return [ExerciseOut.model_validate(e) for e in exercises]


@router.post("", status_code=status.HTTP_201_CREATED)
def create_exercise(body: ExerciseIn, user: CurrentUser, db: DbSession) -> ExerciseOut:
    exercise = Exercise(user_id=user.id, **{**body.model_dump(), "name": body.name.strip()})
    db.add(exercise)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise _name_taken() from None
    return ExerciseOut.model_validate(exercise)


@router.patch("/{exercise_id}")
def update_exercise(
    exercise_id: uuid.UUID, body: ExerciseUpdate, user: CurrentUser, db: DbSession
) -> ExerciseOut:
    exercise = get_owned(db, Exercise, exercise_id, user)
    for name, value in changed_fields(body, required=REQUIRED).items():
        setattr(exercise, name, value.strip() if name == "name" else value)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise _name_taken() from None
    return ExerciseOut.model_validate(exercise)


@router.delete("/{exercise_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_exercise(exercise_id: uuid.UUID, user: CurrentUser, db: DbSession) -> None:
    """Only unused exercises can be deleted; archive the others to hide them."""
    exercise = get_owned(db, Exercise, exercise_id, user)
    in_templates = db.scalar(
        select(func.count())
        .select_from(TemplateItem)
        .where(TemplateItem.exercise_id == exercise.id)
    )
    in_sets = db.scalar(
        select(func.count()).select_from(StrengthSet).where(StrengthSet.exercise_id == exercise.id)
    )
    if in_templates or in_sets:
        raise HTTPException(
            status.HTTP_409_CONFLICT,
            detail=f"Used in {in_templates} template lines and {in_sets} logged sets. "
            "Archive it instead to hide it.",
        )
    db.delete(exercise)
    db.commit()


class SessionSummary(BaseModel):
    """What one workout did with the exercise. Loads are per implement, in kilograms."""

    activity_id: uuid.UUID
    date: dt.date
    title: str | None
    sets: int
    # The heaviest set (most reps breaks ties), and the unit it was entered in.
    top_load_kg: float | None
    top_reps: int | None
    top_unit: MassUnit | None
    # The best estimate of a one-rep max from any set of 1 to 12 reps.
    e1rm_kg: float | None
    # Reps times load over the sets, counting both implements and both sides of per-side sets.
    volume_kg: float | None
    max_reps: int | None
    total_reps: int | None
    max_duration_s: float | None
    max_distance_m: float | None
    # Bands or stack positions used, in order.
    levels: list[str]
    # The hardest rated set's effort, however it was rated (one of the three), if any was.
    hardest_rir: int | None
    hardest_rpe: float | None
    hardest_feel: Feel | None


class PersonalRecord(BaseModel):
    value: float
    date: dt.date
    activity_id: uuid.UUID
    reps: int | None = None
    unit: MassUnit | None = None


class ExerciseProgress(BaseModel):
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)

    exercise: ExerciseOut
    # Oldest first.
    sessions: list[SessionSummary]
    best_e1rm: PersonalRecord | None
    heaviest: PersonalRecord | None
    most_reps: PersonalRecord | None
    longest_hold: PersonalRecord | None


def _summary(exercise: Exercise, activity: Activity, sets: list[StrengthSet]) -> SessionSummary:
    weighted = [s for s in sets if s.load_kg and s.reps]
    top = max(weighted, key=lambda s: (s.load_kg, s.reps), default=None)
    estimates = [e for s in weighted if (e := estimated_1rm(s.load_kg, s.reps)) is not None]
    volume = sum(
        s.reps * s.load_kg * (s.implements or exercise.implements) * (2 if s.per_side else 1)
        for s in weighted
    )
    reps = [s.reps for s in sets if s.reps]
    durations = [s.duration_s for s in sets if s.duration_s]
    distances = [s.distance_m for s in sets if s.distance_m]
    return SessionSummary(
        activity_id=activity.id,
        date=activity.local_date,
        title=activity.title,
        sets=len(sets),
        top_load_kg=top.load_kg if top else None,
        top_reps=top.reps if top else None,
        top_unit=top.load_unit if top else None,
        e1rm_kg=max(estimates, default=None),
        volume_kg=volume or None,
        max_reps=max(reps, default=None),
        total_reps=sum(reps) or None,
        max_duration_s=max(durations, default=None),
        max_distance_m=max(distances, default=None),
        levels=list(dict.fromkeys(s.level for s in sets if s.level)),
        **_hardest(sets),
    )


def _hardest(sets: list[StrengthSet]) -> dict:
    rated = [s for s in sets if reps_left(s.rir, s.rpe, s.feel) is not None]
    hardest = min(rated, key=lambda s: reps_left(s.rir, s.rpe, s.feel), default=None)
    return {
        "hardest_rir": hardest.rir if hardest else None,
        "hardest_rpe": hardest.rpe if hardest else None,
        "hardest_feel": hardest.feel if hardest else None,
    }


def _record(sessions: list[SessionSummary], value, **extra) -> PersonalRecord | None:
    """The session with the highest ``value`` (the earliest, if tied)."""
    best = None
    for session in sessions:
        current = value(session)
        if current is not None and (best is None or current > value(best)):
            best = session
    if best is None:
        return None
    return PersonalRecord(
        value=value(best),
        date=best.date,
        activity_id=best.activity_id,
        **{name: get(best) for name, get in extra.items()},
    )


@router.get("/{exercise_id}/progress")
def exercise_progress(exercise_id: uuid.UUID, user: CurrentUser, db: DbSession) -> ExerciseProgress:
    """Every workout that included the exercise, summarised, and the best of each kind."""
    exercise = get_owned(db, Exercise, exercise_id, user)
    rows = db.execute(
        select(Activity, StrengthSet)
        .join(StrengthSet, StrengthSet.activity_id == Activity.id)
        .where(Activity.user_id == user.id, StrengthSet.exercise_id == exercise.id)
        .order_by(Activity.local_date, Activity.start_at, Activity.id, StrengthSet.position)
    ).all()
    by_activity: dict[uuid.UUID, tuple[Activity, list[StrengthSet]]] = {}
    grouped: defaultdict[uuid.UUID, list[StrengthSet]] = defaultdict(list)
    for activity, strength_set in rows:
        by_activity.setdefault(activity.id, (activity, grouped[activity.id]))
        grouped[activity.id].append(strength_set)
    sessions = [_summary(exercise, activity, sets) for activity, sets in by_activity.values()]
    return ExerciseProgress(
        exercise=ExerciseOut.model_validate(exercise),
        sessions=sessions,
        best_e1rm=_record(sessions, lambda s: s.e1rm_kg),
        heaviest=_record(
            sessions,
            lambda s: s.top_load_kg,
            reps=lambda s: s.top_reps,
            unit=lambda s: s.top_unit,
        ),
        most_reps=_record(sessions, lambda s: s.max_reps),
        longest_hold=_record(sessions, lambda s: s.max_duration_s),
    )
