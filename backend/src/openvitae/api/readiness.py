"""Readiness: whether today is a day to train as planned, go easy or rest, with the reasons, and
on an easy or rest day a suggestion for today's hard session: swap it with an easier one in the
next few days, or move it to a day without a hard one."""

import datetime as dt
import uuid
from typing import Annotated, Literal

from fastapi import APIRouter, Query
from pydantic import BaseModel
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from openvitae.analysis import normal_range
from openvitae.api.deps import CurrentUser, DbSession, UserCatalog
from openvitae.api.insights import BASELINE_DAYS, training_load
from openvitae.api.planning import _today
from openvitae.catalog import activity_types
from openvitae.models import Measurement, PlannedWorkout, Symptom, User, WorkoutTemplate
from openvitae.services.planning import is_hard, status_of

router = APIRouter(prefix="/insights", tags=["insights"], dependencies=[UserCatalog])

# Under six hours, or an hour and a half under the usual night, is a short night.
SHORT_NIGHT_H = 6
USUAL_NIGHTS = 14
UNDER_USUAL_H = 1.5
# Seven-day load half as much again as the four-week average: the usual line for "too fast".
LOAD_RATIO_HIGH = 1.5
# Garmin's training readiness: under 50 is "low" or "poor".
GARMIN_LOW = 50
# This many reasons for caution together make a rest day.
REST_AT = 3
# A hard session moves at most this many days.
MOVE_WITHIN_DAYS = 3

Verdict = Literal["go", "easy", "rest"]
Signal = Literal["good", "caution", "stop"]


class Reason(BaseModel):
    kind: Literal[
        "hrv", "resting_hr", "sleep", "load", "garmin", "illness", "pain", "injury", "fatigue"
    ]
    signal: Signal
    value: float | None = None
    # The normal range (HRV, resting heart rate: mean ± one standard deviation of the 60 days
    # before), or the usual night's sleep, to compare with.
    low: float | None = None
    high: float | None = None
    usual: float | None = None
    # An ongoing illness, ache or injury.
    since: dt.date | None = None
    body_area: str | None = None
    severity: int | None = None


class Suggestion(BaseModel):
    planned_id: uuid.UUID
    title: str
    kind: Literal["swap", "move"]
    # Where the hard session goes; on a swap, the other session comes to today.
    to_date: dt.date
    other_id: uuid.UUID | None = None
    other_title: str | None = None


class Readiness(BaseModel):
    date: dt.date
    # None: no readings, load or symptoms to judge by.
    verdict: Verdict | None
    reasons: list[Reason]
    suggestion: Suggestion | None


def _daily(db: Session, user: User, metric: str, first: dt.date, last: dt.date):
    rows = db.execute(
        select(Measurement.local_date, func.avg(Measurement.value))
        .where(
            Measurement.user_id == user.id,
            Measurement.metric == metric,
            Measurement.local_date.between(first, last),
        )
        .group_by(Measurement.local_date)
    )
    return {day: value for day, value in rows}


def _against_normal(
    db: Session, user: User, metric: Literal["hrv", "resting_hr"], day: dt.date
) -> Reason | None:
    """Today's reading against the normal range of the days before; HRV is a worry when low,
    resting heart rate when high."""
    daily = _daily(db, user, metric, day - dt.timedelta(days=BASELINE_DAYS), day)
    if day not in daily:
        return None
    normal = normal_range([value for d, value in daily.items() if d < day])
    if normal is None:
        return None
    value = daily[day]
    off = value < normal[0] if metric == "hrv" else value > normal[1]
    return Reason(
        kind=metric,
        signal="caution" if off else "good",
        value=round(value, 1),
        low=round(normal[0], 1),
        high=round(normal[1], 1),
    )


def _sleep(db: Session, user: User, day: dt.date) -> Reason | None:
    """Last night (a night's sleep is dated the morning it ends)."""
    daily = _daily(db, user, "sleep_duration", day - dt.timedelta(days=USUAL_NIGHTS), day)
    if day not in daily:
        return None
    nights = [value for d, value in daily.items() if d < day]
    usual = sum(nights) / len(nights) if len(nights) >= 5 else None
    hours = daily[day]
    short = hours < SHORT_NIGHT_H or (usual is not None and hours < usual - UNDER_USUAL_H)
    return Reason(
        kind="sleep",
        signal="caution" if short else "good",
        value=round(hours, 2),
        usual=round(usual, 2) if usual is not None else None,
    )


def _load(db: Session, user: User, day: dt.date) -> Reason | None:
    """The load going into today: the ratio of the week's to the four weeks' as of yesterday."""
    yesterday = day - dt.timedelta(days=1)
    ratio = training_load(user, db, start=yesterday, end=yesterday).days[0].ratio
    if ratio is None:
        return None
    return Reason(kind="load", signal="caution" if ratio > LOAD_RATIO_HIGH else "good", value=ratio)


def _garmin(db: Session, user: User, day: dt.date) -> Reason | None:
    value = _daily(db, user, "training_readiness", day, day).get(day)
    if value is None:
        return None
    return Reason(kind="garmin", signal="caution" if value < GARMIN_LOW else "good", value=value)


def _symptoms(db: Session, user: User, day: dt.date) -> list[Reason]:
    """An illness means rest; an ache, injury or tiredness, taking it easy."""
    ongoing = db.scalars(
        select(Symptom)
        .where(
            Symptom.user_id == user.id,
            Symptom.started_on <= day,
            or_(Symptom.resolved_on.is_(None), Symptom.resolved_on >= day),
            Symptom.kind.in_(("illness", "pain", "injury", "fatigue")),
        )
        .order_by(Symptom.started_on)
    )
    return [
        Reason(
            kind=symptom.kind,
            signal="stop" if symptom.kind == "illness" else "caution",
            since=symptom.started_on,
            body_area=symptom.body_area,
            severity=symptom.severity,
        )
        for symptom in ongoing
    ]


def verdict_of(reasons: list[Reason]) -> Verdict | None:
    if not reasons:
        return None
    cautions = sum(reason.signal == "caution" for reason in reasons)
    if any(reason.signal == "stop" for reason in reasons) or cautions >= REST_AT:
        return "rest"
    return "easy" if cautions else "go"


def _name(db: Session, planned: PlannedWorkout) -> str:
    if planned.title:
        return planned.title
    if planned.template_id and (template := db.get(WorkoutTemplate, planned.template_id)):
        return template.name
    kind = activity_types().get(planned.type)
    return kind.name if kind else planned.type


def _suggest(db: Session, user: User, day: dt.date, verdict: Verdict) -> Suggestion | None:
    """For today's first hard session still to do: on an easy day, swap it with the next
    easier session within a few days; otherwise (or without one) move it to the first of those
    days without a hard session. A rest day moves it rather than bring another session in."""
    last = day + dt.timedelta(days=MOVE_WITHIN_DAYS)
    planned = [
        p
        for p in db.scalars(
            select(PlannedWorkout)
            .where(PlannedWorkout.user_id == user.id, PlannedWorkout.date.between(day, last))
            .order_by(PlannedWorkout.date)
        )
        if status_of(p, day) == "planned"
    ]
    hard = next((p for p in planned if p.date == day and is_hard(p)), None)
    if hard is None:
        return None
    later = [p for p in planned if p.date > day]
    if verdict == "easy":
        easier = next((p for p in later if not is_hard(p)), None)
        if easier is not None:
            return Suggestion(
                planned_id=hard.id,
                title=_name(db, hard),
                kind="swap",
                to_date=easier.date,
                other_id=easier.id,
                other_title=_name(db, easier),
            )
    busy = {p.date for p in later if is_hard(p)}
    for n in range(1, MOVE_WITHIN_DAYS + 1):
        to = day + dt.timedelta(days=n)
        if to not in busy:
            return Suggestion(planned_id=hard.id, title=_name(db, hard), kind="move", to_date=to)
    return None


@router.get("/readiness")
def readiness(
    user: CurrentUser, db: DbSession, day: Annotated[dt.date | None, Query()] = None
) -> Readiness:
    """Go, easy or rest for the day (today by default), from overnight HRV and resting heart
    rate against their normal range, last night's sleep, the load ratio, Garmin's training
    readiness and anything ongoing in the journal, with what to do about a hard session."""
    day = day or _today(db, user)
    found = [
        _against_normal(db, user, "hrv", day),
        _against_normal(db, user, "resting_hr", day),
        _sleep(db, user, day),
        _garmin(db, user, day),
        _load(db, user, day),
    ]
    reasons = [reason for reason in found if reason is not None] + _symptoms(db, user, day)
    verdict = verdict_of(reasons)
    suggestion = _suggest(db, user, day, verdict) if verdict in ("easy", "rest") else None
    return Readiness(date=day, verdict=verdict, reasons=reasons, suggestion=suggestion)
