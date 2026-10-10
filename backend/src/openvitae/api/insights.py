"""Insights: training load across every kind of training, and how recovery is going."""

import datetime as dt
from collections import defaultdict
from statistics import fmean
from typing import Annotated, Literal

from fastapi import APIRouter, Query
from pydantic import BaseModel
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from openvitae.analysis import ewma, normal_range
from openvitae.api.deps import CurrentUser, DbSession, UserCatalog
from openvitae.api.planning import _today
from openvitae.api.profile import get_profile
from openvitae.catalog import activity_types, metrics
from openvitae.models import Activity, Measurement, User

router = APIRouter(prefix="/insights", tags=["insights"], dependencies=[UserCatalog])

# Fitness and fatigue: weighted averages of daily load over about four weeks and one week.
CHRONIC_DAYS = 28
ACUTE_DAYS = 7
# Days of history before the range that the averages need to settle.
WARM_UP_DAYS = 2 * CHRONIC_DAYS
# The normal range for HRV and resting heart rate comes from the days before each reading.
BASELINE_DAYS = 60
RECOVERY_METRICS = ("hrv", "resting_hr")

DateQuery = Annotated[dt.date | None, Query()]


class LoadDay(BaseModel):
    date: dt.date
    # Effort (RPE) times minutes, summed over the day's sessions.
    load: float
    acute: float
    chronic: float
    # acute / chronic, once there are four weeks of history to compare with.
    ratio: float | None


class LoadWeek(BaseModel):
    week_start: dt.date
    load: float
    sessions: int
    # Sessions with a duration but no effort, which can't count towards load.
    unrated: int
    # Load by kind of training: endurance, strength, martial_arts, mobility, other.
    by_category: dict[str, float]


class LoadSeries(BaseModel):
    days: list[LoadDay]
    weeks: list[LoadWeek]


class RecoveryPoint(BaseModel):
    date: dt.date
    value: float
    average_7d: float
    # Mean ± one standard deviation of the 60 days before, when there are enough readings.
    normal_low: float | None
    normal_high: float | None


class RecoveryMetric(BaseModel):
    metric: str
    name: str
    unit: str
    better: Literal["up", "down", "none"]
    points: list[RecoveryPoint]


def _range(
    db: Session, user: User, start: dt.date | None, end: dt.date | None
) -> tuple[dt.date, dt.date]:
    """The days asked for: by default the last 26 weeks."""
    end = end or _today(db, user)
    return start or end - dt.timedelta(days=182), end


def _days(first: dt.date, last: dt.date) -> list[dt.date]:
    return [first + dt.timedelta(days=n) for n in range((last - first).days + 1)]


def _week_start(day: dt.date, week_start: str) -> dt.date:
    offset = day.weekday() if week_start == "monday" else (day.weekday() + 1) % 7
    return day - dt.timedelta(days=offset)


@router.get("/load")
def training_load(
    user: CurrentUser, db: DbSession, start: DateQuery = None, end: DateQuery = None
) -> LoadSeries:
    """Session load (effort times minutes, so every kind of training counts in the same unit) per
    day, with fitness (28-day) and fatigue (7-day) averages and their ratio, and per week."""
    start, end = _range(db, user, start, end)
    first = start - dt.timedelta(days=WARM_UP_DAYS)
    activities = db.scalars(
        select(Activity).where(Activity.user_id == user.id, Activity.local_date.between(first, end))
    )
    earliest = db.scalar(select(func.min(Activity.local_date)).where(Activity.user_id == user.id))
    types = activity_types()
    daily: dict[dt.date, float] = defaultdict(float)
    by_category: dict[dt.date, dict[str, float]] = defaultdict(lambda: defaultdict(float))
    sessions: dict[dt.date, int] = defaultdict(int)
    unrated: dict[dt.date, int] = defaultdict(int)
    for activity in activities:
        minutes = (activity.moving_s or activity.duration_s or 0) / 60
        sessions[activity.local_date] += 1
        if not minutes:
            continue
        if activity.rpe is None:
            unrated[activity.local_date] += 1
            continue
        load = activity.rpe * minutes
        daily[activity.local_date] += load
        category = types[activity.type].category if activity.type in types else "other"
        by_category[activity.local_date][category] += load

    days = _days(first, end)
    loads = [daily[day] for day in days]
    acute = ewma(loads, ACUTE_DAYS)
    chronic = ewma(loads, CHRONIC_DAYS)
    shown = [
        LoadDay(
            date=day,
            load=round(loads[i], 1),
            acute=round(acute[i], 1),
            chronic=round(chronic[i], 1),
            ratio=(
                round(acute[i] / chronic[i], 2)
                if chronic[i] > 0 and earliest and (day - earliest).days >= CHRONIC_DAYS
                else None
            ),
        )
        for i, day in enumerate(days)
        if day >= start
    ]

    week_start = get_profile(db, user).week_start
    weeks: dict[dt.date, LoadWeek] = {}
    for day in _days(start, end):
        key = _week_start(day, week_start)
        week = weeks.setdefault(
            key, LoadWeek(week_start=key, load=0, sessions=0, unrated=0, by_category={})
        )
        week.load = round(week.load + daily[day], 1)
        week.sessions += sessions[day]
        week.unrated += unrated[day]
        for category, value in by_category[day].items():
            week.by_category[category] = round(week.by_category.get(category, 0) + value, 1)
    return LoadSeries(days=shown, weeks=list(weeks.values()))


@router.get("/recovery")
def recovery(
    user: CurrentUser, db: DbSession, start: DateQuery = None, end: DateQuery = None
) -> list[RecoveryMetric]:
    """Overnight HRV and resting heart rate: each day's reading, its 7-day average, and the
    normal range from the 60 days before (mean ± one standard deviation)."""
    start, end = _range(db, user, start, end)
    first = start - dt.timedelta(days=BASELINE_DAYS + 7)
    catalog = metrics()
    result = []
    for key in RECOVERY_METRICS:
        readings = db.scalars(
            select(Measurement).where(
                Measurement.user_id == user.id,
                Measurement.metric == key,
                Measurement.local_date.between(first, end),
            )
        )
        by_day: dict[dt.date, list[float]] = defaultdict(list)
        for reading in readings:
            by_day[reading.local_date].append(reading.value)
        daily = {day: fmean(values) for day, values in by_day.items()}
        points = []
        for day in sorted(d for d in daily if d >= start):
            week = [v for d, v in daily.items() if day - dt.timedelta(days=6) <= d <= day]
            before = [
                v for d, v in daily.items() if day - dt.timedelta(days=BASELINE_DAYS) <= d < day
            ]
            normal = normal_range(before)
            points.append(
                RecoveryPoint(
                    date=day,
                    value=round(daily[day], 1),
                    average_7d=round(fmean(week), 1),
                    normal_low=round(normal[0], 1) if normal else None,
                    normal_high=round(normal[1], 1) if normal else None,
                )
            )
        metric = catalog[key]
        result.append(
            RecoveryMetric(
                metric=key, name=metric.name, unit=metric.unit, better=metric.better, points=points
            )
        )
    return result
