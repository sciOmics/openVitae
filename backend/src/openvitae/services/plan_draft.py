"""Drafting planned workouts with the coach.

The server gathers a compact picture (recent weeks of training, what's already planned, races
ahead, the strength templates) and the coach's model fills in one form with the workouts it
proposes; this checks them (dates in the window, known kinds of training, templates by name, the
usual limits). Nothing is planned here: the person picks what to keep, and the app adds it
through the usual endpoint.
"""

import datetime as dt
import uuid
from collections import defaultdict
from typing import Any

from pydantic import BaseModel, ValidationError
from sqlalchemy import select
from sqlalchemy.orm import Session

from openvitae.api.planning import PlannedIn, TimeOfDay
from openvitae.api.profile import get_profile
from openvitae.catalog import activity_types
from openvitae.models import Activity, PlannedWorkout, Race, User, WorkoutTemplate

TOOL = "propose_plan"
TOOL_DESCRIPTION = "The planned workouts proposed, for the person to choose from."
METRES = {"km": 1000.0, "mi": 1609.344}
HISTORY_WEEKS = 6
RACES_AHEAD_DAYS = 180
MAX_WORKOUTS = 60

DRAFTER = """\
You are the coach in openVitae. Draft planned workouts from {first} to {last} (both included)
by calling {tool} once, following the person's request. Build on their recent training below:
raise running volume gradually (about a tenth a week at most, with an easier week every third
or fourth), keep easy days easy and space out hard ones. Leave days that already have something
planned alone unless asked. Give distances in {unit}. When a strength session fits one of the
strength templates, use its name. Plan only what's asked; keep titles and notes short.

Recent training, a week at a time (oldest first):
{weeks}

Already planned from {first} to {last}:
{planned}

Races ahead:
{races}

Strength templates: {templates}"""


class DraftedWorkout(BaseModel):
    date: dt.date
    type: str
    title: str | None
    time_of_day: TimeOfDay
    template_id: uuid.UUID | None
    template: str | None
    target_distance_m: float | None
    target_duration_s: float | None
    notes: str | None


class PlanDraft(BaseModel):
    first: dt.date
    last: dt.date
    # The idea of the plan, in a sentence or two.
    summary: str | None
    workouts: list[DraftedWorkout]
    # What was left out or changed, in words.
    notes: list[str]


def _km(metres: float, unit: str) -> str:
    return f"{metres / METRES[unit]:.1f} {unit}"


def _weeks(db: Session, user: User, before: dt.date, unit: str) -> str:
    start = before - dt.timedelta(weeks=HISTORY_WEEKS)
    types = activity_types()
    by_week: dict[dt.date, dict[str, list[Activity]]] = defaultdict(lambda: defaultdict(list))
    for activity in db.scalars(
        select(Activity).where(
            Activity.user_id == user.id, Activity.local_date >= start, Activity.local_date < before
        )
    ):
        week = activity.local_date - dt.timedelta(days=activity.local_date.weekday())
        by_week[week][activity.type].append(activity)
    lines = []
    week = start - dt.timedelta(days=start.weekday())
    while week < before:
        parts = []
        for kind, sessions in sorted(by_week[week].items()):
            name = types[kind].name if kind in types else kind
            part = f"{name} {len(sessions)}x"
            distance = sum(a.distance_m or 0 for a in sessions)
            if distance:
                longest = max(a.distance_m or 0 for a in sessions)
                part += f" {_km(distance, unit)} (longest {_km(longest, unit)})"
            minutes = sum((a.duration_s or a.moving_s or 0) for a in sessions) / 60
            if minutes and not distance:
                part += f" {round(minutes)} min"
            parts.append(part)
        lines.append(f"- Week of {week.isoformat()}: " + ("; ".join(parts) or "nothing logged"))
        week += dt.timedelta(days=7)
    return "\n".join(lines)


def drafter_instructions(
    db: Session, user: User, first: dt.date, last: dt.date
) -> tuple[str, dict[str, Any]]:
    """The model's instructions, with the picture of the person's training, and its form."""
    unit = get_profile(db, user).distance_unit
    types = activity_types()
    planned = db.scalars(
        select(PlannedWorkout)
        .where(PlannedWorkout.user_id == user.id, PlannedWorkout.date.between(first, last))
        .order_by(PlannedWorkout.date)
    ).all()
    planned_lines = [
        f"- {p.date.isoformat()}: {types[p.type].name if p.type in types else p.type}"
        + (f", {p.title}" if p.title else "")
        + (f", {_km(p.target_distance_m, unit)}" if p.target_distance_m else "")
        for p in planned
    ]
    races = db.scalars(
        select(Race)
        .where(
            Race.user_id == user.id,
            Race.date >= first,
            Race.date <= first + dt.timedelta(days=RACES_AHEAD_DAYS),
        )
        .order_by(Race.date)
    ).all()
    race_lines = [
        f"- {r.date.isoformat()}: {r.name}"
        + (f" ({_km(r.distance_m, unit)})" if r.distance_m else "")
        for r in races
    ]
    templates = db.scalars(
        select(WorkoutTemplate.name)
        .where(WorkoutTemplate.user_id == user.id, WorkoutTemplate.archived.is_(False))
        .order_by(WorkoutTemplate.name)
    ).all()
    system = DRAFTER.format(
        first=first.isoformat(),
        last=last.isoformat(),
        tool=TOOL,
        unit="miles" if unit == "mi" else "kilometres",
        weeks=_weeks(db, user, first, unit),
        planned="\n".join(planned_lines) or "- nothing",
        races="\n".join(race_lines) or "- none",
        templates=", ".join(templates) or "none",
    )
    workout: dict[str, Any] = {
        "type": "object",
        "properties": {
            "date": {"type": "string", "description": "YYYY-MM-DD"},
            "type": {"type": "string", "enum": list(types)},
            "title": {"type": "string"},
            "time_of_day": {"type": "string", "enum": ["morning", "evening", "any"]},
            "distance": {"type": "number", "description": f"in {unit}"},
            "minutes": {"type": "number"},
            "notes": {"type": "string"},
        },
        "required": ["date", "type"],
    }
    if templates:
        workout["properties"]["template"] = {"type": "string", "enum": list(templates)}
    schema = {
        "type": "object",
        "properties": {
            "summary": {"type": "string", "description": "The idea of the plan, briefly"},
            "workouts": {"type": "array", "items": workout},
        },
        "required": ["workouts"],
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


def to_draft(
    db: Session, user: User, form: dict[str, Any], first: dt.date, last: dt.date
) -> PlanDraft:
    """What the model proposed, checked: what fits becomes the draft, the rest a note."""
    notes: list[str] = []
    unit = get_profile(db, user).distance_unit
    types = activity_types()
    templates = {
        t.name.lower(): t
        for t in db.scalars(
            select(WorkoutTemplate).where(
                WorkoutTemplate.user_id == user.id, WorkoutTemplate.archived.is_(False)
            )
        )
    }
    workouts: list[DraftedWorkout] = []
    items = form.get("workouts") if isinstance(form.get("workouts"), list) else []
    for item in items[:MAX_WORKOUTS]:
        if not isinstance(item, dict):
            continue
        try:
            day = dt.date.fromisoformat(str(item.get("date", "")).strip())
        except ValueError:
            continue
        if not first <= day <= last:
            notes.append(f"Left out a workout on {day.isoformat()}: outside the days asked for.")
            continue
        kind = item.get("type")
        if kind not in types:
            notes.append(f"Left out a workout of a kind openVitae doesn't know: {kind}.")
            continue
        template = None
        if isinstance(item.get("template"), str):
            template = templates.get(item["template"].strip().lower())
            if template is None:
                notes.append(f"No strength template is called {item['template']}.")
        distance, minutes = _number(item.get("distance")), _number(item.get("minutes"))
        time_of_day = item.get("time_of_day")
        drafted = DraftedWorkout(
            date=day,
            type=kind,
            title=_text(item.get("title"), 200),
            time_of_day=time_of_day if time_of_day in ("morning", "evening") else "any",
            template_id=template.id if template else None,
            template=template.name if template else None,
            target_distance_m=(
                round(distance * METRES[unit], 1) if distance and types[kind].has_distance else None
            ),
            target_duration_s=round(minutes * 60) if minutes else None,
            notes=_text(item.get("notes"), 2000),
        )
        try:
            PlannedIn.model_validate(drafted.model_dump(exclude={"template"}))
        except ValidationError:
            notes.append(f"Left out a workout on {day.isoformat()}: its numbers look wrong.")
            continue
        workouts.append(drafted)
    return PlanDraft(
        first=first,
        last=last,
        summary=_text(form.get("summary"), 1000),
        workouts=sorted(workouts, key=lambda w: (w.date, w.time_of_day != "morning")),
        notes=notes,
    )
