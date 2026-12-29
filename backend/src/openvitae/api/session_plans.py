"""Class plans: blocks in order, each a technique from the library or anything written in."""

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
from openvitae.api.techniques import Block, Links, Name
from openvitae.ids import uuid7
from openvitae.models import (
    Activity,
    ActivityTechnique,
    SessionPlan,
    SessionPlanItem,
    Technique,
    User,
)

router = APIRouter(prefix="/session-plans", tags=["techniques"])

PlanName = Annotated[str, Field(min_length=1, max_length=100)]
Minutes = Annotated[int, Field(ge=1, le=600)]


class SessionPlanItemIn(BaseModel):
    id: uuid.UUID | None = Field(default=None, description="Keep a block's id to keep its history")
    block: Block = "technique"
    technique_id: uuid.UUID | None = None
    title: Name | None = Field(default=None, description="Needed when it isn't from the library")
    minutes: Minutes | None = None
    notes: Notes | None = None

    @model_validator(mode="after")
    def _named(self) -> "SessionPlanItemIn":
        if self.technique_id is None and not (self.title or "").strip():
            raise ValueError("Give each block a technique or a title")
        return self


class SessionPlanIn(BaseModel):
    name: PlanName
    discipline: ActivityTypeKey = "bjj"
    notes: Notes | None = None
    links: Links = Field(default_factory=list)
    archived: bool = False
    items: Annotated[list[SessionPlanItemIn], Field(max_length=100)] = Field(default_factory=list)


class SessionPlanItemOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    block: Block
    technique_id: uuid.UUID | None
    title: str | None
    minutes: int | None
    notes: str | None


class SessionPlanOut(BaseModel):
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)

    id: uuid.UUID
    name: str
    discipline: str
    notes: str | None
    links: list[str]
    archived: bool
    items: list[SessionPlanItemOut]
    # Derived: the blocks' minutes added up, and the sessions logged from it.
    minutes: int
    times_used: int
    last_used: dt.date | None


def _outs(db: Session, user: User, plans: list[SessionPlan]) -> list[SessionPlanOut]:
    item_plan = {item.id: plan.id for plan in plans for item in plan.items}
    used: dict[uuid.UUID, tuple[int, dt.date]] = {}
    if item_plan:
        rows = db.execute(
            select(
                ActivityTechnique.plan_item_id,
                ActivityTechnique.activity_id,
                Activity.local_date,
            )
            .join(Activity, Activity.id == ActivityTechnique.activity_id)
            .where(Activity.user_id == user.id, ActivityTechnique.plan_item_id.in_(item_plan))
        )
        sessions: dict[uuid.UUID, dict[uuid.UUID, dt.date]] = {}
        for item_id, activity_id, date in rows:
            sessions.setdefault(item_plan[item_id], {})[activity_id] = date
        used = {plan_id: (len(s), max(s.values())) for plan_id, s in sessions.items()}
    return [
        SessionPlanOut(
            id=plan.id,
            name=plan.name,
            discipline=plan.discipline,
            notes=plan.notes,
            links=plan.links,
            archived=plan.archived,
            items=[SessionPlanItemOut.model_validate(item) for item in plan.items],
            minutes=sum(item.minutes or 0 for item in plan.items),
            times_used=used[plan.id][0] if plan.id in used else 0,
            last_used=used[plan.id][1] if plan.id in used else None,
        )
        for plan in plans
    ]


def _apply(db: Session, user: User, plan: SessionPlan, body: SessionPlanIn) -> None:
    technique_ids = {item.technique_id for item in body.items if item.technique_id}
    owned = set(
        db.scalars(
            select(Technique.id).where(
                Technique.user_id == user.id, Technique.id.in_(technique_ids)
            )
        )
    )
    if technique_ids - owned:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, detail="Unknown technique")
    plan.name = body.name.strip()
    plan.discipline = body.discipline
    plan.notes = body.notes
    plan.links = body.links
    plan.archived = body.archived
    existing = {item.id: item for item in plan.items}
    items = []
    for position, item_in in enumerate(body.items):
        item = existing.pop(item_in.id, None) if item_in.id else None
        if item is None:
            item = SessionPlanItem(id=uuid7())
        item.position = position
        item.block = item_in.block
        item.technique_id = item_in.technique_id
        item.title = (item_in.title or "").strip() or None
        item.minutes = item_in.minutes
        item.notes = item_in.notes
        items.append(item)
    plan.items = items  # blocks no longer listed are deleted


@router.get("")
def list_plans(user: CurrentUser, db: DbSession) -> list[SessionPlanOut]:
    plans = db.scalars(
        select(SessionPlan)
        .where(SessionPlan.user_id == user.id)
        .order_by(func.lower(SessionPlan.name))
    )
    return _outs(db, user, list(plans))


@router.post("", status_code=status.HTTP_201_CREATED)
def create_plan(body: SessionPlanIn, user: CurrentUser, db: DbSession) -> SessionPlanOut:
    plan = SessionPlan(user_id=user.id, items=[])
    _apply(db, user, plan, body)
    db.add(plan)
    db.commit()
    return _outs(db, user, [plan])[0]


@router.get("/{plan_id}")
def read_plan(plan_id: uuid.UUID, user: CurrentUser, db: DbSession) -> SessionPlanOut:
    return _outs(db, user, [get_owned(db, SessionPlan, plan_id, user)])[0]


@router.put("/{plan_id}")
def replace_plan(
    plan_id: uuid.UUID, body: SessionPlanIn, user: CurrentUser, db: DbSession
) -> SessionPlanOut:
    """Save the whole plan. Blocks sent with their id keep their history."""
    plan = get_owned(db, SessionPlan, plan_id, user)
    _apply(db, user, plan, body)
    db.commit()
    return _outs(db, user, [plan])[0]


@router.delete("/{plan_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_plan(plan_id: uuid.UUID, user: CurrentUser, db: DbSession) -> None:
    """Sessions logged from it keep what they covered."""
    db.delete(get_owned(db, SessionPlan, plan_id, user))
    db.commit()
