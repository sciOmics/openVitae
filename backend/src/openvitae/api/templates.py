"""Workout templates: sets to do top to bottom, alternating within rotation groups."""

import datetime as dt
import uuid
from collections import defaultdict
from typing import Annotated, Literal

from fastapi import APIRouter, HTTPException, status
from pydantic import BaseModel, Field
from sqlalchemy import ColumnElement, func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from openvitae.api.activities import ActivityTypeKey
from openvitae.api.common import get_owned
from openvitae.api.deps import CurrentUser, DbSession, UserCatalog
from openvitae.api.exercises import ExerciseOut
from openvitae.api.strength_fields import (
    Feel,
    Implements,
    Level,
    LoadKg,
    MassUnit,
    Reps,
    SetMetres,
    SetSeconds,
)
from openvitae.ids import uuid7
from openvitae.models import Activity, Exercise, StrengthSet, TemplateItem, User, WorkoutTemplate

router = APIRouter(prefix="/templates", tags=["strength"], dependencies=[UserCatalog])

Name = Annotated[str, Field(min_length=1, max_length=100)]
Notes = Annotated[str, Field(max_length=2000)]
# A line's note, shown while doing it: a cue, how to set up, a link to a video.
LineNote = Annotated[str, Field(max_length=500)]

# Values a template line, a pre-filled set and a logged set have in common.
SET_VALUES = ("reps", "duration_s", "distance_m", "load_kg", "load_unit", "implements", "level")


class TemplateItemIn(BaseModel):
    id: uuid.UUID | None = Field(
        default=None,
        description="An existing line's id, kept when editing so its history stays linked.",
    )
    exercise_id: uuid.UUID
    reps: Reps | None = None
    duration_s: SetSeconds | None = None
    distance_m: SetMetres | None = None
    load_kg: LoadKg | None = None
    load_unit: MassUnit | None = None
    implements: Implements | None = None
    level: Level | None = None
    notes: LineNote | None = None


class TemplateIn(BaseModel):
    name: Name
    activity_type: ActivityTypeKey = "strength"
    rotation_group: Annotated[str, Field(min_length=1, max_length=100)] | None = None
    notes: Notes | None = None
    archived: bool = False
    items: Annotated[list[TemplateItemIn], Field(max_length=100)] = Field(default_factory=list)


class TemplateItemOut(BaseModel):
    id: uuid.UUID
    position: int
    exercise: ExerciseOut
    reps: int | None
    duration_s: float | None
    distance_m: float | None
    load_kg: float | None
    load_unit: MassUnit | None
    implements: int | None
    level: str | None
    notes: str | None


class TemplateOut(BaseModel):
    id: uuid.UUID
    name: str
    activity_type: str
    rotation_group: str | None
    notes: str | None
    archived: bool
    items: list[TemplateItemOut]
    last_done_on: dt.date | None
    # How hard it was (effort, 1 to 10) the last time it was done with an effort given.
    last_effort: int | None
    # The template in its rotation group that was done least recently.
    up_next: bool


class PrefillSet(BaseModel):
    """A starting point for one line of a new workout."""

    template_item_id: uuid.UUID
    exercise: ExerciseOut
    reps: int | None
    duration_s: float | None
    distance_m: float | None
    load_kg: float | None
    load_unit: MassUnit | None
    implements: int | None
    level: str | None
    per_side: bool
    notes: str | None
    # Where the values came from: this line last time, the template's targets, the
    # exercise's most recent set elsewhere, or nothing yet.
    source: Literal["last_time", "template", "history", "empty"]
    last_done_on: dt.date | None
    # How hard that set was, when it was rated (a logged set only), one way at most.
    rir: int | None
    rpe: float | None = None
    feel: Feel | None = None


class Prefill(BaseModel):
    template: TemplateOut
    sets: list[PrefillSet]


def _item_out(item: TemplateItem) -> TemplateItemOut:
    return TemplateItemOut(
        id=item.id,
        position=item.position,
        exercise=ExerciseOut.model_validate(item.exercise),
        notes=item.notes,
        **{name: getattr(item, name) for name in SET_VALUES},
    )


def _last_done(db: Session, user: User, ids: list[uuid.UUID]) -> dict[uuid.UUID, dt.date]:
    rows = db.execute(
        select(Activity.template_id, func.max(Activity.local_date))
        .where(Activity.user_id == user.id, Activity.template_id.in_(ids))
        .group_by(Activity.template_id)
    )
    return dict(rows.all())


def _last_effort(db: Session, user: User, ids: list[uuid.UUID]) -> dict[uuid.UUID, int]:
    rows = db.execute(
        select(Activity.template_id, Activity.rpe)
        .where(
            Activity.user_id == user.id,
            Activity.template_id.in_(ids),
            Activity.rpe.is_not(None),
        )
        .order_by(Activity.local_date, Activity.start_at.nulls_first())
    )
    return dict(rows.all())  # the latest wins


def _outs(db: Session, user: User, templates: list[WorkoutTemplate]) -> list[TemplateOut]:
    last_done = _last_done(db, user, [t.id for t in templates])
    last_effort = _last_effort(db, user, [t.id for t in templates])
    groups: defaultdict[str, list[WorkoutTemplate]] = defaultdict(list)
    for template in templates:
        if template.rotation_group and not template.archived:
            groups[template.rotation_group.casefold()].append(template)
    up_next = {
        min(members, key=lambda t: (last_done.get(t.id, dt.date.min), t.name.casefold())).id
        for members in groups.values()
    }
    return [
        TemplateOut(
            id=t.id,
            name=t.name,
            activity_type=t.activity_type,
            rotation_group=t.rotation_group,
            notes=t.notes,
            archived=t.archived,
            items=[_item_out(item) for item in t.items],
            last_done_on=last_done.get(t.id),
            last_effort=last_effort.get(t.id),
            up_next=t.id in up_next,
        )
        for t in templates
    ]


def _out(db: Session, user: User, template: WorkoutTemplate) -> TemplateOut:
    # Up-next depends on the other templates in the group.
    siblings = db.scalars(select(WorkoutTemplate).where(WorkoutTemplate.user_id == user.id))
    return next(t for t in _outs(db, user, list(siblings)) if t.id == template.id)


def _apply(db: Session, user: User, template: WorkoutTemplate, body: TemplateIn) -> None:
    exercise_ids = {item.exercise_id for item in body.items}
    owned = set(
        db.scalars(
            select(Exercise.id).where(Exercise.user_id == user.id, Exercise.id.in_(exercise_ids))
        )
    )
    if exercise_ids - owned:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, detail="Unknown exercise")

    template.name = body.name.strip()
    template.activity_type = body.activity_type
    template.rotation_group = body.rotation_group.strip() if body.rotation_group else None
    template.notes = body.notes
    template.archived = body.archived

    existing = {item.id: item for item in template.items}
    items: list[TemplateItem] = []
    for position, item_in in enumerate(body.items):
        item = existing.pop(item_in.id, None) if item_in.id else None
        if item is None:
            item = TemplateItem(id=uuid7())
        item.position = position
        item.exercise_id = item_in.exercise_id
        item.notes = item_in.notes
        for name in SET_VALUES:
            setattr(item, name, getattr(item_in, name))
        items.append(item)
    template.items = items  # lines no longer listed are deleted


def _commit(db: Session) -> None:
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(
            status.HTTP_409_CONFLICT, detail="A template with that name exists"
        ) from None


@router.get("")
def list_templates(user: CurrentUser, db: DbSession) -> list[TemplateOut]:
    """All templates with their lines, so a workout can start without another request."""
    templates = db.scalars(
        select(WorkoutTemplate)
        .where(WorkoutTemplate.user_id == user.id)
        .order_by(func.lower(WorkoutTemplate.name))
    )
    return _outs(db, user, list(templates))


@router.post("", status_code=status.HTTP_201_CREATED)
def create_template(body: TemplateIn, user: CurrentUser, db: DbSession) -> TemplateOut:
    template = WorkoutTemplate(user_id=user.id, items=[])
    # Fill it in before adding it: _apply queries, and a query would flush a nameless row.
    _apply(db, user, template, body)
    db.add(template)
    _commit(db)
    return _out(db, user, template)


@router.get("/{template_id}")
def read_template(template_id: uuid.UUID, user: CurrentUser, db: DbSession) -> TemplateOut:
    return _out(db, user, get_owned(db, WorkoutTemplate, template_id, user))


@router.put("/{template_id}")
def replace_template(
    template_id: uuid.UUID, body: TemplateIn, user: CurrentUser, db: DbSession
) -> TemplateOut:
    """Save the whole template. Lines sent with their id keep their history."""
    template = get_owned(db, WorkoutTemplate, template_id, user)
    _apply(db, user, template, body)
    _commit(db)
    return _out(db, user, template)


@router.delete("/{template_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_template(template_id: uuid.UUID, user: CurrentUser, db: DbSession) -> None:
    """Workouts logged from it are kept."""
    db.delete(get_owned(db, WorkoutTemplate, template_id, user))
    db.commit()


def _latest_set(
    db: Session, user: User, condition: ColumnElement[bool]
) -> tuple[StrengthSet, dt.date] | None:
    row = db.execute(
        select(StrengthSet, Activity.local_date)
        .join(Activity, StrengthSet.activity_id == Activity.id)
        .where(Activity.user_id == user.id, condition)
        .order_by(
            Activity.local_date.desc(),
            Activity.start_at.desc().nulls_last(),
            StrengthSet.position.desc(),
        )
        .limit(1)
    ).first()
    return (row[0], row[1]) if row else None


def _effort(done: StrengthSet) -> dict:
    return {"rir": done.rir, "rpe": done.rpe, "feel": done.feel}


@router.get("/{template_id}/prefill")
def prefill(template_id: uuid.UUID, user: CurrentUser, db: DbSession) -> Prefill:
    """Starting values for each line: what you did on that line last time, else the template's
    targets, else your most recent set of the exercise anywhere."""
    template = get_owned(db, WorkoutTemplate, template_id, user)
    sets: list[PrefillSet] = []
    for item in template.items:
        exercise = item.exercise
        values = {name: None for name in SET_VALUES}
        last_done_on = None
        effort = {"rir": None, "rpe": None, "feel": None}
        if found := _latest_set(db, user, StrengthSet.template_item_id == item.id):
            source = "last_time"
            values = {name: getattr(found[0], name) for name in SET_VALUES}
            last_done_on, effort = found[1], _effort(found[0])
        elif any(getattr(item, name) is not None for name in SET_VALUES):
            source = "template"
            values = {name: getattr(item, name) for name in SET_VALUES}
        elif found := _latest_set(db, user, StrengthSet.exercise_id == item.exercise_id):
            source = "history"
            values = {name: getattr(found[0], name) for name in SET_VALUES}
            last_done_on, effort = found[1], _effort(found[0])
        else:
            source = "empty"
        values["implements"] = values["implements"] or item.implements or exercise.implements
        values["load_unit"] = values["load_unit"] or exercise.default_unit
        sets.append(
            PrefillSet(
                template_item_id=item.id,
                exercise=ExerciseOut.model_validate(exercise),
                per_side=exercise.per_side,
                notes=item.notes,
                source=source,
                last_done_on=last_done_on,
                **effort,
                **values,
            )
        )
    return Prefill(template=_out(db, user, template), sets=sets)
