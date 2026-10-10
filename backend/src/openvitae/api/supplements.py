"""Supplements (creatine, protein shakes, …) and when they were taken."""

import datetime as dt
import uuid
from typing import Annotated, Literal
from zoneinfo import ZoneInfo

from fastapi import APIRouter, HTTPException, Path, Query, Request, Response, status
from pydantic import BaseModel, ConfigDict, Field, ValidationError
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from openvitae.api.common import (
    TimeZoneName,
    changed_fields,
    get_owned,
    local_to_utc,
    utc_to_local_time,
)
from openvitae.api.deps import AppSettings, CurrentUser, DbSession
from openvitae.api.food import Barcode
from openvitae.api.profile import get_profile
from openvitae.ids import uuid7
from openvitae.models import Supplement, SupplementIntake, User
from openvitae.services.food_lookup import LookupFailed, look_up_supplement

router = APIRouter(prefix="/supplements", tags=["supplements"])

Schedule = Literal["daily", "training_days", "as_needed"]
Name = Annotated[str, Field(min_length=1, max_length=100)]
Unit = Annotated[str, Field(min_length=1, max_length=20, description="g, mg, scoop, capsule…")]
Dose = Annotated[float, Field(gt=0, le=100_000)]
Grams = Annotated[float, Field(ge=0, le=1000)]
Calories = Annotated[float, Field(ge=0, le=10_000)]
Notes = Annotated[str, Field(max_length=2000)]
IntakeNote = Annotated[str, Field(max_length=500)]

# How far back streaks are counted.
STREAK_HORIZON_DAYS = 400


class SupplementIn(BaseModel):
    name: Name
    dose: Dose
    unit: Unit
    schedule: Schedule = "daily"
    protein_g: Grams | None = Field(default=None, description="Per dose")
    calories: Calories | None = Field(default=None, description="Per dose")
    notes: Notes | None = None
    archived: bool = False
    barcode: Barcode | None = None


class SupplementUpdate(BaseModel):
    name: Name | None = None
    dose: Dose | None = None
    unit: Unit | None = None
    schedule: Schedule | None = None
    protein_g: Grams | None = None
    calories: Calories | None = None
    notes: Notes | None = None
    archived: bool | None = None
    barcode: Barcode | None = None


class SupplementOut(SupplementIn):
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)

    id: uuid.UUID
    last_taken_on: dt.date | None
    # Consecutive days taken, up to today (or yesterday, if not yet taken today). Daily only.
    streak_days: int | None


class SupplementBarcode(BaseModel):
    # One of your supplements with that barcode; or else what Open Food Facts knows, to confirm.
    supplement: SupplementOut | None
    found: SupplementIn | None


class IntakeIn(BaseModel):
    id: uuid.UUID | None = Field(
        default=None, description="Optional client-generated id; repeating a create is harmless."
    )
    supplement_id: uuid.UUID
    date: dt.date | None = Field(default=None, description="Default: today, in the profile's zone")
    time: dt.time | None = None
    timezone: TimeZoneName | None = None
    amount: Dose | None = Field(default=None, description="Default: the supplement's dose")
    note: IntakeNote | None = None


class IntakeOut(BaseModel):
    id: uuid.UUID
    supplement_id: uuid.UUID
    supplement_name: str
    date: dt.date
    time: dt.time | None
    timezone: str | None
    amount: float
    unit: str
    note: str | None
    source: str
    created_at: dt.datetime


class DayItem(BaseModel):
    supplement: SupplementOut
    intakes: list[IntakeOut]


class Day(BaseModel):
    date: dt.date
    items: list[DayItem]


REQUIRED = frozenset({"name", "dose", "unit", "schedule", "archived"})


def _today(db: Session, user: User) -> dt.date:
    return dt.datetime.now(ZoneInfo(get_profile(db, user).timezone)).date()


def _streak(taken: set[dt.date], today: dt.date) -> int:
    day = today if today in taken else today - dt.timedelta(days=1)
    count = 0
    while day in taken:
        count += 1
        day -= dt.timedelta(days=1)
    return count


def _outs(db: Session, user: User, supplements: list[Supplement]) -> list[SupplementOut]:
    today = _today(db, user)
    rows = db.execute(
        select(SupplementIntake.supplement_id, SupplementIntake.local_date)
        .where(
            SupplementIntake.user_id == user.id,
            SupplementIntake.local_date >= today - dt.timedelta(days=STREAK_HORIZON_DAYS),
        )
        .distinct()
    )
    taken: dict[uuid.UUID, set[dt.date]] = {}
    for supplement_id, day in rows:
        taken.setdefault(supplement_id, set()).add(day)
    last = dict(
        db.execute(
            select(SupplementIntake.supplement_id, func.max(SupplementIntake.local_date))
            .where(SupplementIntake.user_id == user.id)
            .group_by(SupplementIntake.supplement_id)
        ).all()
    )
    return [
        SupplementOut(
            id=s.id,
            name=s.name,
            dose=s.dose,
            unit=s.unit,
            schedule=s.schedule,
            protein_g=s.protein_g,
            calories=s.calories,
            notes=s.notes,
            archived=s.archived,
            barcode=s.barcode,
            last_taken_on=last.get(s.id),
            streak_days=_streak(taken.get(s.id, set()), today) if s.schedule == "daily" else None,
        )
        for s in supplements
    ]


def _intake_out(intake: SupplementIntake) -> IntakeOut:
    return IntakeOut(
        id=intake.id,
        supplement_id=intake.supplement_id,
        supplement_name=intake.supplement.name,
        date=intake.local_date,
        time=utc_to_local_time(intake.taken_at, intake.timezone),
        timezone=intake.timezone,
        amount=intake.amount,
        unit=intake.supplement.unit,
        note=intake.note,
        source=intake.source,
        created_at=intake.created_at,
    )


def _commit(db: Session) -> None:
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(
            status.HTTP_409_CONFLICT, detail="A supplement with that name exists"
        ) from None


@router.get("")
def list_supplements(user: CurrentUser, db: DbSession) -> list[SupplementOut]:
    supplements = db.scalars(
        select(Supplement)
        .where(Supplement.user_id == user.id)
        .order_by(func.lower(Supplement.name))
    )
    return _outs(db, user, list(supplements))


@router.post("", status_code=status.HTTP_201_CREATED)
def create_supplement(body: SupplementIn, user: CurrentUser, db: DbSession) -> SupplementOut:
    supplement = Supplement(user_id=user.id, **{**body.model_dump(), "name": body.name.strip()})
    db.add(supplement)
    _commit(db)
    return _outs(db, user, [supplement])[0]


@router.get("/barcode/{barcode}")
def supplement_by_barcode(
    barcode: Annotated[str, Path(pattern=r"^\d{6,14}$")],
    request: Request,
    user: CurrentUser,
    db: DbSession,
    settings: AppSettings,
) -> SupplementBarcode:
    """One of your supplements with this barcode, or else the product as Open Food Facts knows
    it, to confirm and save as a new supplement. Only the barcode is sent there."""
    mine = db.scalar(
        select(Supplement)
        .where(
            Supplement.user_id == user.id,
            Supplement.barcode == barcode,
            Supplement.archived.is_(False),
        )
        .limit(1)
    )
    if mine is not None:
        return SupplementBarcode(supplement=_outs(db, user, [mine])[0], found=None)
    try:
        found = look_up_supplement(
            settings.food_lookup_url, barcode, request.app.state.food_lookup_get
        )
    except LookupFailed as error:
        raise HTTPException(status.HTTP_502_BAD_GATEWAY, detail=str(error)) from None
    try:
        draft = SupplementIn.model_validate(found) if found else None
    except ValidationError:
        draft = None
    if draft is None:
        raise HTTPException(
            status.HTTP_404_NOT_FOUND, detail="Open Food Facts doesn't know that barcode"
        )
    return SupplementBarcode(supplement=None, found=draft)


@router.get("/day")
def supplement_day(
    user: CurrentUser,
    db: DbSession,
    date: Annotated[dt.date | None, Query(description="Default: today")] = None,
) -> Day:
    """Active supplements with what was taken on one day, for the daily checklist."""
    day = date or _today(db, user)
    supplements = list(
        db.scalars(
            select(Supplement)
            .where(Supplement.user_id == user.id, Supplement.archived.is_(False))
            .order_by(func.lower(Supplement.name))
        )
    )
    intakes = db.scalars(
        select(SupplementIntake)
        .where(SupplementIntake.user_id == user.id, SupplementIntake.local_date == day)
        .order_by(SupplementIntake.created_at)
    )
    by_supplement: dict[uuid.UUID, list[IntakeOut]] = {}
    for intake in intakes:
        by_supplement.setdefault(intake.supplement_id, []).append(_intake_out(intake))
    return Day(
        date=day,
        items=[
            DayItem(supplement=out, intakes=by_supplement.get(out.id, []))
            for out in _outs(db, user, supplements)
        ],
    )


@router.get("/intakes")
def list_intakes(
    user: CurrentUser,
    db: DbSession,
    start: Annotated[dt.date | None, Query()] = None,
    end: Annotated[dt.date | None, Query()] = None,
    supplement_id: Annotated[uuid.UUID | None, Query()] = None,
    limit: Annotated[int, Query(ge=1, le=5000)] = 500,
) -> list[IntakeOut]:
    """Newest first."""
    query = select(SupplementIntake).where(SupplementIntake.user_id == user.id)
    if start:
        query = query.where(SupplementIntake.local_date >= start)
    if end:
        query = query.where(SupplementIntake.local_date <= end)
    if supplement_id:
        query = query.where(SupplementIntake.supplement_id == supplement_id)
    query = query.order_by(
        SupplementIntake.local_date.desc(), SupplementIntake.created_at.desc()
    ).limit(limit)
    return [_intake_out(i) for i in db.scalars(query)]


@router.post("/intakes", status_code=status.HTTP_201_CREATED)
def create_intake(
    body: IntakeIn, response: Response, user: CurrentUser, db: DbSession
) -> IntakeOut:
    """Record taking a supplement; the dose and date default to the usual dose and today."""
    if body.id is not None and (existing := db.get(SupplementIntake, body.id)) is not None:
        if existing.user_id != user.id:
            raise HTTPException(status.HTTP_409_CONFLICT, detail="Id already in use")
        response.status_code = status.HTTP_200_OK  # a retried request
        return _intake_out(existing)
    supplement = db.get(Supplement, body.supplement_id)
    if supplement is None or supplement.user_id != user.id:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, detail="Unknown supplement")
    timezone = body.timezone or get_profile(db, user).timezone
    day = body.date or dt.datetime.now(ZoneInfo(timezone)).date()
    intake = SupplementIntake(
        id=body.id or uuid7(),
        user_id=user.id,
        supplement=supplement,
        local_date=day,
        taken_at=local_to_utc(day, body.time, timezone),
        timezone=timezone,
        amount=body.amount or supplement.dose,
        note=body.note,
    )
    db.add(intake)
    db.commit()
    return _intake_out(intake)


@router.delete("/intakes/{intake_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_intake(intake_id: uuid.UUID, user: CurrentUser, db: DbSession) -> None:
    db.delete(get_owned(db, SupplementIntake, intake_id, user))
    db.commit()


@router.patch("/{supplement_id}")
def update_supplement(
    supplement_id: uuid.UUID, body: SupplementUpdate, user: CurrentUser, db: DbSession
) -> SupplementOut:
    supplement = get_owned(db, Supplement, supplement_id, user)
    for name, value in changed_fields(body, required=REQUIRED).items():
        setattr(supplement, name, value.strip() if name == "name" else value)
    _commit(db)
    return _outs(db, user, [supplement])[0]


@router.delete("/{supplement_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_supplement(supplement_id: uuid.UUID, user: CurrentUser, db: DbSession) -> None:
    """Only supplements never taken can be deleted; archive the others to hide them."""
    supplement = get_owned(db, Supplement, supplement_id, user)
    taken = db.scalar(
        select(func.count())
        .select_from(SupplementIntake)
        .where(SupplementIntake.supplement_id == supplement.id)
    )
    if taken:
        raise HTTPException(
            status.HTTP_409_CONFLICT,
            detail=f"Taken {taken} times. Archive it instead to keep its history.",
        )
    db.delete(supplement)
    db.commit()
