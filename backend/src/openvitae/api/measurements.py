"""Body and health measurements (weight, body fat, resting heart rate, HRV, …) and their trends."""

import datetime as dt
import uuid
from typing import Annotated, Literal
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Body, HTTPException, Query, status
from pydantic import AfterValidator, BaseModel, Field, model_validator
from sqlalchemy import select

from openvitae.analysis import exponential_trend
from openvitae.api.common import (
    TimeZoneName,
    changed_fields,
    get_owned,
    local_to_utc,
    utc_to_local_time,
)
from openvitae.api.deps import CurrentUser, DbSession, UserCatalog
from openvitae.api.profile import get_profile
from openvitae.catalog import Metric, metrics
from openvitae.ids import uuid7
from openvitae.models import Measurement
from openvitae.services.garmin_sync import PROVIDER, drop_watch_readings

router = APIRouter(tags=["measurements"], dependencies=[UserCatalog])

Note = Annotated[str, Field(max_length=2000)]


def _check_metric(key: str) -> str:
    if key not in metrics():
        raise ValueError(f"Unknown metric: {key}")
    return key


MetricKey = Annotated[str, AfterValidator(_check_metric)]


def _check_range(metric: Metric, value: float) -> None:
    if not metric.min_value <= value <= metric.max_value:
        raise ValueError(
            f"{metric.name} must be between {metric.min_value:g} and "
            f"{metric.max_value:g} {metric.unit}"
        )


class MetricOut(BaseModel):
    key: str
    name: str
    unit: str
    category: Literal["body", "heart", "sleep", "other"]
    better: Literal["up", "down", "none"]
    decimals: int
    min_value: float
    max_value: float
    # A user's own metric (the others are built in), and whether it's hidden from pickers.
    custom: bool
    archived: bool
    # Usually recorded by a watch: worth offering only once there are readings.
    device: bool


class MeasurementIn(BaseModel):
    """A reading in the metric's unit (kg, %, bpm…). The time is optional and local."""

    id: uuid.UUID | None = Field(
        default=None, description="Optional client-generated id; repeating a create is harmless."
    )
    metric: MetricKey
    value: float
    date: dt.date
    time: dt.time | None = None
    timezone: TimeZoneName | None = None
    note: Note | None = None

    @model_validator(mode="after")
    def _value_in_range(self) -> "MeasurementIn":
        _check_range(metrics()[self.metric], self.value)
        return self


class MeasurementUpdate(BaseModel):
    value: float | None = None
    date: dt.date | None = None
    time: dt.time | None = None
    timezone: TimeZoneName | None = None
    note: Note | None = None


class MeasurementOut(BaseModel):
    id: uuid.UUID
    metric: str
    value: float
    date: dt.date
    time: dt.time | None
    timezone: str | None
    measured_at: dt.datetime | None
    note: str | None
    source: str
    external_id: str | None
    created_at: dt.datetime
    updated_at: dt.datetime


class SeriesPoint(BaseModel):
    id: uuid.UUID
    date: dt.date
    time: dt.time | None
    value: float
    # Smoothed value at this reading (see openvitae.analysis.exponential_trend).
    trend: float


class Series(BaseModel):
    metric: MetricOut
    half_life_days: float
    points: list[SeriesPoint]


class MetricSummary(BaseModel):
    metric: str
    latest_value: float
    latest_date: dt.date
    # The smoothed trend now, and how far it moved in the last 30 days (null without a
    # reading from before then).
    trend: float
    change_30d: float | None


def _out(m: Measurement) -> MeasurementOut:
    return MeasurementOut(
        id=m.id,
        metric=m.metric,
        value=m.value,
        date=m.local_date,
        time=utc_to_local_time(m.measured_at, m.timezone),
        timezone=m.timezone,
        measured_at=m.measured_at,
        note=m.note,
        source=m.source,
        external_id=m.external_id,
        created_at=m.created_at,
        updated_at=m.updated_at,
    )


def _day_position(m: Measurement) -> float:
    """Days since year 1, with the time of day as a fraction (noon when unknown)."""
    time = utc_to_local_time(m.measured_at, m.timezone)
    fraction = 0.5 if time is None else (time.hour * 3600 + time.minute * 60) / 86400
    return m.local_date.toordinal() + fraction


@router.get("/measurements")
def list_measurements(
    user: CurrentUser,
    db: DbSession,
    metric: Annotated[str | None, Query()] = None,
    start: Annotated[dt.date | None, Query()] = None,
    end: Annotated[dt.date | None, Query()] = None,
    limit: Annotated[int, Query(ge=1, le=5000)] = 500,
) -> list[MeasurementOut]:
    """Newest first."""
    query = select(Measurement).where(Measurement.user_id == user.id)
    if metric:
        query = query.where(Measurement.metric == metric)
    if start:
        query = query.where(Measurement.local_date >= start)
    if end:
        query = query.where(Measurement.local_date <= end)
    query = query.order_by(
        Measurement.local_date.desc(), Measurement.measured_at.desc().nulls_last()
    ).limit(limit)
    return [_out(m) for m in db.scalars(query)]


@router.post("/measurements", status_code=status.HTTP_201_CREATED)
def create_measurements(
    body: Annotated[list[MeasurementIn], Body(min_length=1, max_length=100)],
    user: CurrentUser,
    db: DbSession,
) -> list[MeasurementOut]:
    """Save one or more readings together, e.g. weight and body fat from the same weigh-in."""
    profile_timezone = get_profile(db, user).timezone
    saved: list[Measurement] = []
    for item in body:
        if item.id is not None and (existing := db.get(Measurement, item.id)) is not None:
            if existing.user_id != user.id:
                raise HTTPException(status.HTTP_409_CONFLICT, detail="Id already in use")
            saved.append(existing)  # a retried request
            continue
        timezone = item.timezone or profile_timezone
        measurement = Measurement(
            id=item.id or uuid7(),
            user_id=user.id,
            metric=item.metric,
            value=item.value,
            local_date=item.date,
            measured_at=local_to_utc(item.date, item.time, timezone),
            timezone=timezone,
            note=item.note,
        )
        db.add(measurement)
        drop_watch_readings(db, user.id, item.metric, item.date)
        saved.append(measurement)
    db.commit()
    return [_out(m) for m in saved]


@router.get("/measurements/series")
def measurement_series(
    user: CurrentUser,
    db: DbSession,
    metric: Annotated[MetricKey, Query()],
    start: Annotated[dt.date | None, Query()] = None,
    end: Annotated[dt.date | None, Query()] = None,
    half_life_days: Annotated[float, Query(ge=1, le=60)] = 7,
) -> Series:
    """Readings in time order with their smoothed trend. Earlier readings still shape the
    trend at ``start``, so a shorter window doesn't change the line."""
    query = select(Measurement).where(Measurement.user_id == user.id, Measurement.metric == metric)
    if end:
        query = query.where(Measurement.local_date <= end)
    readings = sorted(db.scalars(query), key=_day_position)
    trend = exponential_trend(
        [_day_position(m) for m in readings], [m.value for m in readings], half_life_days
    )
    points = [
        SeriesPoint(
            id=m.id,
            date=m.local_date,
            time=utc_to_local_time(m.measured_at, m.timezone),
            value=m.value,
            trend=t,
        )
        for m, t in zip(readings, trend, strict=True)
        if start is None or m.local_date >= start
    ]
    return Series(
        metric=MetricOut(**vars(metrics()[metric])), half_life_days=half_life_days, points=points
    )


@router.get("/measurements/summary")
def measurement_summary(user: CurrentUser, db: DbSession) -> list[MetricSummary]:
    """Each metric with readings, in catalog order: its latest reading and its trend."""
    zone = ZoneInfo(get_profile(db, user).timezone)
    month_ago = dt.datetime.now(zone).date() - dt.timedelta(days=30)
    by_metric: dict[str, list[Measurement]] = {}
    for m in sorted(
        db.scalars(select(Measurement).where(Measurement.user_id == user.id)), key=_day_position
    ):
        by_metric.setdefault(m.metric, []).append(m)
    summaries = []
    for key in metrics():
        readings = by_metric.get(key)
        if not readings:
            continue
        trend = exponential_trend([_day_position(m) for m in readings], [m.value for m in readings])
        before = [t for m, t in zip(readings, trend, strict=True) if m.local_date <= month_ago]
        summaries.append(
            MetricSummary(
                metric=key,
                latest_value=readings[-1].value,
                latest_date=readings[-1].local_date,
                trend=trend[-1],
                change_30d=trend[-1] - before[-1] if before else None,
            )
        )
    return summaries


@router.patch("/measurements/{measurement_id}")
def update_measurement(
    measurement_id: uuid.UUID, body: MeasurementUpdate, user: CurrentUser, db: DbSession
) -> MeasurementOut:
    measurement = get_owned(db, Measurement, measurement_id, user)
    updates = changed_fields(body, required=frozenset({"value", "date", "timezone"}))
    if "value" in updates:
        try:
            _check_range(metrics()[measurement.metric], updates["value"])
        except ValueError as error:
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, detail=str(error)) from None
        measurement.value = updates["value"]
    if {"date", "time", "timezone"} & updates.keys():
        date = updates.get("date", measurement.local_date)
        timezone = updates.get("timezone", measurement.timezone) or "UTC"
        time = updates.get("time", utc_to_local_time(measurement.measured_at, measurement.timezone))
        measurement.local_date = date
        measurement.timezone = timezone
        measurement.measured_at = local_to_utc(date, time, timezone)
        if measurement.source != PROVIDER:
            drop_watch_readings(db, user.id, measurement.metric, date)
    if "note" in updates:
        measurement.note = updates["note"]
    db.commit()
    return _out(measurement)


@router.delete("/measurements/{measurement_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_measurement(measurement_id: uuid.UUID, user: CurrentUser, db: DbSession) -> None:
    db.delete(get_owned(db, Measurement, measurement_id, user))
    db.commit()
