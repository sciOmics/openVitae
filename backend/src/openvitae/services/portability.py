"""Export all of a user's data as CSV files in a zip, and import the same files back.

Import rules: rows are matched by id (added when new, updated when they exist); exercises,
templates and supplements are also matched by name, so a fresh server's starter exercises are
adopted instead of duplicated; records from devices are also matched by source and external id.
Import never deletes. Every row is validated like an API request, and if any row fails, nothing
is saved.
"""

import csv
import datetime as dt
import functools
import io
import json
import re
import uuid
import zipfile
import zlib
from collections.abc import Callable, Iterable, Mapping
from dataclasses import dataclass, field
from pathlib import Path
from typing import IO, Any, Literal
from zoneinfo import ZoneInfo

from pydantic import BaseModel, ValidationError
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from openvitae import __version__
from openvitae.api.activities import ActivityIn
from openvitae.api.bag_workouts import BagWorkoutIn
from openvitae.api.catalog import ActivityTypeIn, MetricIn
from openvitae.api.charts import ChartIn
from openvitae.api.common import local_to_utc, utc_to_local_time
from openvitae.api.exercises import ExerciseIn
from openvitae.api.food import MEALS, NUTRIENTS, EntryIn, FoodIn
from openvitae.api.fuel import FuelIn
from openvitae.api.fuel_taken import AMOUNTS as FUEL_AMOUNTS
from openvitae.api.fuel_taken import TakenIn
from openvitae.api.gear import GearIn
from openvitae.api.goals import ALL_KIND_FIELDS, KIND_FIELDS, GoalIn, MilestoneIn
from openvitae.api.journal import JournalEntryIn
from openvitae.api.measurements import MeasurementIn
from openvitae.api.planning import PlanIn, PlannedIn, RaceIn, SlotIn
from openvitae.api.profile import ProfileUpdate, get_profile
from openvitae.api.recipes import IngredientIn, Makes
from openvitae.api.saved_meals import SavedMealItemIn
from openvitae.api.session_plans import SessionPlanIn, SessionPlanItemIn
from openvitae.api.supplements import IntakeIn, SupplementIn
from openvitae.api.symptoms import SymptomIn
from openvitae.api.technique_systems import SystemIn, SystemStepIn
from openvitae.api.techniques import CoveredIn, TechniqueIn
from openvitae.api.templates import TemplateIn, TemplateItemIn
from openvitae.api.workouts import SetIn
from openvitae.catalog import CUSTOM_PREFIX, custom_key, remember_user_metric, remember_user_type
from openvitae.ids import uuid7
from openvitae.models import (
    Activity,
    ActivityTechnique,
    BagWorkout,
    CustomActivityType,
    CustomMetric,
    Exercise,
    Food,
    FoodEntry,
    FuelProduct,
    FuelTaken,
    Gear,
    Goal,
    JournalEntry,
    MealPhoto,
    Measurement,
    Milestone,
    PlannedWorkout,
    Race,
    RecipeIngredient,
    SavedChart,
    SavedMeal,
    SavedMealItem,
    ScheduleSlot,
    SessionPlan,
    SessionPlanItem,
    StrengthSet,
    Supplement,
    SupplementIntake,
    Symptom,
    Technique,
    TechniqueSystem,
    TechniqueSystemStep,
    TemplateItem,
    TrainingPlan,
    User,
    WorkoutTemplate,
)
from openvitae.services.catalog import as_activity_type, as_metric
from openvitae.services.photos import MAX_PHOTO_BYTES, BadPhoto, clean_jpeg, photo_path
from openvitae.services.photos import remove as remove_photo
from openvitae.services.photos import store as store_photo
from openvitae.services.planning import link_activity

FORMAT = "openvitae-export"
FORMAT_VERSION = 1
MAX_ERRORS = 200
# What an uploaded .zip (an export, or a spreadsheet) may unpack to, all together.
MAX_UNPACKED_BYTES = 512 * 1024 * 1024
# Meal photos an export may hold, each a few hundred KB (see services.photos).
MAX_PHOTOS = 100_000

README = """openVitae export
================

Each .csv file holds one kind of record, with a header row. Open them in any spreadsheet app.

- Dates are YYYY-MM-DD and times HH:MM:SS, local to the row's time zone. In the hour repeated
  when clocks go back, the second time round also gives its UTC offset (01:30:00-05:00).
- Measured values are in SI units, named in the column: _m (metres), _s (seconds),
  _kg (kilograms, per implement for strength sets), _c (degrees Celsius).
  measurements.csv values are in each metric's unit: body_weight kg, body_fat %, waist cm,
  resting_hr bpm, hrv ms, sleep_duration hours, vo2max ml/kg/min, steps a count; scores
  (sleep_score, training_readiness, body_battery, stress) are out of 100.
- id columns link the files together, e.g. strength_sets.activity_id -> activities.id.
- List and detail columns (default_for, aliases, extra, tags, muscles, secondary_muscles,
  spec, fuel_plan, links) hold JSON.
- strength_sets.csv rates how hard a set was in one of three columns, or none: rir as reps
  left in the tank (0 is to failure, 4 is four or more), rpe out of 10, or feel as easy,
  moderate or hard. exercises.csv effort says which an exercise uses (rir, rpe, feel or
  none; empty follows profile.csv effort_scale), and rest_s its rest after a set in seconds
  (0 for none; empty follows profile.csv rest_s).
- techniques.csv lists each entry after the one it sits under (parent_id).
- schedule.csv weekdays are numbered 0 (Monday) to 6 (Sunday).
- planned_workouts.csv linked_by_hand is true for a link to an activity made by hand, which
  stays when the activity's day or kind changes.
- Recipes are foods with "makes" (how many servings); recipe_ingredients.csv lists what goes
  in them, with the numbers for the amount used.
- saved_meal_items.csv lists the foods of each saved meal (saved_meal_id), with the numbers
  for the amount, kept for when the food is gone.
- Text starting with =, +, -, @ or ' then one of those has a ' in front, so a spreadsheet app
  shows it as text instead of running it as a formula. Importing takes the ' off again.

To restore or move your data, import this .zip (or any single .csv from it) in
Settings -> Your data. Rows are matched by id, so importing the same file twice changes nothing.
Rows without an id are added as new records. Import never deletes anything.

Meal photos are included only when asked for on export: then meal_photos.csv lists them and
the photos/ folder holds them as JPEG files, named by id.

Recordings from devices (FIT, GPX and TCX files) aren't included: they stay in the server's
data folder (files/). After a restore, put the original files in the import folder, and their
laps and samples are attached to the restored activities again.

Passwords and two-factor secrets are never exported.
"""


class RowError(Exception):
    pass


@dataclass
class TableReport:
    added: int = 0
    updated: int = 0
    unchanged: int = 0
    rejected: int = 0


@dataclass
class ImportReport:
    tables: dict[str, TableReport] = field(default_factory=dict)
    errors: list[dict[str, Any]] = field(default_factory=list)
    error_count: int = 0


@dataclass
class Context:
    db: Session
    user: User
    # Imported id -> the id of the matching record here (for rows matched by name or source).
    id_map: dict[uuid.UUID, uuid.UUID] = field(default_factory=dict)
    # Activities added or updated, to link to the plan once everything is in.
    activities: list[uuid.UUID] = field(default_factory=list)
    # Meal photos in the upload ("photos/<id>.jpg"), read when their row is, and where they go.
    photos: Mapping[str, Callable[[], bytes]] = field(default_factory=dict)
    files_dir: Path | None = None
    dry_run: bool = True
    # Photos written by this import, removed again if it's rolled back.
    written: list[str] = field(default_factory=list)


# --- Writing -------------------------------------------------------------------------------


# Text that a spreadsheet app would take for a formula, and run, when the file is opened in it:
# it's written with a ' in front, which the app shows as text, and importing takes one off. Text
# already starting with ' and a formula character gets one more, so a round trip changes nothing.
FORMULA_LIKE = re.compile(r"'*[=+\-@\t\r]")


def _cell(value: Any) -> str:
    if value is None:
        return ""
    if isinstance(value, str) and FORMULA_LIKE.match(value):
        return f"'{value}"
    if isinstance(value, bool):
        return "true" if value else "false"
    if isinstance(value, (list, dict)):
        return json.dumps(value, ensure_ascii=False)
    if isinstance(value, (dt.date, dt.time, dt.datetime)):
        return value.isoformat()
    return str(value)


def _local(instant: dt.datetime | None, timezone: str | None) -> str | None:
    """The local time of day; with its UTC offset in the hour repeated when clocks go back,
    where the time alone could be either."""
    time = utc_to_local_time(instant, timezone)
    if time is None or instant is None:
        return None
    if time.fold:
        local = instant.astimezone(ZoneInfo(timezone or "UTC"))
        return local.timetz().replace(tzinfo=dt.timezone(local.utcoffset())).isoformat()
    return time.isoformat()


# --- Reading -------------------------------------------------------------------------------


def _clean(raw: dict[str | None, Any], json_columns: Iterable[str] = ()) -> dict[str, Any]:
    """Blank cells become None and JSON columns are parsed. Extra columns are ignored."""
    row: dict[str, Any] = {}
    for key, value in raw.items():
        if key is None:  # cells beyond the header (ragged rows)
            continue
        key = key.strip()
        value = value.strip() if isinstance(value, str) else value
        if isinstance(value, str) and value.startswith("'") and FORMULA_LIKE.match(value[1:]):
            value = value[1:]  # written as text for spreadsheet apps (see _cell)
        row[key] = None if value == "" else value
    for column in json_columns:
        if row.get(column) is not None:
            try:
                row[column] = json.loads(row[column])
            except json.JSONDecodeError as error:
                raise RowError(f"{column}: not valid JSON") from error
    return row


def _uuid(value: Any, column: str) -> uuid.UUID | None:
    if value is None:
        return None
    try:
        return uuid.UUID(str(value))
    except ValueError as error:
        raise RowError(f"{column}: not a valid id") from error


def _validated[M: BaseModel](model: type[M], row: dict[str, Any]) -> M:
    try:
        return model.model_validate(row)
    except ValidationError as error:
        first = error.errors()[0]
        where = ".".join(str(part) for part in first["loc"]) or "row"
        raise RowError(f"{where}: {first['msg']}") from None


def _owned(ctx: Context, model: type, value: uuid.UUID | None, what: str) -> uuid.UUID | None:
    """Resolve a reference to a record of this user (possibly one imported moments ago)."""
    if value is None:
        return None
    actual = ctx.id_map.get(value, value)
    record = ctx.db.get(model, actual)
    owner = getattr(record, "user_id", None)
    if record is None or (owner is not None and owner != ctx.user.id):
        raise RowError(f"unknown {what} {value}")
    return actual


def _upsert(
    ctx: Context,
    model: type,
    row_id: uuid.UUID | None,
    values: dict[str, Any],
    *,
    owner: Callable[[Any], uuid.UUID] | None = None,
    match: Any = None,
) -> Literal["added", "updated", "unchanged"]:
    """Add or update one record. ``match`` is an extra condition for finding an existing record
    (e.g. same name) when the id isn't known here. Child records without their own ``user_id``
    (sets, template lines) pass ``owner`` to find whose they are through their parent."""
    owned = owner is None
    whose = owner or (lambda r: r.user_id)
    new_id = row_id
    record = ctx.db.get(model, row_id) if row_id else None
    if record is not None and whose(record) != ctx.user.id:
        # Another account's id: the same file imported by two people, or ids made the same way
        # for everyone (a workbook's, the demo's). This account's copy gets an id of its own,
        # the same each time, and nothing says the other exists.
        new_id = uuid.uuid5(ctx.user.id, str(row_id))
        ctx.id_map[row_id] = new_id
        record = ctx.db.get(model, new_id)
        if record is not None and whose(record) != ctx.user.id:
            raise RowError(f"id {row_id} can't be used")
    if record is None and match is not None:
        record = ctx.db.scalar(select(model).where(model.user_id == ctx.user.id, match))
    if record is None:
        extra = {"user_id": ctx.user.id} if owned else {}
        ctx.db.add(model(id=new_id or uuid7(), **extra, **values))
        ctx.db.flush()
        return "added"
    if row_id and record.id != row_id:
        ctx.id_map[row_id] = record.id
    if all(getattr(record, key) == value for key, value in values.items()):
        return "unchanged"
    for key, value in values.items():
        setattr(record, key, value)
    ctx.db.flush()
    return "updated"


def _by_name(model: type, name: str):
    return func.lower(model.name) == name.strip().lower()


def _by_source(model: type, source: str, external_id: str | None):
    if not external_id:
        return None
    return (model.source == source) & (model.external_id == external_id)


# --- Tables ----------------------------------------------------------------------------------


@dataclass(frozen=True)
class Table:
    file: str
    columns: list[str]
    rows: Callable[[Session, User], Iterable[dict[str, Any]]]
    load: Callable[[Context, dict[str, Any]], str]


def _profile_rows(db: Session, user: User):
    p = get_profile(db, user)
    yield {
        "display_name": user.display_name,
        "height_m": p.height_m,
        "birth_date": p.birth_date,
        "max_hr": p.max_hr,
        "timezone": p.timezone,
        "distance_unit": p.distance_unit,
        "weight_unit": p.weight_unit,
        "lifting_unit": p.lifting_unit,
        "temperature_unit": p.temperature_unit,
        "week_start": p.week_start,
        "weather_lookup": p.weather_lookup,
        "calorie_target": p.calorie_target,
        "protein_target_g": p.protein_target_g,
        "carbs_target_g": p.carbs_target_g,
        "fat_target_g": p.fat_target_g,
        "onboarded": p.onboarded,
        "theme": p.theme,
        "discipline_colors": p.discipline_colors,
        "hidden_features": p.hidden_features or [],
        "hidden_metrics": p.hidden_metrics or [],
        "effort_scale": p.effort_scale,
        "rest_s": p.rest_s,
    }


def _profile_load(ctx: Context, row: dict[str, Any]) -> str:
    body = _validated(ProfileUpdate, row)
    profile = get_profile(ctx.db, ctx.user)
    values = body.model_dump(exclude_none=True, exclude={"display_name"})
    changed = any(getattr(profile, k) != v for k, v in values.items())
    for key, value in values.items():
        setattr(profile, key, value)
    if body.display_name and body.display_name != ctx.user.display_name:
        ctx.user.display_name = body.display_name
        changed = True
    return "updated" if changed else "unchanged"


CUSTOM_TYPE_FIELDS = [*ActivityTypeIn.model_fields, "archived"]


def _custom_type_rows(db: Session, user: User):
    rows = db.scalars(
        select(CustomActivityType)
        .where(CustomActivityType.user_id == user.id)
        .order_by(CustomActivityType.key)
    )
    for row in rows:
        yield {"id": row.id, "key": row.key, **{f: getattr(row, f) for f in CUSTOM_TYPE_FIELDS}}


def _custom_key(row: dict[str, Any], name: str) -> str:
    key = row.get("key") or custom_key(name)
    if not key.startswith(CUSTOM_PREFIX) or len(key) > 32:
        raise RowError(f"key: your own keys start with {CUSTOM_PREFIX!r}")
    return key


def _custom_type_load(ctx: Context, row: dict[str, Any]) -> str:
    row_id = _uuid(row.get("id"), "id")
    body = _validated(ActivityTypeIn, row)
    key = _custom_key(row, body.name)
    values = {"key": key, **body.model_dump(), "archived": _flag(row.get("archived"))}
    outcome = _upsert(ctx, CustomActivityType, row_id, values, match=CustomActivityType.key == key)
    saved = ctx.db.scalar(
        select(CustomActivityType).where(
            CustomActivityType.user_id == ctx.user.id, CustomActivityType.key == key
        )
    )
    remember_user_type(as_activity_type(saved))  # rows below may use it
    return outcome


CUSTOM_METRIC_FIELDS = [*MetricIn.model_fields, "archived"]


def _custom_metric_rows(db: Session, user: User):
    rows = db.scalars(
        select(CustomMetric).where(CustomMetric.user_id == user.id).order_by(CustomMetric.key)
    )
    for row in rows:
        yield {"id": row.id, "key": row.key, **{f: getattr(row, f) for f in CUSTOM_METRIC_FIELDS}}


def _custom_metric_load(ctx: Context, row: dict[str, Any]) -> str:
    row_id = _uuid(row.get("id"), "id")
    body = _validated(MetricIn, row)
    key = _custom_key(row, body.name)
    values = {"key": key, **body.model_dump(), "archived": _flag(row.get("archived"))}
    outcome = _upsert(ctx, CustomMetric, row_id, values, match=CustomMetric.key == key)
    saved = ctx.db.scalar(
        select(CustomMetric).where(CustomMetric.user_id == ctx.user.id, CustomMetric.key == key)
    )
    remember_user_metric(as_metric(saved))
    return outcome


def _flag(value: Any) -> bool:
    return str(value).strip().lower() in {"true", "1", "yes"}


EXERCISE_FIELDS = list(ExerciseIn.model_fields)


def _exercise_rows(db: Session, user: User):
    for e in db.scalars(
        select(Exercise).where(Exercise.user_id == user.id).order_by(Exercise.name)
    ):
        yield {"id": e.id, **{f: getattr(e, f) for f in EXERCISE_FIELDS}}


def _exercise_load(ctx: Context, row: dict[str, Any]) -> str:
    row_id = _uuid(row.get("id"), "id")
    body = _validated(ExerciseIn, row)
    return _upsert(ctx, Exercise, row_id, body.model_dump(), match=_by_name(Exercise, body.name))


GEAR_FIELDS = list(GearIn.model_fields)


def _gear_rows(db: Session, user: User):
    for g in db.scalars(select(Gear).where(Gear.user_id == user.id).order_by(Gear.name)):
        yield {"id": g.id, **{f: getattr(g, f) for f in GEAR_FIELDS}}


def _gear_load(ctx: Context, row: dict[str, Any]) -> str:
    row_id = _uuid(row.get("id"), "id")
    body = _validated(
        GearIn,
        {**row, "default_for": row.get("default_for") or [], "aliases": row.get("aliases") or []},
    )
    return _upsert(ctx, Gear, row_id, body.model_dump())


TEMPLATE_FIELDS = ["name", "activity_type", "rotation_group", "notes", "archived"]


def _template_rows(db: Session, user: User):
    for t in db.scalars(
        select(WorkoutTemplate)
        .where(WorkoutTemplate.user_id == user.id)
        .order_by(WorkoutTemplate.name)
    ):
        yield {"id": t.id, **{f: getattr(t, f) for f in TEMPLATE_FIELDS}}


def _template_load(ctx: Context, row: dict[str, Any]) -> str:
    row_id = _uuid(row.get("id"), "id")
    body = _validated(TemplateIn, {**row, "items": []})
    values = body.model_dump(include=set(TEMPLATE_FIELDS))
    return _upsert(ctx, WorkoutTemplate, row_id, values, match=_by_name(WorkoutTemplate, body.name))


ITEM_VALUES = [
    "reps",
    "duration_s",
    "distance_m",
    "load_kg",
    "load_unit",
    "implements",
    "level",
    "notes",
]


def _item_rows(db: Session, user: User):
    items = db.scalars(
        select(TemplateItem)
        .join(WorkoutTemplate, TemplateItem.template_id == WorkoutTemplate.id)
        .where(WorkoutTemplate.user_id == user.id)
        .order_by(TemplateItem.template_id, TemplateItem.position)
    )
    for i in items:
        yield {
            "id": i.id,
            "template_id": i.template_id,
            "position": i.position,
            "exercise_id": i.exercise_id,
            **{f: getattr(i, f) for f in ITEM_VALUES},
        }


def _item_load(ctx: Context, row: dict[str, Any]) -> str:
    row_id = _uuid(row.get("id"), "id")
    body = _validated(TemplateItemIn, {**row, "id": None})
    template_id = _owned(
        ctx, WorkoutTemplate, _uuid(row.get("template_id"), "template_id"), "template"
    )
    if template_id is None:
        raise RowError("template_id is required")
    values = {
        "template_id": template_id,
        "position": int(row.get("position") or 0),
        "exercise_id": _owned(ctx, Exercise, body.exercise_id, "exercise"),
        **body.model_dump(include=set(ITEM_VALUES)),
    }
    return _upsert(
        ctx,
        TemplateItem,
        row_id,
        values,
        owner=lambda item: ctx.db.get(WorkoutTemplate, item.template_id).user_id,
    )


ACTIVITY_PLAIN = [
    "type",
    "title",
    "duration_s",
    "moving_s",
    "distance_m",
    "elevation_gain_m",
    "elevation_loss_m",
    "start_altitude_m",
    "avg_hr",
    "max_hr",
    "recovery_hr",
    "avg_cadence",
    "calories",
    "rpe",
    "temperature_c",
    "humidity_pct",
    "location",
    "terrain",
    "notes",
    "extra",
]


def _activity_rows(db: Session, user: User):
    for a in db.scalars(
        select(Activity)
        .where(Activity.user_id == user.id)
        .order_by(Activity.local_date, Activity.start_at)
    ):
        yield {
            "id": a.id,
            "date": a.local_date,
            "start_time": _local(a.start_at, a.timezone),
            "timezone": a.timezone,
            **{f: getattr(a, f) for f in ACTIVITY_PLAIN},
            "gear_id": a.gear_id,
            "template_id": a.template_id,
            "source": a.source,
            "external_id": a.external_id,
        }


def _activity_load(ctx: Context, row: dict[str, Any]) -> str:
    row_id = _uuid(row.get("id"), "id")
    body = _validated(ActivityIn, {**row, "id": None, "extra": row.get("extra") or {}})
    timezone = body.timezone or get_profile(ctx.db, ctx.user).timezone
    source = row.get("source") or "manual"
    values = {
        **body.model_dump(include=set(ACTIVITY_PLAIN)),
        "local_date": body.date,
        "start_at": local_to_utc(body.date, body.start_time, timezone),
        "timezone": timezone,
        "gear_id": _owned(ctx, Gear, body.gear_id, "gear"),
        "template_id": _owned(
            ctx, WorkoutTemplate, _uuid(row.get("template_id"), "template_id"), "template"
        ),
        "source": source,
        "external_id": row.get("external_id"),
    }
    row_id = row_id or uuid7()
    outcome = _upsert(
        ctx, Activity, row_id, values, match=_by_source(Activity, source, row.get("external_id"))
    )
    ctx.activities.append(ctx.id_map.get(row_id, row_id))
    return outcome


def _link_to_plan(ctx: Context) -> None:
    """Link the activities brought in to planned workouts they fulfil, as logging them would.
    One the import linked already (its planned_workouts.csv) keeps that link."""
    linked = set(
        ctx.db.scalars(
            select(PlannedWorkout.activity_id).where(
                PlannedWorkout.user_id == ctx.user.id, PlannedWorkout.activity_id.is_not(None)
            )
        )
    )
    for activity_id in dict.fromkeys(ctx.activities):
        activity = ctx.db.get(Activity, activity_id)
        if activity is not None and activity_id not in linked:
            link_activity(ctx.db, activity)


SET_VALUES = [
    "reps",
    "duration_s",
    "distance_m",
    "load_kg",
    "load_unit",
    "implements",
    "level",
    "per_side",
    "notes",
    "rir",
    "rpe",
    "feel",
]


def _set_rows(db: Session, user: User):
    sets = db.scalars(
        select(StrengthSet)
        .join(Activity, StrengthSet.activity_id == Activity.id)
        .where(Activity.user_id == user.id)
        .order_by(Activity.local_date, StrengthSet.activity_id, StrengthSet.position)
    )
    for s in sets:
        yield {
            "id": s.id,
            "activity_id": s.activity_id,
            "position": s.position,
            "exercise_id": s.exercise_id,
            "template_item_id": s.template_item_id,
            **{f: getattr(s, f) for f in SET_VALUES},
        }


def _set_load(ctx: Context, row: dict[str, Any]) -> str:
    row_id = _uuid(row.get("id"), "id")
    body = _validated(SetIn, row)
    activity_id = _owned(ctx, Activity, _uuid(row.get("activity_id"), "activity_id"), "activity")
    if activity_id is None:
        raise RowError("activity_id is required")
    item_id = body.template_item_id
    if item_id is not None:
        item_id = ctx.id_map.get(item_id, item_id)
        item = ctx.db.get(TemplateItem, item_id)
        template = ctx.db.get(WorkoutTemplate, item.template_id) if item else None
        if template is None or template.user_id != ctx.user.id:
            raise RowError(f"unknown template line {body.template_item_id}")
    values = {
        "activity_id": activity_id,
        "position": int(row.get("position") or 0),
        "exercise_id": _owned(ctx, Exercise, body.exercise_id, "exercise"),
        "template_item_id": item_id,
        **body.model_dump(include=set(SET_VALUES)),
    }
    return _upsert(
        ctx,
        StrengthSet,
        row_id,
        values,
        owner=lambda done: ctx.db.get(Activity, done.activity_id).user_id,
    )


def _measurement_rows(db: Session, user: User):
    for m in db.scalars(
        select(Measurement)
        .where(Measurement.user_id == user.id)
        .order_by(Measurement.local_date, Measurement.metric)
    ):
        yield {
            "id": m.id,
            "metric": m.metric,
            "value": m.value,
            "date": m.local_date,
            "time": _local(m.measured_at, m.timezone),
            "timezone": m.timezone,
            "note": m.note,
            "source": m.source,
            "external_id": m.external_id,
        }


def _measurement_load(ctx: Context, row: dict[str, Any]) -> str:
    row_id = _uuid(row.get("id"), "id")
    body = _validated(MeasurementIn, {**row, "id": None})
    timezone = body.timezone or get_profile(ctx.db, ctx.user).timezone
    source = row.get("source") or "manual"
    values = {
        "metric": body.metric,
        "value": body.value,
        "local_date": body.date,
        "measured_at": local_to_utc(body.date, body.time, timezone),
        "timezone": timezone,
        "note": body.note,
        "source": source,
        "external_id": row.get("external_id"),
    }
    match = _by_source(Measurement, source, row.get("external_id"))
    return _upsert(ctx, Measurement, row_id, values, match=match)


SUPPLEMENT_FIELDS = list(SupplementIn.model_fields)


def _supplement_rows(db: Session, user: User):
    for s in db.scalars(
        select(Supplement).where(Supplement.user_id == user.id).order_by(Supplement.name)
    ):
        yield {"id": s.id, **{f: getattr(s, f) for f in SUPPLEMENT_FIELDS}}


def _supplement_load(ctx: Context, row: dict[str, Any]) -> str:
    row_id = _uuid(row.get("id"), "id")
    body = _validated(SupplementIn, row)
    return _upsert(
        ctx, Supplement, row_id, body.model_dump(), match=_by_name(Supplement, body.name)
    )


def _intake_rows(db: Session, user: User):
    intakes = db.scalars(
        select(SupplementIntake)
        .where(SupplementIntake.user_id == user.id)
        .order_by(SupplementIntake.local_date, SupplementIntake.created_at)
    )
    for i in intakes:
        yield {
            "id": i.id,
            "supplement_id": i.supplement_id,
            "date": i.local_date,
            "time": _local(i.taken_at, i.timezone),
            "timezone": i.timezone,
            "amount": i.amount,
            "note": i.note,
            "source": i.source,
            "external_id": i.external_id,
        }


def _intake_load(ctx: Context, row: dict[str, Any]) -> str:
    row_id = _uuid(row.get("id"), "id")
    body = _validated(IntakeIn, {**row, "id": None})
    supplement_id = _owned(ctx, Supplement, body.supplement_id, "supplement")
    if body.date is None or body.amount is None:
        raise RowError("date and amount are required")
    timezone = body.timezone or get_profile(ctx.db, ctx.user).timezone
    source = row.get("source") or "manual"
    values = {
        "supplement_id": supplement_id,
        "local_date": body.date,
        "taken_at": local_to_utc(body.date, body.time, timezone),
        "timezone": timezone,
        "amount": body.amount,
        "note": body.note,
        "source": source,
        "external_id": row.get("external_id"),
    }
    match = _by_source(SupplementIntake, source, row.get("external_id"))
    return _upsert(ctx, SupplementIntake, row_id, values, match=match)


RACE_FIELDS = [f for f in RaceIn.model_fields if f != "activity_id"]


def _race_rows(db: Session, user: User):
    for r in db.scalars(select(Race).where(Race.user_id == user.id).order_by(Race.date)):
        yield {"id": r.id, **{f: getattr(r, f) for f in RACE_FIELDS}, "activity_id": r.activity_id}


def _race_load(ctx: Context, row: dict[str, Any]) -> str:
    row_id = _uuid(row.get("id"), "id")
    body = _validated(RaceIn, row)
    plan = body.fuel_plan.model_dump(mode="json") if body.fuel_plan else None
    if plan is not None:
        # Only this account's products; a plan left with none is dropped.
        ids = [ctx.id_map.get(uuid.UUID(p), uuid.UUID(p)) for p in plan["products"]]
        owned = set(
            ctx.db.scalars(
                select(FuelProduct.id).where(
                    FuelProduct.id.in_(ids), FuelProduct.user_id == ctx.user.id
                )
            )
        )
        plan["products"] = [str(i) for i in ids if i in owned]
        plan = plan if plan["products"] else None
    values = {
        **body.model_dump(include=set(RACE_FIELDS) - {"fuel_plan"}),
        "fuel_plan": plan,
        "activity_id": _owned(ctx, Activity, body.activity_id, "activity"),
    }
    return _upsert(ctx, Race, row_id, values)


PLAN_FIELDS = ["name", "notes", "archived"]


def _plan_rows(db: Session, user: User):
    for plan in db.scalars(
        select(TrainingPlan).where(TrainingPlan.user_id == user.id).order_by(TrainingPlan.name)
    ):
        yield {
            "id": plan.id,
            **{f: getattr(plan, f) for f in PLAN_FIELDS},
            "goal_race_id": plan.goal_race_id,
        }


def _plan_load(ctx: Context, row: dict[str, Any]) -> str:
    row_id = _uuid(row.get("id"), "id")
    body = _validated(PlanIn, row)
    values = {
        **body.model_dump(include=set(PLAN_FIELDS)),
        "goal_race_id": _owned(ctx, Race, body.goal_race_id, "race"),
    }
    return _upsert(ctx, TrainingPlan, row_id, values)


PLANNED_VALUES = [
    "date",
    "time_of_day",
    "type",
    "title",
    "target_distance_m",
    "target_duration_s",
    "notes",
    "tags",
    "manual_status",
]


def _planned_rows(db: Session, user: User):
    planned = db.scalars(
        select(PlannedWorkout)
        .where(PlannedWorkout.user_id == user.id)
        .order_by(PlannedWorkout.date, PlannedWorkout.created_at)
    )
    for p in planned:
        yield {
            "id": p.id,
            "plan_id": p.plan_id,
            **{f: getattr(p, f) for f in PLANNED_VALUES},
            "template_id": p.template_id,
            "activity_id": p.activity_id,
            "linked_by_hand": p.linked_by_hand,
        }


def _planned_load(ctx: Context, row: dict[str, Any]) -> str:
    row_id = _uuid(row.get("id"), "id")
    body = _validated(PlannedIn, {**row, "id": None, "tags": row.get("tags") or []})
    activity_id = _owned(ctx, Activity, _uuid(row.get("activity_id"), "activity_id"), "activity")
    if activity_id is not None:
        holder = ctx.db.scalar(
            select(PlannedWorkout.id).where(PlannedWorkout.activity_id == activity_id)
        )
        if holder is not None and holder != row_id:
            raise RowError(f"activity {activity_id} already fulfils another planned workout")
    values = {
        **body.model_dump(include=set(PLANNED_VALUES)),
        "plan_id": _owned(ctx, TrainingPlan, body.plan_id, "plan"),
        "template_id": _owned(ctx, WorkoutTemplate, body.template_id, "template"),
        "activity_id": activity_id,
        "linked_by_hand": activity_id is not None and _flag(row.get("linked_by_hand")),
    }
    return _upsert(ctx, PlannedWorkout, row_id, values)


SLOT_FIELDS = [f for f in SlotIn.model_fields if f != "template_id"]


def _slot_rows(db: Session, user: User):
    slots = db.scalars(
        select(ScheduleSlot)
        .where(ScheduleSlot.user_id == user.id)
        .order_by(ScheduleSlot.weekday, ScheduleSlot.created_at)
    )
    for slot in slots:
        yield {
            "id": slot.id,
            **{f: getattr(slot, f) for f in SLOT_FIELDS},
            "template_id": slot.template_id,
        }


def _slot_load(ctx: Context, row: dict[str, Any]) -> str:
    row_id = _uuid(row.get("id"), "id")
    body = _validated(SlotIn, row)
    values = {
        **body.model_dump(include=set(SLOT_FIELDS)),
        "template_id": _owned(ctx, WorkoutTemplate, body.template_id, "template"),
    }
    return _upsert(ctx, ScheduleSlot, row_id, values)


GOAL_FIELDS = [f for f in GoalIn.model_fields if f not in ("exercise_id", "race_id")]


def _goal_rows(db: Session, user: User):
    for goal in db.scalars(select(Goal).where(Goal.user_id == user.id).order_by(Goal.created_at)):
        yield {
            "id": goal.id,
            **{f: getattr(goal, f) for f in GOAL_FIELDS},
            "exercise_id": goal.exercise_id,
            "race_id": goal.race_id,
        }


def _goal_load(ctx: Context, row: dict[str, Any]) -> str:
    row_id = _uuid(row.get("id"), "id")
    body = _validated(GoalIn, row)
    values = {
        **body.model_dump(include=set(GOAL_FIELDS)),
        "exercise_id": _owned(ctx, Exercise, body.exercise_id, "exercise"),
        "race_id": _owned(ctx, Race, body.race_id, "race"),
    }
    # Like a goal saved in the app: only its kind's fields are kept.
    for name in ALL_KIND_FIELDS - set(KIND_FIELDS[body.kind]):
        values[name] = None
    if values["start_date"] is None:
        values["start_date"] = dt.date.today()
    return _upsert(ctx, Goal, row_id, values)


MILESTONE_FIELDS = list(MilestoneIn.model_fields)


def _milestone_rows(db: Session, user: User):
    milestones = db.scalars(
        select(Milestone).where(Milestone.user_id == user.id).order_by(Milestone.date)
    )
    for milestone in milestones:
        yield {"id": milestone.id, **{f: getattr(milestone, f) for f in MILESTONE_FIELDS}}


def _milestone_load(ctx: Context, row: dict[str, Any]) -> str:
    row_id = _uuid(row.get("id"), "id")
    body = _validated(MilestoneIn, row)
    return _upsert(ctx, Milestone, row_id, body.model_dump())


FUEL_FIELDS = list(FuelIn.model_fields)


def _fuel_rows(db: Session, user: User):
    products = db.scalars(
        select(FuelProduct).where(FuelProduct.user_id == user.id).order_by(FuelProduct.created_at)
    )
    for product in products:
        yield {"id": product.id, **{f: getattr(product, f) for f in FUEL_FIELDS}}


def _fuel_load(ctx: Context, row: dict[str, Any]) -> str:
    row_id = _uuid(row.get("id"), "id")
    return _upsert(ctx, FuelProduct, row_id, _validated(FuelIn, row).model_dump())


SYMPTOM_FIELDS = [f for f in SymptomIn.model_fields if f != "activity_id"]


def _symptom_rows(db: Session, user: User):
    symptoms = db.scalars(
        select(Symptom).where(Symptom.user_id == user.id).order_by(Symptom.started_on)
    )
    for symptom in symptoms:
        yield {
            "id": symptom.id,
            **{f: getattr(symptom, f) for f in SYMPTOM_FIELDS},
            "activity_id": symptom.activity_id,
        }


def _symptom_load(ctx: Context, row: dict[str, Any]) -> str:
    row_id = _uuid(row.get("id"), "id")
    body = _validated(SymptomIn, row)
    values = {
        **body.model_dump(include=set(SYMPTOM_FIELDS)),
        "activity_id": _owned(ctx, Activity, body.activity_id, "activity"),
    }
    return _upsert(ctx, Symptom, row_id, values)


def _journal_rows(db: Session, user: User):
    entries = db.scalars(
        select(JournalEntry)
        .where(JournalEntry.user_id == user.id)
        .order_by(JournalEntry.date, JournalEntry.created_at)
    )
    for entry in entries:
        yield {"id": entry.id, "date": entry.date, "text": entry.text}


def _journal_load(ctx: Context, row: dict[str, Any]) -> str:
    row_id = _uuid(row.get("id"), "id")
    return _upsert(ctx, JournalEntry, row_id, _validated(JournalEntryIn, row).model_dump())


TECHNIQUE_FIELDS = ["discipline", "name", "kind", "level", "notes", "links", "archived"]


def _technique_rows(db: Session, user: User):
    techniques = list(
        db.scalars(
            select(Technique).where(Technique.user_id == user.id).order_by(Technique.position)
        )
    )
    # Parents before what's under them, so an import finds them.
    children: dict[uuid.UUID | None, list[Technique]] = {}
    for technique in techniques:
        children.setdefault(technique.parent_id, []).append(technique)
    known = {t.id for t in techniques}
    queue = [t for t in techniques if t.parent_id is None or t.parent_id not in known]
    while queue:
        technique = queue.pop(0)
        yield {
            "id": technique.id,
            "parent_id": technique.parent_id,
            "position": technique.position,
            **{f: getattr(technique, f) for f in TECHNIQUE_FIELDS},
        }
        queue.extend(children.get(technique.id, []))


def _technique_load(ctx: Context, row: dict[str, Any]) -> str:
    row_id = _uuid(row.get("id"), "id")
    body = _validated(TechniqueIn, {**row, "parent_id": None})
    values = {
        **body.model_dump(include=set(TECHNIQUE_FIELDS)),
        "parent_id": _owned(ctx, Technique, _uuid(row.get("parent_id"), "parent_id"), "parent"),
        "position": int(row.get("position") or 0),
    }
    return _upsert(ctx, Technique, row_id, values)


SESSION_PLAN_FIELDS = ["name", "discipline", "notes", "links", "archived"]


def _session_plan_rows(db: Session, user: User):
    plans = db.scalars(
        select(SessionPlan).where(SessionPlan.user_id == user.id).order_by(SessionPlan.name)
    )
    for plan in plans:
        yield {"id": plan.id, **{f: getattr(plan, f) for f in SESSION_PLAN_FIELDS}}


def _session_plan_load(ctx: Context, row: dict[str, Any]) -> str:
    row_id = _uuid(row.get("id"), "id")
    body = _validated(SessionPlanIn, {**row, "items": []})
    return _upsert(ctx, SessionPlan, row_id, body.model_dump(include=set(SESSION_PLAN_FIELDS)))


BLOCK_VALUES = ["block", "title", "minutes", "notes"]


def _session_item_rows(db: Session, user: User):
    items = db.scalars(
        select(SessionPlanItem)
        .join(SessionPlan, SessionPlan.id == SessionPlanItem.plan_id)
        .where(SessionPlan.user_id == user.id)
        .order_by(SessionPlanItem.plan_id, SessionPlanItem.position)
    )
    for item in items:
        yield {
            "id": item.id,
            "plan_id": item.plan_id,
            "position": item.position,
            "technique_id": item.technique_id,
            **{f: getattr(item, f) for f in BLOCK_VALUES},
        }


def _session_item_load(ctx: Context, row: dict[str, Any]) -> str:
    row_id = _uuid(row.get("id"), "id")
    body = _validated(SessionPlanItemIn, {**row, "id": None})
    plan_id = _owned(ctx, SessionPlan, _uuid(row.get("plan_id"), "plan_id"), "plan")
    if plan_id is None:
        raise RowError("plan_id is required")
    values = {
        "plan_id": plan_id,
        "position": int(row.get("position") or 0),
        "technique_id": _owned(ctx, Technique, body.technique_id, "technique"),
        **body.model_dump(include=set(BLOCK_VALUES)),
    }
    return _upsert(
        ctx,
        SessionPlanItem,
        row_id,
        values,
        owner=lambda item: ctx.db.get(SessionPlan, item.plan_id).user_id,
    )


BAG_FIELDS = [
    "name",
    "discipline",
    "round_s",
    "rest_s",
    "warning_s",
    "pace",
    "callout_order",
    "rounds",
    "notes",
    "archived",
]


def _bag_rows(db: Session, user: User):
    workouts = db.scalars(
        select(BagWorkout).where(BagWorkout.user_id == user.id).order_by(BagWorkout.name)
    )
    for workout in workouts:
        yield {"id": workout.id, **{f: getattr(workout, f) for f in BAG_FIELDS}}


def _bag_load(ctx: Context, row: dict[str, Any]) -> str:
    row_id = _uuid(row.get("id"), "id")
    body = _validated(BagWorkoutIn, row)
    return _upsert(ctx, BagWorkout, row_id, body.model_dump(include=set(BAG_FIELDS)))


SYSTEM_FIELDS = ["name", "discipline", "start_title", "notes", "links", "archived"]


def _system_rows(db: Session, user: User):
    systems = db.scalars(
        select(TechniqueSystem)
        .where(TechniqueSystem.user_id == user.id)
        .order_by(TechniqueSystem.name)
    )
    for system in systems:
        yield {
            "id": system.id,
            "start_id": system.start_id,
            **{f: getattr(system, f) for f in SYSTEM_FIELDS},
        }


def _system_load(ctx: Context, row: dict[str, Any]) -> str:
    row_id = _uuid(row.get("id"), "id")
    body = _validated(SystemIn, {**row, "start_id": None, "steps": []})
    values = {
        **body.model_dump(include=set(SYSTEM_FIELDS)),
        "start_id": _owned(ctx, Technique, _uuid(row.get("start_id"), "start_id"), "start"),
    }
    return _upsert(ctx, TechniqueSystem, row_id, values)


STEP_VALUES = ["title", "reaction", "notes"]


def _system_step_rows(db: Session, user: User):
    steps = db.scalars(
        select(TechniqueSystemStep)
        .join(TechniqueSystem, TechniqueSystem.id == TechniqueSystemStep.system_id)
        .where(TechniqueSystem.user_id == user.id)
        .order_by(TechniqueSystemStep.system_id, TechniqueSystemStep.position)
    )
    for step in steps:
        yield {
            "id": step.id,
            "system_id": step.system_id,
            "position": step.position,
            "technique_id": step.technique_id,
            **{f: getattr(step, f) for f in STEP_VALUES},
        }


def _system_step_load(ctx: Context, row: dict[str, Any]) -> str:
    row_id = _uuid(row.get("id"), "id")
    body = _validated(SystemStepIn, {**row, "id": None})
    system_id = _owned(ctx, TechniqueSystem, _uuid(row.get("system_id"), "system_id"), "system")
    if system_id is None:
        raise RowError("system_id is required")
    values = {
        "system_id": system_id,
        "position": int(row.get("position") or 0),
        "technique_id": _owned(ctx, Technique, body.technique_id, "technique"),
        **body.model_dump(include=set(STEP_VALUES)),
    }
    return _upsert(
        ctx,
        TechniqueSystemStep,
        row_id,
        values,
        owner=lambda step: ctx.db.get(TechniqueSystem, step.system_id).user_id,
    )


COVERED_COLUMNS = [
    "id",
    "activity_id",
    "position",
    "block",
    "technique_id",
    "plan_item_id",
    "system_step_id",
    "title",
    "notes",
]


def _covered_rows(db: Session, user: User):
    rows = db.scalars(
        select(ActivityTechnique)
        .join(Activity, Activity.id == ActivityTechnique.activity_id)
        .where(Activity.user_id == user.id)
        .order_by(Activity.local_date, ActivityTechnique.activity_id, ActivityTechnique.position)
    )
    for row in rows:
        yield {
            "id": row.id,
            "activity_id": row.activity_id,
            "position": row.position,
            "block": row.block,
            "technique_id": row.technique_id,
            "plan_item_id": row.plan_item_id,
            "system_step_id": row.system_step_id,
            "title": row.title,
            "notes": row.notes,
        }


def _covered_load(ctx: Context, row: dict[str, Any]) -> str:
    row_id = _uuid(row.get("id"), "id")
    body = _validated(CoveredIn, row)
    activity_id = _owned(ctx, Activity, _uuid(row.get("activity_id"), "activity_id"), "activity")
    if activity_id is None:
        raise RowError("activity_id is required")
    technique_id = _owned(ctx, Technique, body.technique_id, "technique")
    title = (body.title or "").strip()
    if not title and technique_id:
        title = ctx.db.get(Technique, technique_id).name
    item_id = ctx.id_map.get(body.plan_item_id, body.plan_item_id) if body.plan_item_id else None
    if item_id is not None and not ctx.db.scalar(
        select(SessionPlanItem.id)
        .join(SessionPlan, SessionPlan.id == SessionPlanItem.plan_id)
        .where(SessionPlanItem.id == item_id, SessionPlan.user_id == ctx.user.id)
    ):
        raise RowError(f"unknown plan block {body.plan_item_id}")
    step_id = (
        ctx.id_map.get(body.system_step_id, body.system_step_id) if body.system_step_id else None
    )
    if step_id is not None and not ctx.db.scalar(
        select(TechniqueSystemStep.id)
        .join(TechniqueSystem, TechniqueSystem.id == TechniqueSystemStep.system_id)
        .where(TechniqueSystemStep.id == step_id, TechniqueSystem.user_id == ctx.user.id)
    ):
        raise RowError(f"unknown system step {body.system_step_id}")
    values = {
        "activity_id": activity_id,
        "position": int(row.get("position") or 0),
        "block": body.block,
        "technique_id": technique_id,
        "plan_item_id": item_id,
        "system_step_id": step_id,
        "title": title,
        "notes": body.notes,
    }
    return _upsert(
        ctx,
        ActivityTechnique,
        row_id,
        values,
        owner=lambda covered: ctx.db.get(Activity, covered.activity_id).user_id,
    )


TAKEN_COLUMNS = ["id", "activity_id", "fuel_id", "name", "servings", "minute", *FUEL_AMOUNTS]


def _taken_rows(db: Session, user: User):
    items = db.scalars(
        select(FuelTaken)
        .join(Activity, FuelTaken.activity_id == Activity.id)
        .where(Activity.user_id == user.id)
        .order_by(Activity.local_date, FuelTaken.activity_id, FuelTaken.minute)
    )
    for item in items:
        yield {column: getattr(item, column) for column in TAKEN_COLUMNS}


def _taken_load(ctx: Context, row: dict[str, Any]) -> str:
    row_id = _uuid(row.get("id"), "id")
    body = _validated(TakenIn, {**row, "id": None})
    activity_id = _owned(ctx, Activity, _uuid(row.get("activity_id"), "activity_id"), "activity")
    if activity_id is None or body.name is None:
        raise RowError("activity_id and name are required")
    values = {
        "activity_id": activity_id,
        "fuel_id": _owned(ctx, FuelProduct, body.fuel_id, "fuel product"),
        "name": body.name,
        "servings": body.servings,
        "minute": body.minute,
        **{n: getattr(body, n) for n in FUEL_AMOUNTS},
    }
    return _upsert(
        ctx,
        FuelTaken,
        row_id,
        values,
        owner=lambda done: ctx.db.get(Activity, done.activity_id).user_id,
    )


class FoodRow(FoodIn):
    makes: Makes | None = None  # a recipe's


FOOD_FIELDS = list(FoodRow.model_fields)


def _food_rows(db: Session, user: User):
    for food in db.scalars(select(Food).where(Food.user_id == user.id).order_by(Food.name)):
        yield {
            "id": food.id,
            **{f: getattr(food, f) for f in FOOD_FIELDS},
            "external_id": food.external_id,
        }


def _food_load(ctx: Context, row: dict[str, Any]) -> str:
    row_id = _uuid(row.get("id"), "id")
    values = {**_validated(FoodRow, row).model_dump(), "external_id": row.get("external_id")}
    return _upsert(ctx, Food, row_id, values)


INGREDIENT_COLUMNS = ["id", "recipe_id", "position", "food_id", "name", "servings", *NUTRIENTS]


def _ingredient_rows(db: Session, user: User):
    items = db.scalars(
        select(RecipeIngredient)
        .join(Food, Food.id == RecipeIngredient.recipe_id)
        .where(Food.user_id == user.id)
        .order_by(Food.name, Food.id, RecipeIngredient.position)
    )
    for item in items:
        yield {column: getattr(item, column) for column in INGREDIENT_COLUMNS}


def _ingredient_load(ctx: Context, row: dict[str, Any]) -> str:
    row_id = _uuid(row.get("id"), "id")
    body = _validated(IngredientIn, row)
    recipe_id = _owned(ctx, Food, _uuid(row.get("recipe_id"), "recipe_id"), "recipe")
    if recipe_id is None or ctx.db.get(Food, recipe_id).makes is None:
        raise RowError("recipe_id: not a recipe (its food has no makes)")
    if body.name is None or body.calories is None:
        raise RowError("name and calories are required")
    try:
        position = int(row.get("position") or 0)
    except ValueError:
        raise RowError("position: not a whole number") from None
    values = {
        "recipe_id": recipe_id,
        "position": position,
        "food_id": _owned(ctx, Food, body.food_id, "food"),
        "name": body.name,
        "servings": body.servings,
        **{n: getattr(body, n) for n in NUTRIENTS},
    }
    return _upsert(
        ctx,
        RecipeIngredient,
        row_id,
        values,
        owner=lambda item: ctx.db.get(Food, item.recipe_id).user_id,
    )


def _saved_meal_rows(db: Session, user: User):
    meals = db.scalars(
        select(SavedMeal).where(SavedMeal.user_id == user.id).order_by(SavedMeal.name)
    )
    for meal in meals:
        yield {"id": meal.id, "name": meal.name}


def _saved_meal_load(ctx: Context, row: dict[str, Any]) -> str:
    row_id = _uuid(row.get("id"), "id")
    name = (row.get("name") or "").strip()
    if not name or len(name) > 200:
        raise RowError("name: 1 to 200 characters")
    return _upsert(ctx, SavedMeal, row_id, {"name": name}, match=_by_name(SavedMeal, name))


SAVED_ITEM_COLUMNS = [
    "id",
    "saved_meal_id",
    "position",
    "food_id",
    "name",
    "servings",
    *NUTRIENTS,
]


def _saved_item_rows(db: Session, user: User):
    items = db.scalars(
        select(SavedMealItem)
        .join(SavedMeal, SavedMeal.id == SavedMealItem.saved_meal_id)
        .where(SavedMeal.user_id == user.id)
        .order_by(SavedMeal.name, SavedMeal.id, SavedMealItem.position)
    )
    for item in items:
        yield {column: getattr(item, column) for column in SAVED_ITEM_COLUMNS}


def _saved_item_load(ctx: Context, row: dict[str, Any]) -> str:
    row_id = _uuid(row.get("id"), "id")
    body = _validated(SavedMealItemIn, row)
    meal_id = _owned(ctx, SavedMeal, _uuid(row.get("saved_meal_id"), "saved_meal_id"), "meal")
    if meal_id is None:
        raise RowError("saved_meal_id is required")
    if body.name is None or body.calories is None:
        raise RowError("name and calories are required")
    try:
        position = int(row.get("position") or 0)
    except ValueError:
        raise RowError("position: not a whole number") from None
    values = {
        "saved_meal_id": meal_id,
        "position": position,
        "food_id": _owned(ctx, Food, body.food_id, "food"),
        "name": body.name,
        "servings": body.servings,
        **{n: getattr(body, n) for n in NUTRIENTS},
    }
    return _upsert(
        ctx,
        SavedMealItem,
        row_id,
        values,
        owner=lambda item: ctx.db.get(SavedMeal, item.saved_meal_id).user_id,
    )


ENTRY_COLUMNS = ["id", "date", "meal", "food_id", "name", "servings", *NUTRIENTS, "note"]


def _food_entry_rows(db: Session, user: User):
    entries = db.scalars(
        select(FoodEntry)
        .where(FoodEntry.user_id == user.id)
        .order_by(FoodEntry.local_date, FoodEntry.created_at)
    )
    for entry in entries:
        yield {
            "id": entry.id,
            "date": entry.local_date,
            **{c: getattr(entry, c) for c in ENTRY_COLUMNS if c not in ("id", "date")},
        }


def _food_entry_load(ctx: Context, row: dict[str, Any]) -> str:
    row_id = _uuid(row.get("id"), "id")
    body = _validated(EntryIn, {**row, "id": None})
    if body.name is None or body.calories is None:
        raise RowError("name and calories are required")
    values = {
        "local_date": body.date,
        "meal": body.meal,
        "food_id": _owned(ctx, Food, body.food_id, "food"),
        "name": body.name,
        "servings": body.servings,
        **{n: getattr(body, n) for n in NUTRIENTS},
        "note": body.note,
    }
    return _upsert(ctx, FoodEntry, row_id, values)


def _meal_photo_rows(db: Session, user: User):
    photos = db.scalars(
        select(MealPhoto)
        .where(MealPhoto.user_id == user.id)
        .order_by(MealPhoto.local_date, MealPhoto.created_at)
    )
    for photo in photos:
        yield {
            "id": photo.id,
            "date": photo.local_date,
            "meal": photo.meal,
            "file": f"photos/{photo.id}.jpg",
        }


def _meal_photo_load(ctx: Context, row: dict[str, Any]) -> str:
    row_id = _uuid(row.get("id"), "id")
    if row_id is None:
        raise RowError("id: a photo needs its id")
    try:
        day = dt.date.fromisoformat(row.get("date") or "")
    except ValueError:
        raise RowError("date: not a date (YYYY-MM-DD)") from None
    meal = row.get("meal")
    if meal not in MEALS:
        raise RowError(f"meal: one of {', '.join(MEALS)}")
    record = ctx.db.get(MealPhoto, row_id)
    if record is not None:
        return _upsert(ctx, MealPhoto, row_id, {"local_date": day, "meal": meal})
    name = (row.get("file") or f"photos/{row_id}.jpg").lower()
    read = ctx.photos.get(name)
    if read is None:
        raise RowError(f"file: {name} isn't in the .zip")
    if ctx.files_dir is None:
        raise RowError("Photos can only be imported into the app")
    try:
        photo = clean_jpeg(read())
    except BadPhoto as error:
        raise RowError(f"file: {error}") from None
    path = photo_path(ctx.user.id, day, row_id)
    if not ctx.dry_run:
        store_photo(ctx.files_dir, path, photo.data)
        ctx.written.append(path)
    values = {
        "local_date": day,
        "meal": meal,
        "path": path,
        "width": photo.width,
        "height": photo.height,
        "size": len(photo.data),
    }
    return _upsert(ctx, MealPhoto, row_id, values)


def _chart_rows(db: Session, user: User):
    charts = db.scalars(
        select(SavedChart).where(SavedChart.user_id == user.id).order_by(SavedChart.name)
    )
    for chart in charts:
        yield {"id": chart.id, "name": chart.name, "spec": chart.spec}


def _chart_load(ctx: Context, row: dict[str, Any]) -> str:
    row_id = _uuid(row.get("id"), "id")
    body = _validated(ChartIn, row)
    values = {"name": body.name.strip(), "spec": body.spec.model_dump(mode="json")}
    return _upsert(ctx, SavedChart, row_id, values)


# In dependency order: a table only refers to tables listed before it.
TABLES = [
    Table("profile.csv", list(ProfileUpdate.model_fields), _profile_rows, _profile_load),
    # Your own types and metrics first: rows in the other files may use them.
    Table(
        "activity_types.csv",
        ["id", "key", *CUSTOM_TYPE_FIELDS],
        _custom_type_rows,
        _custom_type_load,
    ),
    Table(
        "metrics.csv",
        ["id", "key", *CUSTOM_METRIC_FIELDS],
        _custom_metric_rows,
        _custom_metric_load,
    ),
    Table("exercises.csv", ["id", *EXERCISE_FIELDS], _exercise_rows, _exercise_load),
    Table("gear.csv", ["id", *GEAR_FIELDS], _gear_rows, _gear_load),
    Table("templates.csv", ["id", *TEMPLATE_FIELDS], _template_rows, _template_load),
    Table(
        "template_items.csv",
        ["id", "template_id", "position", "exercise_id", *ITEM_VALUES],
        _item_rows,
        _item_load,
    ),
    Table(
        "activities.csv",
        [
            "id",
            "date",
            "start_time",
            "timezone",
            *ACTIVITY_PLAIN,
            "gear_id",
            "template_id",
            "source",
            "external_id",
        ],
        _activity_rows,
        _activity_load,
    ),
    Table(
        "strength_sets.csv",
        ["id", "activity_id", "position", "exercise_id", "template_item_id", *SET_VALUES],
        _set_rows,
        _set_load,
    ),
    Table(
        "measurements.csv",
        ["id", "metric", "value", "date", "time", "timezone", "note", "source", "external_id"],
        _measurement_rows,
        _measurement_load,
    ),
    Table("supplements.csv", ["id", *SUPPLEMENT_FIELDS], _supplement_rows, _supplement_load),
    Table(
        "supplement_intakes.csv",
        [
            "id",
            "supplement_id",
            "date",
            "time",
            "timezone",
            "amount",
            "note",
            "source",
            "external_id",
        ],
        _intake_rows,
        _intake_load,
    ),
    # Before races, whose fuel plans name its products.
    Table("fuel.csv", ["id", *FUEL_FIELDS], _fuel_rows, _fuel_load),
    Table("races.csv", ["id", *RACE_FIELDS, "activity_id"], _race_rows, _race_load),
    Table("training_plans.csv", ["id", *PLAN_FIELDS, "goal_race_id"], _plan_rows, _plan_load),
    Table(
        "planned_workouts.csv",
        ["id", "plan_id", *PLANNED_VALUES, "template_id", "activity_id", "linked_by_hand"],
        _planned_rows,
        _planned_load,
    ),
    Table("schedule.csv", ["id", *SLOT_FIELDS, "template_id"], _slot_rows, _slot_load),
    Table("goals.csv", ["id", *GOAL_FIELDS, "exercise_id", "race_id"], _goal_rows, _goal_load),
    Table("milestones.csv", ["id", *MILESTONE_FIELDS], _milestone_rows, _milestone_load),
    Table("fuel_taken.csv", TAKEN_COLUMNS, _taken_rows, _taken_load),
    Table("symptoms.csv", ["id", *SYMPTOM_FIELDS, "activity_id"], _symptom_rows, _symptom_load),
    Table("journal.csv", ["id", "date", "text"], _journal_rows, _journal_load),
    Table(
        "techniques.csv",
        ["id", "parent_id", "position", *TECHNIQUE_FIELDS],
        _technique_rows,
        _technique_load,
    ),
    Table(
        "session_plans.csv", ["id", *SESSION_PLAN_FIELDS], _session_plan_rows, _session_plan_load
    ),
    Table(
        "session_plan_items.csv",
        ["id", "plan_id", "position", "technique_id", *BLOCK_VALUES],
        _session_item_rows,
        _session_item_load,
    ),
    Table(
        "technique_systems.csv",
        ["id", "start_id", *SYSTEM_FIELDS],
        _system_rows,
        _system_load,
    ),
    Table(
        "technique_system_steps.csv",
        ["id", "system_id", "position", "technique_id", *STEP_VALUES],
        _system_step_rows,
        _system_step_load,
    ),
    Table("bag_workouts.csv", ["id", *BAG_FIELDS], _bag_rows, _bag_load),
    Table(
        "activity_techniques.csv",
        COVERED_COLUMNS,
        _covered_rows,
        _covered_load,
    ),
    Table("charts.csv", ["id", "name", "spec"], _chart_rows, _chart_load),
    Table("foods.csv", ["id", *FOOD_FIELDS, "external_id"], _food_rows, _food_load),
    Table("recipe_ingredients.csv", INGREDIENT_COLUMNS, _ingredient_rows, _ingredient_load),
    Table("saved_meals.csv", ["id", "name"], _saved_meal_rows, _saved_meal_load),
    Table("saved_meal_items.csv", SAVED_ITEM_COLUMNS, _saved_item_rows, _saved_item_load),
    Table("food_entries.csv", ENTRY_COLUMNS, _food_entry_rows, _food_entry_load),
    # Only in an export that asks for photos (they can be large).
    Table("meal_photos.csv", ["id", "date", "meal", "file"], _meal_photo_rows, _meal_photo_load),
]
TABLE_FILES = {table.file: table for table in TABLES}
PHOTOS_FILE = "meal_photos.csv"
JSON_COLUMNS = {
    "hidden_features",
    "hidden_metrics",
    "links",
    "default_for",
    "aliases",
    "extra",
    "tags",
    "muscles",
    "secondary_muscles",
    "spec",
    "fuel_plan",
    "rounds",
}


def write_zip(
    files: dict[str, bytes],
    photos: Iterable[tuple[str, Path]] = (),
    out: IO[bytes] | None = None,
) -> bytes:
    """CSV files in a .zip with a manifest and a README, in the order the tables load, and
    any photos (name in the .zip, file here). Written to ``out`` when given (and nothing is
    returned), else returned."""
    buffer = out or io.BytesIO()
    counts: dict[str, int] = {}
    with zipfile.ZipFile(buffer, "w", zipfile.ZIP_DEFLATED) as archive:
        for table in TABLES:
            if table.file not in files:
                continue
            content = files[table.file]
            # A byte-order mark makes Excel read the file as UTF-8.
            if not content.startswith(b"\xef\xbb\xbf"):
                content = b"\xef\xbb\xbf" + content
            text = content.decode("utf-8-sig")
            counts[table.file] = max(0, len(list(csv.reader(io.StringIO(text)))) - 1)
            archive.writestr(table.file, content)
        manifest = {
            "format": FORMAT,
            "version": FORMAT_VERSION,
            "exported_at": dt.datetime.now(dt.UTC).isoformat(timespec="seconds"),
            "app_version": __version__,
            "files": counts,
        }
        archive.writestr("manifest.json", json.dumps(manifest, indent=2) + "\n")
        archive.writestr("README.txt", README)
        for name, path in photos:
            if path.is_file():  # JPEGs are compressed already
                archive.write(path, name, compress_type=zipfile.ZIP_STORED)
    return b"" if out is not None else buffer.getvalue()


def export_zip(
    db: Session, user: User, files_dir: Path | None = None, out: IO[bytes] | None = None
) -> bytes:
    """Every record of the user as CSV files in a zip, with a manifest and a README; with the
    meal photos too when given the folder they're kept in. Written to ``out`` when given."""
    files: dict[str, bytes] = {}
    for table in TABLES:
        if table.file == PHOTOS_FILE and files_dir is None:
            continue
        text = io.StringIO()
        writer = csv.DictWriter(text, fieldnames=table.columns, lineterminator="\n")
        writer.writeheader()
        for row in table.rows(db, user):
            writer.writerow({column: _cell(row.get(column)) for column in table.columns})
        files[table.file] = text.getvalue().encode("utf-8-sig")
    photos = []
    if files_dir is not None:
        kept = db.scalars(select(MealPhoto).where(MealPhoto.user_id == user.id))
        photos = [(f"photos/{photo.id}.jpg", files_dir / photo.path) for photo in kept]
    return write_zip(files, photos, out)


@dataclass
class Upload:
    files: dict[str, bytes]
    # What converting a spreadsheet guessed or skipped, to show with the preview.
    notes: list[str] = field(default_factory=list)
    # Meal photos in an export ("photos/<id>.jpg"), each read when it's needed.
    photos: dict[str, Callable[[], bytes]] = field(default_factory=dict)


def _check_unpacked(content: bytes | IO[bytes]) -> None:
    """Refuse a .zip that would unpack to far more than any export (a "zip bomb"). Reading
    never goes past the sizes the .zip declares for its files, so checking those is enough."""
    source = io.BytesIO(content) if isinstance(content, bytes) else content
    try:
        infos = zipfile.ZipFile(source).infolist()
    except zipfile.BadZipFile:
        return  # reported by whatever reads it
    photos = [info for info in infos if _photo_name(info.filename)]
    if len(photos) > MAX_PHOTOS or any(info.file_size > MAX_PHOTO_BYTES for info in photos):
        raise RowError(f"At most {MAX_PHOTOS:,} photos, each at most 3 MB")
    if sum(info.file_size for info in infos if info not in photos) > MAX_UNPACKED_BYTES:
        raise RowError(f"That file unpacks to more than {MAX_UNPACKED_BYTES // 2**20} MB")


def _photo_name(name: str) -> str | None:
    """ "photos/<id>.jpg" for a photo in an export, wherever its folder is in the .zip."""
    *folders, base = name.lower().split("/")
    return (
        f"photos/{base}" if folders and folders[-1] == "photos" and base.endswith(".jpg") else None
    )


# What a workbook's rows are about, per import file, for finding the record an earlier import
# made of one: the model, whether it keeps a source, and the row's key and the record's.
WORKBOOK_RECORDS: dict[
    str, tuple[type, bool, Callable[[dict], object], Callable[[Any], object]]
] = {
    "activities.csv": (Activity, True, lambda r: r["date"], lambda a: a.local_date.isoformat()),
    "measurements.csv": (
        Measurement,
        True,
        lambda r: (r["date"], r["metric"]),
        lambda m: (m.local_date.isoformat(), m.metric),
    ),
    "planned_workouts.csv": (
        PlannedWorkout,
        False,
        lambda r: r["date"],
        lambda p: p.date.isoformat(),
    ),
    "journal.csv": (JournalEntry, False, lambda r: r["date"], lambda e: e.date.isoformat()),
    "fuel.csv": (FuelProduct, False, lambda r: r["name"].lower(), lambda f: f.name.lower()),
}


def _keep_workbook_ids(db: Session, user: User, rows: dict[str, list[dict[str, Any]]]) -> None:
    """Give a workbook's rows the ids of the records an earlier import of it made, where the
    ids it derives now differ: a row moved among those about the same thing, or the import was
    made when ids came from a row's place in the sheet. A row takes a record about the same
    thing (the same day; for a reading, the same metric) that no row of the workbook claims."""
    renamed: dict[str, str] = {}
    for file, (model, has_source, row_key, record_key) in WORKBOOK_RECORDS.items():
        wanted = rows.get(file)
        if not wanted:
            continue
        query = select(model).where(model.user_id == user.id)
        if has_source:
            query = query.where(model.source == "workbook")
        # Workbook rows are the only ones with name-based (version 5) ids.
        made = [r for r in db.scalars(query.order_by(model.created_at)) if r.id.version == 5]
        present = {str(r.id) for r in made}
        claimed = {row["id"] for row in wanted}
        free: dict[object, list[Any]] = {}
        for record in made:
            if str(record.id) not in claimed:
                free.setdefault(record_key(record), []).append(record)
        for row in wanted:
            if row["id"] in present or not (choices := free.get(row_key(row))):
                continue
            # Of a day's activities, one of the same kind first.
            pick = next((r for r in choices if getattr(r, "type", None) == row.get("type")), None)
            pick = pick or choices[0]
            choices.remove(pick)
            renamed[row["id"]] = row["id"] = str(pick.id)
    for row in rows.get("planned_workouts.csv", []):
        if row.get("activity_id") in renamed:
            row["activity_id"] = renamed[row["activity_id"]]


def read_upload(
    filename: str,
    content: bytes | IO[bytes],
    db: Session | None = None,
    user: User | None = None,
) -> Upload:
    """The CSV files in an upload: every known file in a zip (and its meal photos), a single
    CSV named like one, or a training spreadsheet (.xlsx) converted to them. A .zip can be an
    open file, read as needed (exports with photos can be large); anything else is bytes.
    Given the account it goes to, a spreadsheet's rows keep the ids an earlier import of it
    gave them."""
    name = filename.rsplit("/", 1)[-1].lower()
    if name.endswith((".xlsx", ".zip")):
        _check_unpacked(content)
    if not isinstance(content, bytes) and not name.endswith(".zip"):
        content = content.read()
    if name.endswith(".xlsx"):
        # Imported here: the converter itself uses the table definitions in this module.
        from openvitae.services.workbook import WorkbookError, convert, to_csv_files

        try:
            conversion = convert(content)
        except WorkbookError as error:
            raise RowError(str(error)) from None
        if db is not None and user is not None:
            _keep_workbook_ids(db, user, conversion.rows)
        columns = {table.file: table.columns for table in TABLES}
        return Upload(to_csv_files(conversion, columns), conversion.notes)
    if name.endswith(".zip"):
        try:
            archive = zipfile.ZipFile(
                io.BytesIO(content) if isinstance(content, bytes) else content
            )
        except zipfile.BadZipFile as error:
            raise RowError("That .zip file couldn't be opened") from error
        names = {
            info.filename.rsplit("/", 1)[-1].lower(): info.filename for info in archive.infolist()
        }
        try:
            if "manifest.json" in names:
                try:
                    manifest = json.loads(archive.read(names["manifest.json"]))
                except ValueError as error:  # not JSON, or not text
                    raise RowError("The .zip's manifest.json couldn't be read") from error
                version = manifest.get("version", 0) if isinstance(manifest, dict) else None
                if (
                    not isinstance(version, int)
                    or manifest.get("format") != FORMAT
                    or version > FORMAT_VERSION
                ):
                    raise RowError(
                        "This file is from a newer or different app; update openVitae first"
                    )
            files = {n: archive.read(original) for n, original in names.items() if n in TABLE_FILES}
        except (zipfile.BadZipFile, zlib.error, EOFError) as error:  # a file in it is damaged
            raise RowError("That .zip file is damaged: download or export it again") from error
        if not files:
            raise RowError("No openVitae CSV files found in the .zip")
        photos = {
            photo: functools.partial(_read_member, archive, info)
            for info in archive.infolist()
            if (photo := _photo_name(info.filename))
        }
        return Upload(files, photos=photos)
    if name in TABLE_FILES:
        return Upload({name: content})
    raise RowError(
        f"Unknown file {filename!r}. Upload an export .zip, a .csv named like the files in "
        f"one ({', '.join(TABLE_FILES)}), or a training spreadsheet (.xlsx)"
    )


def _read_member(archive: zipfile.ZipFile, info: zipfile.ZipInfo) -> bytes:
    try:
        return archive.read(info)
    except (zipfile.BadZipFile, zlib.error, EOFError) as error:
        raise RowError(f"{info.filename} is damaged") from error


def import_files(
    db: Session,
    user: User,
    files: dict[str, bytes],
    *,
    dry_run: bool,
    photos: Mapping[str, Callable[[], bytes]] | None = None,
    files_dir: Path | None = None,
) -> ImportReport:
    """Load the files in dependency order. Changes are kept only if every row is valid and
    ``dry_run`` is false; otherwise everything is rolled back. Meal photos the rows name come
    from ``photos`` and are kept under ``files_dir``."""
    # Make sure the profile exists first: creating it commits, which mid-import would also
    # commit the rows loaded so far, even in a dry run.
    get_profile(db, user)
    ctx = Context(db=db, user=user, photos=photos or {}, files_dir=files_dir, dry_run=dry_run)
    report = ImportReport()
    for table in TABLES:
        if table.file not in files:
            continue
        tally = report.tables.setdefault(table.file, TableReport())
        try:
            text = files[table.file].decode("utf-8-sig")
        except UnicodeDecodeError:
            report.error_count += 1
            report.errors.append({"file": table.file, "line": None, "message": "Not UTF-8 text"})
            continue
        for line, raw in enumerate(csv.DictReader(io.StringIO(text)), start=2):
            try:
                outcome = table.load(ctx, _clean(raw, JSON_COLUMNS & set(raw)))
            except RowError as error:
                tally.rejected += 1
                report.error_count += 1
                if len(report.errors) < MAX_ERRORS:
                    report.errors.append({"file": table.file, "line": line, "message": str(error)})
                continue
            setattr(tally, outcome, getattr(tally, outcome) + 1)
    try:
        if dry_run or report.error_count:
            db.rollback()
        else:
            _link_to_plan(ctx)
            db.commit()
            ctx.written.clear()
    finally:
        for path in ctx.written:  # rolled back: the photos it wrote go too
            if files_dir is not None:
                remove_photo(files_dir, path)
    return report
