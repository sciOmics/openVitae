"""Reading a note ("bench 3x8 @ 135 lb, 20 min easy bike, weighed 162.4") into records to log.

The coach's model fills in a form from the note (see ``openvitae.coach.fill_in``); this checks
what it wrote against the exercise library, the catalog and the usual limits, and turns it into
a proposal. Nothing is saved here: the person confirms first, and the app saves through the
usual endpoints.
"""

import datetime as dt
import difflib
import uuid
from typing import Any

from pydantic import BaseModel, ValidationError
from sqlalchemy import select
from sqlalchemy.orm import Session

from openvitae.api.activities import ActivityIn
from openvitae.api.measurements import MeasurementIn
from openvitae.api.profile import get_profile
from openvitae.api.strength_fields import MassUnit
from openvitae.api.workouts import SetIn
from openvitae.catalog import ACTIVITY_TYPES, METRICS, activity_types, metrics
from openvitae.models import Exercise, User

TOOL = "propose_log"
TOOL_DESCRIPTION = "Records to log from the person's note, for them to confirm."
KG_PER_LB = 0.45359237
CM_PER_INCH = 2.54
METRES = {"km": 1000.0, "mi": 1609.344, "m": 1.0}
# Identical sets written once with a count: more than this is a misreading.
MAX_REPEATS = 20
# How far back (days) a note's date may go.
MAX_DAYS_BACK = 366

READER = """\
You turn a note from one person's training log into records, by calling {tool} once.
Today is {today}. The note is about {day} unless it says otherwise ("yesterday" is {yesterday});
give the day it's about as date (YYYY-MM-DD).
- Strength exercises go in workout.sets, one entry per group of identical sets: "bench 3x8 @
  135 lb" is exercise "Bench press" with sets 3, reps 8, weight 135 and unit lb. A weight with
  dumbbells or kettlebells used in pairs is per hand. "/side" or "each side" means per_side. A
  cable-stack pin ("#7") or a band colour goes in level. Timed holds go in seconds, carries in
  metres.
- {exercises}
- Runs, rides, walks, classes and other sessions go in activities, with a type from the list.
- Body measurements (weight, body fat, waist, resting heart rate…) go in measurements, with the
  unit as written.
- Leave out anything the note doesn't say, and never invent numbers."""


class ProposedSet(BaseModel):
    # None when no exercise in the library matches: the person picks one.
    exercise_id: uuid.UUID | None
    # The library's name, or the note's when nothing matched.
    exercise: str
    reps: int | None
    load_kg: float | None
    load_unit: MassUnit | None
    implements: int | None
    level: str | None
    duration_s: float | None
    distance_m: float | None
    per_side: bool


class ProposedWorkout(BaseModel):
    title: str | None
    duration_s: float | None
    sets: list[ProposedSet]


class ProposedActivity(BaseModel):
    type: str
    title: str | None
    duration_s: float | None
    distance_m: float | None
    rpe: int | None
    notes: str | None


class ProposedMeasurement(BaseModel):
    metric: str
    name: str
    # In the metric's own unit (kg, cm, %…).
    value: float


class LogProposal(BaseModel):
    date: dt.date
    workout: ProposedWorkout | None
    activities: list[ProposedActivity]
    measurements: list[ProposedMeasurement]
    # What was left out or needs a look, in words.
    notes: list[str]


def form_schema(type_keys: list[str], metric_keys: list[str]) -> dict[str, Any]:
    """The form the model fills in."""
    number = {"type": "number"}
    text = {"type": "string"}
    strength_set = {
        "type": "object",
        "properties": {
            "exercise": text,
            "sets": {"type": "integer", "minimum": 1},
            "reps": {"type": "integer"},
            "weight": number,
            "unit": {"type": "string", "enum": ["kg", "lb"]},
            "level": text,
            "seconds": number,
            "metres": number,
            "per_side": {"type": "boolean"},
        },
        "required": ["exercise"],
    }
    activity = {
        "type": "object",
        "properties": {
            "type": {"type": "string", "enum": type_keys},
            "title": text,
            "minutes": number,
            "distance": number,
            "distance_unit": {"type": "string", "enum": ["km", "mi", "m"]},
            "rpe": {"type": "integer", "minimum": 1, "maximum": 10},
            "notes": text,
        },
        "required": ["type"],
    }
    measurement = {
        "type": "object",
        "properties": {
            "metric": {"type": "string", "enum": metric_keys},
            "value": number,
            "unit": text,
        },
        "required": ["metric", "value"],
    }
    return {
        "type": "object",
        "properties": {
            "date": {"type": "string", "description": "YYYY-MM-DD"},
            "workout": {
                "type": "object",
                "properties": {
                    "title": text,
                    "minutes": number,
                    "sets": {"type": "array", "items": strength_set},
                },
            },
            "activities": {"type": "array", "items": activity},
            "measurements": {"type": "array", "items": measurement},
        },
    }


def reader_instructions(
    db: Session, user: User, day: dt.date, today: dt.date, share_library: bool
) -> tuple[str, dict[str, Any]]:
    """The model's instructions and form. The library's exercise names and the person's own
    types and metrics are sent only when they share them with the coach."""
    if share_library:
        names = db.scalars(
            select(Exercise.name)
            .where(Exercise.user_id == user.id, Exercise.archived.is_(False))
            .order_by(Exercise.name)
        ).all()
        exercises = "Use these exercise names when one fits: " + ", ".join(names) + "."
        type_keys, metric_keys = list(activity_types()), list(metrics())
    else:
        exercises = "Name exercises the usual way, e.g. Bench press, Pull-up, Back squat."
        type_keys, metric_keys = list(ACTIVITY_TYPES), list(METRICS)
    system = READER.format(
        tool=TOOL,
        today=today.isoformat(),
        day=day.isoformat(),
        yesterday=(day - dt.timedelta(days=1)).isoformat(),
        exercises=exercises,
    )
    return system, form_schema(type_keys, metric_keys)


def _number(value: Any) -> float | None:
    if isinstance(value, bool) or not isinstance(value, int | float):
        return None
    return float(value) if value == value else None  # not NaN


def _whole(value: Any) -> int | None:
    number = _number(value)
    return round(number) if number is not None else None


def _text(value: Any, limit: int) -> str | None:
    if not isinstance(value, str):
        return None
    return value.strip()[:limit] or None


def _match(name: str, library: dict[str, Exercise]) -> Exercise | None:
    """The library's exercise for a name as written: the same name, the singular or plural, or
    one spelled almost the same."""
    wanted = name.strip().lower()
    for candidate in (wanted, wanted.removesuffix("s"), f"{wanted}s"):
        if candidate in library:
            return library[candidate]
    close = difflib.get_close_matches(wanted, list(library), n=1, cutoff=0.8)
    return library[close[0]] if close else None


def _date(value: Any, default: dt.date, notes: list[str]) -> dt.date:
    if isinstance(value, str):
        try:
            day = dt.date.fromisoformat(value.strip())
        except ValueError:
            day = None
        if day is not None:
            if default - dt.timedelta(days=MAX_DAYS_BACK) <= day <= default + dt.timedelta(days=1):
                return day
            notes.append(f"The note seemed to be about {day.isoformat()}: check the date.")
    return default


def _sets(
    workout: dict[str, Any], library: dict[str, Exercise], notes: list[str]
) -> list[ProposedSet]:
    sets: list[ProposedSet] = []
    for line in workout.get("sets") or []:
        if not isinstance(line, dict):
            continue
        name = _text(line.get("exercise"), 100)
        if not name:
            continue
        exercise = _match(name, library)
        reps, seconds, metres = (
            _whole(line.get("reps")),
            _number(line.get("seconds")),
            _number(line.get("metres")),
        )
        if reps is None and seconds is None and metres is None:
            notes.append(f"{name}: no reps, time or distance, so it's left out.")
            continue
        weight = _number(line.get("weight"))
        unit: MassUnit | None = ("lb" if line.get("unit") == "lb" else "kg") if weight else None
        per_side = line.get("per_side")
        proposed = ProposedSet(
            exercise_id=exercise.id if exercise else None,
            exercise=exercise.name if exercise else name,
            reps=reps,
            load_kg=round(weight * KG_PER_LB if unit == "lb" else weight, 3) if weight else None,
            load_unit=unit,
            implements=exercise.implements if exercise and weight else None,
            level=_text(line.get("level"), 20),
            duration_s=seconds,
            distance_m=metres,
            per_side=per_side
            if isinstance(per_side, bool)
            else bool(exercise and exercise.per_side),
        )
        try:
            SetIn.model_validate(
                {**proposed.model_dump(exclude={"exercise"}), "exercise_id": uuid.uuid4()}
            )
        except ValidationError:
            notes.append(f"{name}: the numbers look wrong, so it's left out.")
            continue
        if exercise is None:
            notes.append(f"{name} isn't in your exercise library: pick the exercise.")
        count = _whole(line.get("sets")) or 1
        sets.extend([proposed] * max(1, min(count, MAX_REPEATS)))
    return sets


def _activities(
    items: list[Any], day: dt.date, distance_unit: str, notes: list[str]
) -> list[ProposedActivity]:
    found = []
    types = activity_types()
    for item in items:
        if not isinstance(item, dict):
            continue
        kind = item.get("type")
        if kind not in types:
            notes.append(f"Left out an activity of a kind openVitae doesn't know: {kind}.")
            continue
        minutes, distance = _number(item.get("minutes")), _number(item.get("distance"))
        unit = item.get("distance_unit") if item.get("distance_unit") in METRES else distance_unit
        rpe = _whole(item.get("rpe"))
        proposed = ProposedActivity(
            type=kind,
            title=_text(item.get("title"), 200),
            duration_s=round(minutes * 60) if minutes else None,
            distance_m=(
                round(distance * METRES[unit], 1) if distance and types[kind].has_distance else None
            ),
            rpe=rpe if rpe is not None and 1 <= rpe <= 10 else None,
            notes=_text(item.get("notes"), 2000),
        )
        try:
            ActivityIn.model_validate({**proposed.model_dump(), "date": day, "extra": {}})
        except ValidationError:
            notes.append(f"Left out a {types[kind].name.lower()}: its numbers look wrong.")
            continue
        found.append(proposed)
    return found


def _measurements(
    items: list[Any], day: dt.date, weight_unit: str, notes: list[str]
) -> list[ProposedMeasurement]:
    found = []
    known = metrics()
    for item in items:
        if not isinstance(item, dict):
            continue
        key, value = item.get("metric"), _number(item.get("value"))
        if key not in known or value is None:
            continue
        unit = (item.get("unit") or "").strip().lower()
        # Without a unit, a body measurement is in the one chosen in Settings.
        imperial = unit in ("lb", "lbs", "pound", "pounds", "in", "inch", "inches", '"') or (
            not unit and weight_unit == "lb"
        )
        if key == "body_weight" and imperial:
            value *= KG_PER_LB
        elif key == "waist" and imperial:
            value *= CM_PER_INCH
        try:
            MeasurementIn(metric=key, value=value, date=day)
        except ValidationError:
            notes.append(f"Left out {known[key].name.lower()}: {item.get('value')} looks wrong.")
            continue
        found.append(ProposedMeasurement(metric=key, name=known[key].name, value=round(value, 3)))
    return found


def to_proposal(db: Session, user: User, form: dict[str, Any], default: dt.date) -> LogProposal:
    """What the model filled in, checked: what fits becomes the proposal, the rest a note."""
    notes: list[str] = []
    profile = get_profile(db, user)
    day = _date(form.get("date"), default, notes)
    library = {
        e.name.lower(): e
        for e in db.scalars(
            select(Exercise).where(Exercise.user_id == user.id, Exercise.archived.is_(False))
        )
    }
    workout = form.get("workout") if isinstance(form.get("workout"), dict) else {}
    sets = _sets(workout, library, notes)
    minutes = _number(workout.get("minutes"))
    activities = form.get("activities") if isinstance(form.get("activities"), list) else []
    measurements = form.get("measurements") if isinstance(form.get("measurements"), list) else []
    return LogProposal(
        date=day,
        workout=(
            ProposedWorkout(
                title=_text(workout.get("title"), 200),
                duration_s=round(minutes * 60) if minutes else None,
                sets=sets,
            )
            if sets
            else None
        ),
        activities=_activities(activities, day, profile.distance_unit, notes),
        measurements=_measurements(measurements, day, profile.weight_unit, notes),
        notes=notes,
    )
