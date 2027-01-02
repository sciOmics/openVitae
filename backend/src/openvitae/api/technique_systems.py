"""Systems: chains of techniques to drill, from a starting position, each step with the reaction
that leads to it (armbar; they pull the elbow free: triangle; they posture up: omoplata)."""

import datetime as dt
import uuid
from typing import Annotated

from fastapi import APIRouter, HTTPException, status
from pydantic import BaseModel, ConfigDict, Field, model_validator
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from openvitae.api.activities import ActivityTypeKey, Notes
from openvitae.api.common import get_owned
from openvitae.api.deps import CurrentUser, DbSession
from openvitae.api.techniques import Links, Name
from openvitae.ids import uuid7
from openvitae.models import (
    Activity,
    ActivityTechnique,
    Technique,
    TechniqueSystem,
    TechniqueSystemStep,
    User,
)

router = APIRouter(prefix="/technique-systems", tags=["techniques"])

SystemName = Annotated[str, Field(min_length=1, max_length=100)]
Reaction = Annotated[str, Field(max_length=200)]


class SystemStepIn(BaseModel):
    id: uuid.UUID | None = Field(default=None, description="Keep a step's id to keep its history")
    technique_id: uuid.UUID | None = None
    title: Name | None = Field(default=None, description="Needed when it isn't from the library")
    reaction: Reaction | None = Field(
        default=None, description="What the partner does that leads to this step"
    )
    notes: Notes | None = None

    @model_validator(mode="after")
    def _named(self) -> "SystemStepIn":
        if self.technique_id is None and not (self.title or "").strip():
            raise ValueError("Give each step a technique or a title")
        return self


class SystemIn(BaseModel):
    name: SystemName
    discipline: ActivityTypeKey = "bjj"
    start_id: uuid.UUID | None = Field(default=None, description="The position it starts from")
    start_title: Name | None = Field(default=None, description="Or where it starts, written in")
    notes: Notes | None = None
    links: Links = Field(default_factory=list)
    archived: bool = False
    steps: Annotated[list[SystemStepIn], Field(max_length=30)] = Field(default_factory=list)


class SystemStepOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    technique_id: uuid.UUID | None
    title: str | None
    reaction: str | None
    notes: str | None


class SystemOut(BaseModel):
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)

    id: uuid.UUID
    name: str
    discipline: str
    start_id: uuid.UUID | None
    start_title: str | None
    notes: str | None
    links: list[str]
    archived: bool
    steps: list[SystemStepOut]
    # Derived: the sessions that drilled it, and the last of them.
    times_drilled: int
    last_drilled: dt.date | None


def _outs(db: Session, user: User, systems: list[TechniqueSystem]) -> list[SystemOut]:
    step_system = {step.id: system.id for system in systems for step in system.steps}
    drilled: dict[uuid.UUID, tuple[int, dt.date]] = {}
    if step_system:
        rows = db.execute(
            select(
                ActivityTechnique.system_step_id,
                ActivityTechnique.activity_id,
                Activity.local_date,
            )
            .join(Activity, Activity.id == ActivityTechnique.activity_id)
            .where(Activity.user_id == user.id, ActivityTechnique.system_step_id.in_(step_system))
        )
        sessions: dict[uuid.UUID, dict[uuid.UUID, dt.date]] = {}
        for step_id, activity_id, date in rows:
            sessions.setdefault(step_system[step_id], {})[activity_id] = date
        drilled = {system_id: (len(s), max(s.values())) for system_id, s in sessions.items()}
    return [
        SystemOut(
            id=system.id,
            name=system.name,
            discipline=system.discipline,
            start_id=system.start_id,
            start_title=system.start_title,
            notes=system.notes,
            links=system.links,
            archived=system.archived,
            steps=[SystemStepOut.model_validate(step) for step in system.steps],
            times_drilled=drilled[system.id][0] if system.id in drilled else 0,
            last_drilled=drilled[system.id][1] if system.id in drilled else None,
        )
        for system in systems
    ]


def _apply(db: Session, user: User, system: TechniqueSystem, body: SystemIn) -> None:
    technique_ids = {step.technique_id for step in body.steps if step.technique_id}
    if body.start_id:
        technique_ids.add(body.start_id)
    owned = set(
        db.scalars(
            select(Technique.id).where(
                Technique.user_id == user.id, Technique.id.in_(technique_ids)
            )
        )
    )
    if technique_ids - owned:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, detail="Unknown technique")
    system.name = body.name.strip()
    system.discipline = body.discipline
    system.start_id = body.start_id
    system.start_title = None if body.start_id else (body.start_title or "").strip() or None
    system.notes = body.notes
    system.links = body.links
    system.archived = body.archived
    existing = {step.id: step for step in system.steps}
    steps = []
    for position, step_in in enumerate(body.steps):
        step = existing.pop(step_in.id, None) if step_in.id else None
        if step is None:
            step = TechniqueSystemStep(id=uuid7())
        step.position = position
        step.technique_id = step_in.technique_id
        step.title = None if step_in.technique_id else (step_in.title or "").strip() or None
        # The first step is where it starts: nothing leads to it.
        step.reaction = None if position == 0 else (step_in.reaction or "").strip() or None
        step.notes = step_in.notes
        steps.append(step)
    system.steps = steps  # steps no longer listed are deleted


@router.get("")
def list_systems(user: CurrentUser, db: DbSession) -> list[SystemOut]:
    systems = db.scalars(
        select(TechniqueSystem)
        .where(TechniqueSystem.user_id == user.id)
        .order_by(func.lower(TechniqueSystem.name))
    )
    return _outs(db, user, list(systems))


@router.post("", status_code=status.HTTP_201_CREATED)
def create_system(body: SystemIn, user: CurrentUser, db: DbSession) -> SystemOut:
    system = TechniqueSystem(user_id=user.id, steps=[])
    _apply(db, user, system, body)
    db.add(system)
    db.commit()
    return _outs(db, user, [system])[0]


@router.get("/{system_id}")
def read_system(system_id: uuid.UUID, user: CurrentUser, db: DbSession) -> SystemOut:
    return _outs(db, user, [get_owned(db, TechniqueSystem, system_id, user)])[0]


@router.put("/{system_id}")
def replace_system(
    system_id: uuid.UUID, body: SystemIn, user: CurrentUser, db: DbSession
) -> SystemOut:
    """Save the whole system. Steps sent with their id keep their history."""
    system = get_owned(db, TechniqueSystem, system_id, user)
    _apply(db, user, system, body)
    db.commit()
    return _outs(db, user, [system])[0]


@router.delete("/{system_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_system(system_id: uuid.UUID, user: CurrentUser, db: DbSession) -> None:
    """Sessions that drilled it keep what they covered."""
    db.delete(get_owned(db, TechniqueSystem, system_id, user))
    db.commit()
