"""Symptoms: pain, injuries and illness."""

import datetime as dt
import uuid
from typing import Annotated, Literal

from fastapi import APIRouter, HTTPException, Query, status
from pydantic import BaseModel, ConfigDict, Field, model_validator
from sqlalchemy import select

from openvitae.api.activities import Notes
from openvitae.api.common import changed_fields, get_owned
from openvitae.api.deps import CurrentUser, DbSession
from openvitae.api.planning import _check_owned, _today
from openvitae.models import Activity, Symptom

router = APIRouter(prefix="/symptoms", tags=["symptoms"])

SymptomKind = Literal["pain", "injury", "illness", "fatigue", "other"]
BodyArea = Annotated[str, Field(min_length=1, max_length=100)]
Severity = Annotated[int, Field(ge=1, le=10, description="1 (barely) to 10 (worst)")]
ENDS_TOO_EARLY = "It can't be over before it started"


class SymptomIn(BaseModel):
    kind: SymptomKind = "pain"
    body_area: BodyArea | None = None
    severity: Severity | None = None
    started_on: dt.date
    resolved_on: dt.date | None = None
    activity_id: uuid.UUID | None = None
    notes: Notes | None = None

    @model_validator(mode="after")
    def _over_after_it_started(self) -> "SymptomIn":
        if self.resolved_on is not None and self.resolved_on < self.started_on:
            raise ValueError(ENDS_TOO_EARLY)
        return self


class SymptomUpdate(BaseModel):
    kind: SymptomKind | None = None
    body_area: BodyArea | None = None
    severity: Severity | None = None
    started_on: dt.date | None = None
    resolved_on: dt.date | None = None
    activity_id: uuid.UUID | None = None
    notes: Notes | None = None


class SymptomOut(SymptomIn):
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)

    id: uuid.UUID
    # Derived: still going (not resolved), and for how many days, counting both ends.
    ongoing: bool
    days: int


def _out(symptom: Symptom, today: dt.date) -> SymptomOut:
    end = symptom.resolved_on or max(today, symptom.started_on)
    return SymptomOut(
        id=symptom.id,
        **{name: getattr(symptom, name) for name in SymptomIn.model_fields},
        ongoing=symptom.resolved_on is None,
        days=(end - symptom.started_on).days + 1,
    )


@router.get("")
def list_symptoms(
    user: CurrentUser,
    db: DbSession,
    activity_id: Annotated[uuid.UUID | None, Query(description="Only those tied to it")] = None,
) -> list[SymptomOut]:
    """Ongoing first, then the most recent."""
    query = select(Symptom).where(Symptom.user_id == user.id)
    if activity_id:
        query = query.where(Symptom.activity_id == activity_id)
    symptoms = db.scalars(query.order_by(Symptom.started_on.desc(), Symptom.created_at.desc()))
    today = _today(db, user)
    return sorted(
        (_out(s, today) for s in symptoms), key=lambda s: not s.ongoing
    )  # stable: date order within each group


@router.post("", status_code=status.HTTP_201_CREATED)
def create_symptom(body: SymptomIn, user: CurrentUser, db: DbSession) -> SymptomOut:
    _check_owned(db, user, Activity, body.activity_id, "activity")
    symptom = Symptom(user_id=user.id, **body.model_dump())
    db.add(symptom)
    db.commit()
    return _out(symptom, _today(db, user))


@router.patch("/{symptom_id}")
def update_symptom(
    symptom_id: uuid.UUID, body: SymptomUpdate, user: CurrentUser, db: DbSession
) -> SymptomOut:
    symptom = get_owned(db, Symptom, symptom_id, user)
    updates = changed_fields(body, required=frozenset({"kind", "started_on"}))
    _check_owned(db, user, Activity, updates.get("activity_id"), "activity")
    for name, value in updates.items():
        setattr(symptom, name, value)
    if symptom.resolved_on is not None and symptom.resolved_on < symptom.started_on:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, detail=ENDS_TOO_EARLY)
    db.commit()
    return _out(symptom, _today(db, user))


@router.delete("/{symptom_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_symptom(symptom_id: uuid.UUID, user: CurrentUser, db: DbSession) -> None:
    db.delete(get_owned(db, Symptom, symptom_id, user))
    db.commit()
