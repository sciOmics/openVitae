"""Drafting one workout with the coach.

The server gathers the person's exercise library and their recent strength sets, and the coach's
model fills in one form with the workout it proposes; this checks it (exercises from the library
by name, the usual limits on each set) and turns it into template lines. Nothing is saved here:
the person starts the draft, or saves it as a template through the usual endpoint.
"""

import datetime as dt
from collections import defaultdict
from typing import Any, Literal

from pydantic import BaseModel, ValidationError
from sqlalchemy import select
from sqlalchemy.orm import Session

from openvitae.api.exercises import ExerciseOut
from openvitae.api.planning import _today
from openvitae.api.profile import get_profile
from openvitae.api.templates import TemplateItemIn
from openvitae.models import Activity, Exercise, StrengthSet, User, WorkoutTemplate

TOOL = "propose_workout"
TOOL_DESCRIPTION = "The workout proposed, for the person to start or save as a template."
KG_PER_LB = 0.45359237
HISTORY_WEEKS = 6
MAX_EXERCISES = 20
MAX_SETS = 10  # of one exercise
MAX_LINES = 100  # a template's limit
MAX_RECENT = 40  # exercises described from recent training
ENUM_LIMIT = 400  # exercises named as choices in the form, at most
KINDS = ("strength", "mobility", "rehab", "yoga")
WorkoutKind = Literal["strength", "mobility", "rehab", "yoga"]

DRAFTER = """\
You are the coach in openVitae. Draft one workout by calling {tool} once, following the
person's request. Use only exercises from their library below, by their names. For each
exercise give its number of sets and what one set asks for: reps for an exercise counted in
reps, seconds for one counted in time, metres for one counted in distance, and a weight in
{unit} for an exercise with weights (for two implements, the weight of one). Base the weights on
their recent sets, a little lighter when in doubt; leave a weight out when nothing suggests it.
Add a note to an exercise only when it helps, such as a cue or how to set up. Keep the name
short, and the summary to a sentence or two.

Exercise library (name: counted in; load):
{library}

Strength sets in the last {weeks} weeks (latest first):
{recent}

Templates they already have: {templates}"""


class DraftedLine(BaseModel):
    """One set of the drafted workout, as a template line."""

    exercise: ExerciseOut
    reps: int | None
    duration_s: float | None
    distance_m: float | None
    load_kg: float | None
    load_unit: Literal["kg", "lb"] | None
    implements: int | None
    level: str | None
    notes: str | None


class WorkoutDraft(BaseModel):
    name: str
    activity_type: WorkoutKind
    # The idea of the workout, in a sentence or two.
    summary: str | None
    items: list[DraftedLine]
    # What was left out or changed, in words.
    notes: list[str]


def _weight(kg: float, unit: str) -> str:
    return f"{round(kg / KG_PER_LB if unit == 'lb' else kg, 1):g} {unit}"


def _set_text(s: StrengthSet, unit: str) -> str:
    parts = []
    if s.reps is not None:
        parts.append(f"{s.reps} reps")
    if s.duration_s:
        parts.append(f"{round(s.duration_s)} s")
    if s.distance_m:
        parts.append(f"{round(s.distance_m)} m")
    if s.load_kg:
        parts.append(f"at {_weight(s.load_kg, unit)}")
    return " ".join(parts) or "done"


def _recent(db: Session, user: User, today: dt.date, unit: str) -> str:
    rows = db.execute(
        select(Activity.local_date, StrengthSet)
        .join(StrengthSet, StrengthSet.activity_id == Activity.id)
        .where(
            Activity.user_id == user.id,
            Activity.local_date > today - dt.timedelta(weeks=HISTORY_WEEKS),
        )
        .order_by(Activity.local_date.desc(), StrengthSet.position)
    ).all()
    # Each exercise's latest day: its sets, and how many days it was done.
    latest: dict[str, tuple[dt.date, list[StrengthSet]]] = {}
    days: defaultdict[str, set[dt.date]] = defaultdict(set)
    for day, done in rows:
        name = done.exercise.name
        days[name].add(day)
        if name not in latest:
            latest[name] = (day, [])
        if latest[name][0] == day:
            latest[name][1].append(done)
    lines = []
    for name, (day, sets) in list(latest.items())[:MAX_RECENT]:
        what = "; ".join(_set_text(s, unit) for s in sets)
        lines.append(f"- {name}, {day.isoformat()}: {what} ({len(days[name])} days in all)")
    return "\n".join(lines) or "- none logged"


def _library(db: Session, user: User) -> list[Exercise]:
    return list(
        db.scalars(
            select(Exercise)
            .where(Exercise.user_id == user.id, Exercise.archived.is_(False))
            .order_by(Exercise.name)
        )
    )


def drafter_instructions(db: Session, user: User) -> tuple[str, dict[str, Any]]:
    """The model's instructions, with the person's library and recent sets, and its form."""
    unit = get_profile(db, user).lifting_unit
    library = _library(db, user)
    templates = db.scalars(
        select(WorkoutTemplate.name)
        .where(WorkoutTemplate.user_id == user.id, WorkoutTemplate.archived.is_(False))
        .order_by(WorkoutTemplate.name)
    ).all()
    system = DRAFTER.format(
        tool=TOOL,
        unit="pounds" if unit == "lb" else "kilograms",
        weeks=HISTORY_WEEKS,
        library="\n".join(
            f"- {e.name}: {e.counts}; {e.load}"
            + (", per side" if e.per_side else "")
            + (f", {e.implements} at once" if e.load == "weight" and e.implements > 1 else "")
            for e in library
        )
        or "- none",
        recent=_recent(db, user, _today(db, user), unit),
        templates=", ".join(templates) or "none",
    )
    exercise: dict[str, Any] = {"type": "string", "description": "A name from the library"}
    if len(library) <= ENUM_LIMIT:
        exercise["enum"] = [e.name for e in library]
    line = {
        "type": "object",
        "properties": {
            "exercise": exercise,
            "sets": {"type": "integer", "minimum": 1, "maximum": MAX_SETS},
            "reps": {"type": "integer"},
            "seconds": {"type": "number"},
            "metres": {"type": "number"},
            "weight": {"type": "number", "description": f"in {unit}"},
            "note": {"type": "string"},
        },
        "required": ["exercise", "sets"],
    }
    schema = {
        "type": "object",
        "properties": {
            "name": {"type": "string"},
            "type": {"type": "string", "enum": list(KINDS)},
            "summary": {"type": "string", "description": "The idea of the workout, briefly"},
            "exercises": {"type": "array", "items": line},
        },
        "required": ["name", "exercises"],
    }
    return system, schema


def _text(value: Any, limit: int) -> str | None:
    if not isinstance(value, str):
        return None
    return value.strip()[:limit] or None


def _number(value: Any) -> float | None:
    if isinstance(value, bool) or not isinstance(value, int | float):
        return None
    return float(value) if value == value and value > 0 else None


def to_draft(db: Session, user: User, form: dict[str, Any]) -> WorkoutDraft:
    """What the model proposed, checked: what fits becomes the draft, the rest a note."""
    notes: list[str] = []
    unit = get_profile(db, user).lifting_unit
    library = {e.name.casefold(): e for e in _library(db, user)}
    items: list[DraftedLine] = []
    proposed = form.get("exercises") if isinstance(form.get("exercises"), list) else []
    if len(proposed) > MAX_EXERCISES:
        notes.append(f"Only the first {MAX_EXERCISES} exercises are kept.")
    for entry in proposed[:MAX_EXERCISES]:
        if not isinstance(entry, dict):
            continue
        name = entry.get("exercise")
        exercise = library.get(name.strip().casefold()) if isinstance(name, str) else None
        if exercise is None:
            notes.append(f"Left out {name}: it isn't in your exercise library.")
            continue
        sets = entry.get("sets")
        count = max(1, min(sets, MAX_SETS)) if isinstance(sets, int) else 1
        reps, seconds = _number(entry.get("reps")), _number(entry.get("seconds"))
        metres, weight = _number(entry.get("metres")), _number(entry.get("weight"))
        weighted = exercise.load == "weight" and weight is not None
        line = {
            "exercise_id": exercise.id,
            "reps": round(reps) if reps and exercise.counts == "reps" else None,
            "duration_s": round(seconds) if seconds and exercise.counts == "time" else None,
            "distance_m": round(metres, 1) if metres and exercise.counts == "distance" else None,
            "load_kg": round(weight * KG_PER_LB if unit == "lb" else weight, 2)
            if weighted
            else None,
            "load_unit": unit if weighted else None,
            "implements": exercise.implements if exercise.load == "weight" else None,
            "notes": _text(entry.get("note"), 500),
        }
        try:
            TemplateItemIn.model_validate(line)
        except ValidationError:
            notes.append(f"Left out {exercise.name}: its numbers look wrong.")
            continue
        if len(items) + count > MAX_LINES:
            notes.append(f"Left out {exercise.name}: a workout has {MAX_LINES} sets at most.")
            continue
        out = ExerciseOut.model_validate(exercise)
        for index in range(count):
            # The note once, on the first set, where the workout shows it.
            fields = {k: v for k, v in line.items() if k != "exercise_id"}
            fields["notes"] = line["notes"] if index == 0 else None
            items.append(DraftedLine(exercise=out, level=None, **fields))
    kind = form.get("type")
    return WorkoutDraft(
        name=_text(form.get("name"), 100) or "Coach's workout",
        activity_type=kind if kind in KINDS else "strength",
        summary=_text(form.get("summary"), 1000),
        items=items,
        notes=notes,
    )
