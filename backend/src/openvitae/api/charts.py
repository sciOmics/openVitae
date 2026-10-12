"""The chart builder: any metric or training total over time, and the charts kept from it."""

import datetime as dt
import uuid
from typing import Annotated, Any, Literal

from fastapi import APIRouter, HTTPException, Query, status
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from openvitae.api.common import changed_fields, get_owned
from openvitae.api.deps import CurrentUser, DbSession, UserCatalog
from openvitae.api.insights import DateQuery, _range, _week_start
from openvitae.api.profile import get_profile
from openvitae.catalog import activity_types, metrics
from openvitae.models import Activity, Measurement, SavedChart, User
from openvitae.services.load import Loads

router = APIRouter(prefix="/charts", tags=["charts"], dependencies=[UserCatalog])

Bucket = Literal["day", "week", "month"]
# What a training series can total: (label, unit of the values).
MEASURES = {
    "distance": ("Distance", "m"),
    "duration": ("Time", "s"),
    "load": ("Load", "load"),
    "sessions": ("Sessions", "sessions"),
    "elevation": ("Elevation gain", "m"),
}
CATEGORY_NAMES = {
    "endurance": "Endurance",
    "strength": "Strength",
    "martial_arts": "Martial arts",
    "mobility": "Mobility",
    "other": "Other",
}
# measurement:<metric>, or training:<measure>:all, :category:<key> or :type:<key>.
SERIES_PATTERN = (
    r"^(measurement:[a-z0-9_]+"
    r"|training:(distance|duration|load|sessions|elevation):(all|category:[a-z_]+|type:[a-z0-9_]+))$"
)
SeriesKey = Annotated[str, Field(max_length=80, pattern=SERIES_PATTERN)]


class ChartPoint(BaseModel):
    # The day, or the first day of the week or month.
    date: dt.date
    value: float


class ChartSeries(BaseModel):
    series: str
    label: str
    # The values' unit: the metric's own (kg, %, bpm…), or m, s, load or sessions.
    unit: str
    kind: Literal["measurement", "training"]
    bucket: Bucket
    points: list[ChartPoint]


def _unknown(series: str) -> HTTPException:
    return HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, detail=f"Unknown series: {series}")


def _measurement(db: Session, user: User, series: str, key: str, start, end) -> ChartSeries:
    metric = metrics().get(key)
    if metric is None:
        raise _unknown(series)
    rows = db.execute(
        select(Measurement.local_date, func.avg(Measurement.value))
        .where(
            Measurement.user_id == user.id,
            Measurement.metric == key,
            Measurement.local_date.between(start, end),
        )
        .group_by(Measurement.local_date)
        .order_by(Measurement.local_date)
    ).all()
    return ChartSeries(
        series=series,
        label=metric.name,
        unit=metric.unit,
        kind="measurement",
        bucket="day",
        points=[ChartPoint(date=day, value=round(value, 3)) for day, value in rows],
    )


def _value(measure: str, activity: Activity, loads: Loads) -> float:
    match measure:
        case "distance":
            return activity.distance_m or 0
        case "duration":
            return activity.duration_s or activity.moving_s or 0
        case "load":
            return loads.of(activity)[0]
        case "elevation":
            return activity.elevation_gain_m or 0
        case _:
            return 1


def _bucket_of(day: dt.date, bucket: Bucket, week_start: str) -> dt.date:
    """The day, or the first day of its week or month."""
    if bucket == "week":
        return _week_start(day, week_start)
    if bucket == "month":
        return day.replace(day=1)
    return day


def _next(key: dt.date, bucket: Bucket) -> dt.date:
    if bucket == "month":
        return (key + dt.timedelta(days=32)).replace(day=1)
    return key + dt.timedelta(days=7 if bucket == "week" else 1)


def _training(
    db: Session, user: User, series: str, parts: list[str], start, end, bucket: Bucket
) -> ChartSeries:
    measure, scope = parts[1], parts[2:]
    types = activity_types()
    if scope == ["all"]:
        keys, what = None, "all training"
    elif scope[0] == "category" and scope[1] in CATEGORY_NAMES:
        keys = [key for key, kind in types.items() if kind.category == scope[1]]
        what = CATEGORY_NAMES[scope[1]]
    elif scope[0] == "type" and scope[1] in types:
        keys, what = [scope[1]], types[scope[1]].name
    else:
        raise _unknown(series)
    mine = [Activity.user_id == user.id]
    if keys is not None:
        mine.append(Activity.type.in_(keys))
    # Nothing to draw before the first session, however far back the range goes.
    first = db.scalar(select(func.min(Activity.local_date)).where(*mine))
    if first is not None:
        start = max(start, first)
    week_start = get_profile(db, user).week_start
    totals: dict[dt.date, float] = {}
    key = _bucket_of(start, bucket, week_start)
    while key <= end:
        totals[key] = 0
        key = _next(key, bucket)
    activities = list(
        db.scalars(select(Activity).where(*mine, Activity.local_date.between(start, end)))
    )
    loads = Loads(db, user, activities if measure == "load" else [])
    for activity in activities:
        day = _bucket_of(activity.local_date, bucket, week_start)
        totals[day] += _value(measure, activity, loads)
    label, unit = MEASURES[measure]
    return ChartSeries(
        series=series,
        label=f"{label}: {what}",
        unit=unit,
        kind="training",
        bucket=bucket,
        points=[ChartPoint(date=d, value=round(v, 3)) for d, v in totals.items()],
    )


@router.get("/series")
def chart_series(
    user: CurrentUser,
    db: DbSession,
    series: Annotated[
        SeriesKey, Query(description="e.g. measurement:hrv or training:distance:type:run")
    ],
    start: DateQuery = None,
    end: DateQuery = None,
    bucket: Bucket = "week",
) -> ChartSeries:
    """One series for the chart builder. ``measurement:<metric>`` is each day's average of
    the metric's readings (days without one are left out). ``training:<measure>:<scope>``
    totals distance, duration, load, sessions or elevation gain per day, week or month, every
    one from the first session in the range on (zeros included), over ``all`` training, a
    ``category:<key>`` or a ``type:<key>``. By default the last 26 weeks."""
    start, end = _range(db, user, start, end)
    parts = series.split(":")
    if parts[0] == "measurement":
        return _measurement(db, user, series, parts[1], start, end)
    return _training(db, user, series, parts, start, end, bucket)


# --- Saved charts -----------------------------------------------------------------------------


class ChartSpec(BaseModel):
    """What the chart builder shows: up to three series over a range of days."""

    series: Annotated[list[SeriesKey], Field(min_length=1, max_length=3)]
    # Days back from today, all of the history, or from start to end.
    range: Literal["91", "182", "365", "730", "all", "custom"] = "182"
    start: dt.date | None = None
    end: dt.date | None = None
    bucket: Bucket = "week"
    # A trailing average over this many days (0 for none).
    smoothing: Literal[0, 7, 28, 90] = 0


Name = Annotated[str, Field(min_length=1, max_length=100)]


class ChartIn(BaseModel):
    name: Name
    spec: ChartSpec


class ChartUpdate(BaseModel):
    name: Name | None = None
    spec: ChartSpec | None = None


class ChartOut(BaseModel):
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)

    id: uuid.UUID
    name: str
    spec: ChartSpec


def _out(chart: SavedChart) -> ChartOut:
    return ChartOut(id=chart.id, name=chart.name, spec=ChartSpec.model_validate(chart.spec))


def _stored(spec: ChartSpec) -> dict[str, Any]:
    return spec.model_dump(mode="json")


@router.get("")
def list_charts(user: CurrentUser, db: DbSession) -> list[ChartOut]:
    """Kept charts, by name."""
    charts = db.scalars(
        select(SavedChart)
        .where(SavedChart.user_id == user.id)
        .order_by(func.lower(SavedChart.name))
    )
    return [_out(c) for c in charts]


@router.post("", status_code=status.HTTP_201_CREATED)
def create_chart(body: ChartIn, user: CurrentUser, db: DbSession) -> ChartOut:
    chart = SavedChart(user_id=user.id, name=body.name.strip(), spec=_stored(body.spec))
    db.add(chart)
    db.commit()
    return _out(chart)


@router.patch("/{chart_id}")
def update_chart(
    chart_id: uuid.UUID, body: ChartUpdate, user: CurrentUser, db: DbSession
) -> ChartOut:
    chart = get_owned(db, SavedChart, chart_id, user)
    updates = changed_fields(body, required=frozenset({"name", "spec"}))
    if "name" in updates:
        chart.name = updates["name"].strip()
    if "spec" in updates:
        chart.spec = _stored(ChartSpec.model_validate(updates["spec"]))
    db.commit()
    return _out(chart)


@router.delete("/{chart_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_chart(chart_id: uuid.UUID, user: CurrentUser, db: DbSession) -> None:
    db.delete(get_owned(db, SavedChart, chart_id, user))
    db.commit()
