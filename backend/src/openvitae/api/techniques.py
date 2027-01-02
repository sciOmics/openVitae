"""The technique library (positions, techniques and drills, nested), and what a session covered."""

import datetime as dt
import uuid
from typing import Annotated, Literal

from fastapi import APIRouter, HTTPException, Query, status
from pydantic import BaseModel, ConfigDict, Field, model_validator
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from openvitae.api.activities import ActivityTypeKey, Notes
from openvitae.api.common import changed_fields, get_owned
from openvitae.api.deps import CurrentUser, DbSession
from openvitae.catalog import activity_types
from openvitae.models import (
    Activity,
    ActivityTechnique,
    SessionPlan,
    SessionPlanItem,
    Technique,
    TechniqueSystem,
    TechniqueSystemStep,
)
from openvitae.models import User as UserModel

router = APIRouter(tags=["techniques"])

TechniqueKind = Literal[
    "position",
    "submission",
    "sweep",
    "escape",
    "pass",
    "takedown",
    "transition",
    "control",
    "defense",
    "drill",
    "movement",
    "other",
]
Level = Literal["basic", "intermediate", "advanced"]
Block = Literal["warmup", "drill", "technique", "positional", "rolling", "other"]
Name = Annotated[str, Field(min_length=1, max_length=200)]
Link = Annotated[str, Field(max_length=500, pattern=r"^https?://\S+$")]
Links = Annotated[list[Link], Field(max_length=20)]
# A library pasted in at once is at most this big.
MAX_OUTLINE_ENTRIES = 2000


class TechniqueIn(BaseModel):
    name: Name
    parent_id: uuid.UUID | None = Field(default=None, description="The entry it sits under")
    discipline: ActivityTypeKey = "bjj"
    kind: TechniqueKind | None = None
    level: Level | None = None
    notes: Notes | None = None
    links: Links = Field(default_factory=list)
    archived: bool = False


class TechniqueUpdate(BaseModel):
    name: Name | None = None
    parent_id: uuid.UUID | None = None
    discipline: ActivityTypeKey | None = None
    kind: TechniqueKind | None = None
    level: Level | None = None
    notes: Notes | None = None
    links: Links | None = None
    archived: bool | None = None


class TechniqueOut(TechniqueIn):
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)

    id: uuid.UUID
    position: int
    # Derived: sessions that covered it, and the last of them.
    practiced: int
    last_practiced: dt.date | None


class TechniqueSession(BaseModel):
    activity_id: uuid.UUID
    date: dt.date
    title: str
    block: Block
    notes: str | None


class TechniqueDetail(TechniqueOut):
    sessions: list[TechniqueSession]


class OutlineEntry(BaseModel):
    name: Name
    kind: TechniqueKind | None = None
    level: Level | None = None
    notes: Notes | None = None
    links: Links = Field(default_factory=list)
    children: list["OutlineEntry"] = Field(default_factory=list)


class Outline(BaseModel):
    discipline: ActivityTypeKey = "bjj"
    parent_id: uuid.UUID | None = Field(default=None, description="Where to add them")
    entries: list[OutlineEntry]


class OutlineResult(BaseModel):
    added: int
    # Already in the library under the same name and parent: kept as they were, and what was
    # pasted under them is added beneath.
    existing: int


class CoveredIn(BaseModel):
    block: Block = "technique"
    technique_id: uuid.UUID | None = None
    plan_item_id: uuid.UUID | None = None
    system_step_id: uuid.UUID | None = Field(default=None, description="Drilled in a system")
    title: Name | None = Field(default=None, description="Needed when it isn't from the library")
    notes: Notes | None = None

    @model_validator(mode="after")
    def _named(self) -> "CoveredIn":
        if self.technique_id is None and not (self.title or "").strip():
            raise ValueError("Give a technique or a title")
        return self


class CoveredOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    position: int
    block: Block
    technique_id: uuid.UUID | None
    plan_item_id: uuid.UUID | None
    system_step_id: uuid.UUID | None
    title: str
    notes: str | None


def practice(
    db: Session, user: UserModel, ids: list[uuid.UUID] | None = None
) -> dict[uuid.UUID, tuple[int, dt.date]]:
    """How many sessions covered each technique, and the last one's date."""
    query = (
        select(
            ActivityTechnique.technique_id,
            func.count(func.distinct(ActivityTechnique.activity_id)),
            func.max(Activity.local_date),
        )
        .join(Activity, Activity.id == ActivityTechnique.activity_id)
        .where(Activity.user_id == user.id, ActivityTechnique.technique_id.is_not(None))
        .group_by(ActivityTechnique.technique_id)
    )
    if ids is not None:
        query = query.where(ActivityTechnique.technique_id.in_(ids))
    return {row[0]: (row[1], row[2]) for row in db.execute(query)}


def technique_out(technique: Technique, done: tuple[int, dt.date] | None) -> TechniqueOut:
    return TechniqueOut(
        id=technique.id,
        position=technique.position,
        **{name: getattr(technique, name) for name in TechniqueIn.model_fields},
        practiced=done[0] if done else 0,
        last_practiced=done[1] if done else None,
    )


def _owned_parent(db: Session, user: UserModel, parent_id: uuid.UUID | None) -> None:
    if parent_id is None:
        return
    parent = db.get(Technique, parent_id)
    if parent is None or parent.user_id != user.id:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, detail="Unknown parent")


def _under(parent_id: uuid.UUID | None):
    """The condition for entries directly under ``parent_id`` (None: at the top)."""
    return Technique.parent_id.is_(None) if parent_id is None else Technique.parent_id == parent_id


def _next_position(db: Session, user: UserModel, parent_id: uuid.UUID | None) -> int:
    last = db.scalar(
        select(func.max(Technique.position)).where(Technique.user_id == user.id, _under(parent_id))
    )
    return 0 if last is None else last + 1


@router.get("/techniques")
def list_techniques(
    user: CurrentUser,
    db: DbSession,
    discipline: Annotated[str | None, Query(description="Only this discipline")] = None,
) -> list[TechniqueOut]:
    """The whole library, archived entries too, each in order under its parent."""
    query = select(Technique).where(Technique.user_id == user.id)
    if discipline:
        query = query.where(Technique.discipline == discipline)
    techniques = db.scalars(query.order_by(Technique.position, func.lower(Technique.name)))
    done = practice(db, user)
    return [technique_out(t, done.get(t.id)) for t in techniques]


@router.post("/techniques", status_code=status.HTTP_201_CREATED)
def create_technique(body: TechniqueIn, user: CurrentUser, db: DbSession) -> TechniqueOut:
    _owned_parent(db, user, body.parent_id)
    technique = Technique(
        user_id=user.id,
        position=_next_position(db, user, body.parent_id),
        **{**body.model_dump(), "name": body.name.strip()},
    )
    db.add(technique)
    db.commit()
    return technique_out(technique, None)


@router.get("/techniques/{technique_id}")
def read_technique(technique_id: uuid.UUID, user: CurrentUser, db: DbSession) -> TechniqueDetail:
    """With the sessions that covered it, the newest first."""
    technique = get_owned(db, Technique, technique_id, user)
    rows = db.execute(
        select(ActivityTechnique, Activity)
        .join(Activity, Activity.id == ActivityTechnique.activity_id)
        .where(ActivityTechnique.technique_id == technique.id, Activity.user_id == user.id)
        .order_by(Activity.local_date.desc(), Activity.start_at.desc().nulls_last())
    )
    names = activity_types()
    sessions = [
        TechniqueSession(
            activity_id=activity.id,
            date=activity.local_date,
            title=activity.title or (names[activity.type].name if activity.type in names else ""),
            block=covered.block,
            notes=covered.notes,
        )
        for covered, activity in rows
    ]
    done = practice(db, user, [technique.id]).get(technique.id)
    return TechniqueDetail(**technique_out(technique, done).model_dump(), sessions=sessions)


@router.patch("/techniques/{technique_id}")
def update_technique(
    technique_id: uuid.UUID, body: TechniqueUpdate, user: CurrentUser, db: DbSession
) -> TechniqueOut:
    technique = get_owned(db, Technique, technique_id, user)
    updates = changed_fields(body, required=frozenset({"name", "discipline", "links", "archived"}))
    if "parent_id" in updates and updates["parent_id"] != technique.parent_id:
        parent_id = updates["parent_id"]
        _owned_parent(db, user, parent_id)
        # Not under itself, nor under anything beneath it.
        ancestor = parent_id
        while ancestor is not None:
            if ancestor == technique.id:
                raise HTTPException(
                    status.HTTP_422_UNPROCESSABLE_CONTENT, detail="It can't go under itself"
                )
            ancestor = db.get(Technique, ancestor).parent_id
        technique.position = _next_position(db, user, parent_id)
    if "name" in updates:
        updates["name"] = updates["name"].strip()
    for name, value in updates.items():
        setattr(technique, name, value)
    db.commit()
    return technique_out(technique, practice(db, user, [technique.id]).get(technique.id))


@router.delete("/techniques/{technique_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_technique(technique_id: uuid.UUID, user: CurrentUser, db: DbSession) -> None:
    """What sat under it moves up to its parent. Sessions keep what they covered, and systems
    their steps, by name."""
    technique = get_owned(db, Technique, technique_id, user)
    for step in db.scalars(
        select(TechniqueSystemStep).where(TechniqueSystemStep.technique_id == technique.id)
    ):
        step.title = technique.name
    for system in db.scalars(
        select(TechniqueSystem).where(TechniqueSystem.start_id == technique.id)
    ):
        system.start_title = technique.name
    children = db.scalars(
        select(Technique).where(Technique.parent_id == technique.id).order_by(Technique.position)
    )
    start = _next_position(db, user, technique.parent_id)
    for offset, child in enumerate(children):
        child.parent_id = technique.parent_id
        child.position = start + offset
    db.delete(technique)
    db.commit()


@router.post("/techniques/outline")
def add_outline(body: Outline, user: CurrentUser, db: DbSession) -> OutlineResult:
    """Add a library written as an outline (pasted notes, read by the app): entries under their
    parents. One already there, by name under the same parent, is kept as it was."""
    _owned_parent(db, user, body.parent_id)

    def count(entries: list[OutlineEntry]) -> int:
        return sum(1 + count(e.children) for e in entries)

    if count(body.entries) > MAX_OUTLINE_ENTRIES:
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=f"At most {MAX_OUTLINE_ENTRIES} entries at once",
        )
    result = OutlineResult(added=0, existing=0)

    def add(entries: list[OutlineEntry], parent_id: uuid.UUID | None) -> None:
        siblings = {
            t.name.lower(): t
            for t in db.scalars(
                select(Technique).where(Technique.user_id == user.id, _under(parent_id))
            )
        }
        position = _next_position(db, user, parent_id)
        for entry in entries:
            name = entry.name.strip()
            technique = siblings.get(name.lower())
            if technique is None:
                technique = Technique(
                    user_id=user.id,
                    parent_id=parent_id,
                    discipline=body.discipline,
                    name=name,
                    kind=entry.kind,
                    level=entry.level,
                    notes=entry.notes,
                    links=entry.links,
                    position=position,
                )
                position += 1
                db.add(technique)
                db.flush()
                siblings[name.lower()] = technique
                result.added += 1
            else:
                result.existing += 1
            add(entry.children, technique.id)

    add(body.entries, body.parent_id)
    db.commit()
    return result


@router.get("/activities/{activity_id}/techniques")
def list_covered(activity_id: uuid.UUID, user: CurrentUser, db: DbSession) -> list[CoveredOut]:
    """What a session covered, in order."""
    get_owned(db, Activity, activity_id, user)
    rows = db.scalars(
        select(ActivityTechnique)
        .where(ActivityTechnique.activity_id == activity_id)
        .order_by(ActivityTechnique.position)
    )
    return [CoveredOut.model_validate(row) for row in rows]


@router.put("/activities/{activity_id}/techniques")
def replace_covered(
    activity_id: uuid.UUID, body: list[CoveredIn], user: CurrentUser, db: DbSession
) -> list[CoveredOut]:
    """Set what a session covered: the whole list, in order."""
    get_owned(db, Activity, activity_id, user)
    technique_ids = {c.technique_id for c in body if c.technique_id}
    techniques = {
        t.id: t
        for t in db.scalars(
            select(Technique).where(Technique.user_id == user.id, Technique.id.in_(technique_ids))
        )
    }
    if technique_ids - techniques.keys():
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, detail="Unknown technique")
    item_ids = {c.plan_item_id for c in body if c.plan_item_id}
    owned_items = set(
        db.scalars(
            select(SessionPlanItem.id)
            .join(SessionPlan, SessionPlan.id == SessionPlanItem.plan_id)
            .where(SessionPlan.user_id == user.id, SessionPlanItem.id.in_(item_ids))
        )
    )
    if item_ids - owned_items:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, detail="Unknown plan block")
    step_ids = {c.system_step_id for c in body if c.system_step_id}
    owned_steps = set(
        db.scalars(
            select(TechniqueSystemStep.id)
            .join(TechniqueSystem, TechniqueSystem.id == TechniqueSystemStep.system_id)
            .where(TechniqueSystem.user_id == user.id, TechniqueSystemStep.id.in_(step_ids))
        )
    )
    if step_ids - owned_steps:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, detail="Unknown system step")

    for row in db.scalars(
        select(ActivityTechnique).where(ActivityTechnique.activity_id == activity_id)
    ):
        db.delete(row)
    db.flush()
    rows = []
    for position, covered in enumerate(body):
        title = (covered.title or "").strip()
        if covered.technique_id and not title:
            title = techniques[covered.technique_id].name
        row = ActivityTechnique(
            activity_id=activity_id,
            position=position,
            block=covered.block,
            technique_id=covered.technique_id,
            plan_item_id=covered.plan_item_id,
            system_step_id=covered.system_step_id,
            title=title,
            notes=(covered.notes or "").strip() or None,
        )
        db.add(row)
        rows.append(row)
    db.commit()
    return [CoveredOut.model_validate(row) for row in rows]
