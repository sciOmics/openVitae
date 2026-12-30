"""Insights: training load across every kind of training, how recovery is going, and summaries
for running, strength and martial arts."""

import datetime as dt
import uuid
from collections import defaultdict
from statistics import fmean
from typing import Annotated, Any, Literal

from fastapi import APIRouter, Query
from pydantic import BaseModel
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from openvitae.analysis import (
    decoupling,
    efficiency,
    ewma,
    exponential_trend,
    histogram_zone_seconds,
    normal_range,
    riegel,
)
from openvitae.api.common import get_owned
from openvitae.api.deps import CurrentUser, DbSession, UserCatalog
from openvitae.api.exercises import _summary as session_summary
from openvitae.api.measurements import _day_position
from openvitae.api.planning import _today
from openvitae.api.profile import get_profile
from openvitae.api.symptoms import SymptomOut
from openvitae.api.symptoms import _out as symptom_out
from openvitae.catalog import activity_types, metrics
from openvitae.models import (
    Activity,
    ActivityStream,
    ActivityTechnique,
    BestEffort,
    Connection,
    Exercise,
    Gear,
    Measurement,
    Milestone,
    PlannedWorkout,
    StrengthSet,
    Symptom,
    User,
)
from openvitae.services import streams
from openvitae.services.efforts import DISTANCES
from openvitae.services.load import Loads, MaxHeartRate, max_heart_rate
from openvitae.services.load import minutes as minutes_of
from openvitae.services.planning import RUN_TYPES, status_of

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
    # Sessions with a duration but no effort or heart rate, which can't count towards load.
    unrated: int
    # Sessions without an effort whose load was estimated from their heart rate.
    estimated: int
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
    activities = list(activities)
    loads = Loads(db, user, activities)
    daily: dict[dt.date, float] = defaultdict(float)
    by_category: dict[dt.date, dict[str, float]] = defaultdict(lambda: defaultdict(float))
    sessions: dict[dt.date, int] = defaultdict(int)
    unrated: dict[dt.date, int] = defaultdict(int)
    estimated: dict[dt.date, int] = defaultdict(int)
    for activity in activities:
        sessions[activity.local_date] += 1
        if not minutes_of(activity):
            continue
        load, guessed = loads.of(activity)
        if guessed:
            estimated[activity.local_date] += 1
        elif activity.rpe is None:
            unrated[activity.local_date] += 1
            continue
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
            key,
            LoadWeek(week_start=key, load=0, sessions=0, unrated=0, estimated=0, by_category={}),
        )
        week.load = round(week.load + daily[day], 1)
        week.sessions += sessions[day]
        week.unrated += unrated[day]
        week.estimated += estimated[day]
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


# --- The week in one place ------------------------------------------------------------------

# Daily numbers averaged over the week and compared with the four weeks before.
WEEK_NUMBERS = ("sleep_duration", "hrv", "resting_hr", "steps")
COMPARE_WEEKS = 4


class CategoryWeek(BaseModel):
    category: str
    sessions: int
    duration_s: float


class WeekRecord(BaseModel):
    """A best effort from this week that is still your fastest."""

    activity_id: uuid.UUID
    date: dt.date
    distance_m: float
    label: str
    seconds: float


class WeekNumber(BaseModel):
    metric: str
    name: str
    unit: str
    better: Literal["up", "down", "none"]
    # Averages of the daily values: this week, and the four weeks before.
    this_week: float | None
    before: float | None


class WeekSymptom(BaseModel):
    id: uuid.UUID
    kind: str
    body_area: str | None
    severity: int | None
    started_on: dt.date
    resolved_on: dt.date | None


class WeekReport(BaseModel):
    start: dt.date
    end: dt.date
    sessions: int
    duration_s: float
    by_category: list[CategoryWeek]
    run_distance_m: float
    # Weekly average over the four weeks before; None without any training then.
    run_distance_before_m: float | None
    longest_run_m: float | None
    load: float
    load_before: float | None
    # Sessions with no effort or heart rate, which don't count towards load.
    unrated: int
    # Sessions without an effort whose load was estimated from their heart rate.
    estimated: int
    planned: int
    planned_done: int
    records: list[WeekRecord]
    # Change in the smoothed body-weight trend over the week (kg).
    body_weight_change_kg: float | None
    numbers: list[WeekNumber]
    # Symptoms you had at some point during the week.
    symptoms: list[WeekSymptom]


def _weight_change(db: Session, user: User, start: dt.date, end: dt.date) -> float | None:
    readings = sorted(
        db.scalars(
            select(Measurement).where(
                Measurement.user_id == user.id,
                Measurement.metric == "body_weight",
                Measurement.local_date <= end,
            )
        ),
        key=_day_position,
    )
    if not readings:
        return None
    trend = exponential_trend([_day_position(m) for m in readings], [m.value for m in readings])
    before = [t for m, t in zip(readings, trend, strict=True) if m.local_date < start]
    during = [m for m in readings if m.local_date >= start]
    if not before or not during:
        return None
    return round(trend[-1] - before[-1], 2)


def _daily_average(
    db: Session, user: User, metric: str, first: dt.date, last: dt.date
) -> float | None:
    by_day: dict[dt.date, list[float]] = defaultdict(list)
    for reading in db.scalars(
        select(Measurement).where(
            Measurement.user_id == user.id,
            Measurement.metric == metric,
            Measurement.local_date.between(first, last),
        )
    ):
        by_day[reading.local_date].append(reading.value)
    if not by_day:
        return None
    return round(fmean(fmean(values) for values in by_day.values()), 1)


@router.get("/week")
def week_report(user: CurrentUser, db: DbSession, start: DateQuery = None) -> WeekReport:
    """One week (the one containing ``start``; by default this one) against the four before."""
    week_start = get_profile(db, user).week_start
    start = _week_start(start or _today(db, user), week_start)
    end = start + dt.timedelta(days=6)
    first_before = start - dt.timedelta(weeks=COMPARE_WEEKS)
    activities = list(
        db.scalars(
            select(Activity).where(
                Activity.user_id == user.id, Activity.local_date.between(first_before, end)
            )
        )
    )
    this_week = [a for a in activities if a.local_date >= start]
    before = [a for a in activities if a.local_date < start]
    types = activity_types()
    loads = Loads(db, user, activities)

    def load(group: list[Activity]) -> float:
        return sum(loads.of(a)[0] for a in group)

    categories: dict[str, CategoryWeek] = {}
    for activity in this_week:
        category = types[activity.type].category if activity.type in types else "other"
        entry = categories.setdefault(
            category, CategoryWeek(category=category, sessions=0, duration_s=0)
        )
        entry.sessions += 1
        entry.duration_s += activity.moving_s or activity.duration_s or 0

    def run_distance(group: list[Activity]) -> float:
        return sum(a.distance_m or 0 for a in group if a.type in RUN_TYPES)

    runs = [a.distance_m for a in this_week if a.type in RUN_TYPES and a.distance_m]
    planned = list(
        db.scalars(
            select(PlannedWorkout).where(
                PlannedWorkout.user_id == user.id, PlannedWorkout.date.between(start, end)
            )
        )
    )
    today = _today(db, user)
    records = []
    week_ids = {a.id: a for a in this_week if a.type in RUN_TYPES}
    if week_ids:
        efforts = db.scalars(select(BestEffort).where(BestEffort.activity_id.in_(week_ids)))
        for effort in efforts:
            faster = db.scalar(
                select(func.count())
                .select_from(BestEffort)
                .join(Activity, Activity.id == BestEffort.activity_id)
                .where(
                    BestEffort.user_id == user.id,
                    Activity.type.in_(RUN_TYPES),
                    BestEffort.distance_m == effort.distance_m,
                    BestEffort.seconds < effort.seconds,
                )
            )
            if not faster:
                activity = week_ids[effort.activity_id]
                records.append(
                    WeekRecord(
                        activity_id=activity.id,
                        date=activity.local_date,
                        distance_m=effort.distance_m,
                        label=DISTANCES.get(effort.distance_m, f"{effort.distance_m:g} m"),
                        seconds=effort.seconds,
                    )
                )
    records.sort(key=lambda record: record.distance_m)

    symptoms = db.scalars(
        select(Symptom)
        .where(
            Symptom.user_id == user.id,
            Symptom.started_on <= end,
            (Symptom.resolved_on.is_(None)) | (Symptom.resolved_on >= start),
        )
        .order_by(Symptom.started_on)
    )
    catalog = metrics()
    any_before = bool(before)
    return WeekReport(
        start=start,
        end=end,
        sessions=len(this_week),
        duration_s=sum(a.moving_s or a.duration_s or 0 for a in this_week),
        by_category=sorted(categories.values(), key=lambda c: -c.duration_s),
        run_distance_m=run_distance(this_week),
        run_distance_before_m=run_distance(before) / COMPARE_WEEKS if any_before else None,
        longest_run_m=max(runs, default=None),
        load=round(load(this_week), 1),
        load_before=round(load(before) / COMPARE_WEEKS, 1) if any_before else None,
        unrated=sum(1 for a in this_week if minutes_of(a) and loads.of(a) == (0.0, False)),
        estimated=sum(1 for a in this_week if loads.of(a)[1]),
        planned=len(planned),
        planned_done=sum(1 for p in planned if status_of(p, today) == "completed"),
        records=records,
        body_weight_change_kg=_weight_change(db, user, start, end),
        numbers=[
            WeekNumber(
                metric=key,
                name=catalog[key].name,
                unit=catalog[key].unit,
                better=catalog[key].better,
                this_week=_daily_average(db, user, key, start, end),
                before=_daily_average(db, user, key, first_before, start - dt.timedelta(days=1)),
            )
            for key in WEEK_NUMBERS
        ],
        symptoms=[
            WeekSymptom(
                id=s.id,
                kind=s.kind,
                body_area=s.body_area,
                severity=s.severity,
                started_on=s.started_on,
                resolved_on=s.resolved_on,
            )
            for s in symptoms
        ],
    )


# --- What came before a symptom ----------------------------------------------------------------

# The days before a symptom started that are looked at, and the weeks before those that set
# what was usual.
LEAD_DAYS = 14
USUAL_WEEKS = 8
# Weeks of running shown before it started, for the chart.
CHART_WEEKS = 12


class TrainingWindow(BaseModel):
    """Training over a stretch of days, per week so stretches of any length compare."""

    days: int
    run_distance_m: float
    sessions: float
    load: float
    longest_run_m: float | None
    # Running distance by terrain (road, trail…; "unknown" when not given), per week.
    terrain: dict[str, float]


class GearUse(BaseModel):
    gear_id: uuid.UUID
    name: str
    runs: int
    distance_m: float
    # How far the gear had gone in all when the symptom started, from its starting distance.
    total_distance_m: float
    retire_at_m: float | None


class SymptomActivity(BaseModel):
    id: uuid.UUID
    date: dt.date
    type: str
    title: str | None


class WeekRunning(BaseModel):
    week_start: dt.date
    run_distance_m: float
    load: float


class SymptomContext(BaseModel):
    symptom: SymptomOut
    activity: SymptomActivity | None
    # The two weeks before it started, against the eight weeks before those.
    before: TrainingWindow
    usual: TrainingWindow | None
    # The load ratio on the day it started.
    load_ratio: float | None
    gear: list[GearUse]
    weeks: list[WeekRunning]


def _window(group: list[Activity], days: int, loads: Loads) -> TrainingWindow:
    weeks = days / 7
    runs = [a for a in group if a.type in RUN_TYPES]
    terrain: dict[str, float] = defaultdict(float)
    for run in runs:
        terrain[run.terrain or "unknown"] += (run.distance_m or 0) / weeks
    return TrainingWindow(
        days=days,
        run_distance_m=round(sum(a.distance_m or 0 for a in runs) / weeks, 1),
        sessions=round(len(group) / weeks, 1),
        load=round(sum(loads.of(a)[0] for a in group) / weeks, 1),
        longest_run_m=max((a.distance_m for a in runs if a.distance_m), default=None),
        terrain={k: round(v, 1) for k, v in terrain.items() if v},
    )


@router.get("/symptoms/{symptom_id}")
def symptom_context(symptom_id: uuid.UUID, user: CurrentUser, db: DbSession) -> SymptomContext:
    """What came before a symptom: training in the two weeks before it started against the
    eight weeks before those, the load ratio on the day, the shoes and terrain, and weekly
    running around it. For questions like "is this pain related to mileage or shoes?"."""
    symptom = get_owned(db, Symptom, symptom_id, user)
    today = _today(db, user)
    onset = symptom.started_on
    lead_start = onset - dt.timedelta(days=LEAD_DAYS)
    usual_start = lead_start - dt.timedelta(weeks=USUAL_WEEKS)
    chart_start = _week_start(
        onset - dt.timedelta(weeks=CHART_WEEKS), get_profile(db, user).week_start
    )
    chart_end = max(min(symptom.resolved_on or today, today), onset)
    activities = list(
        db.scalars(
            select(Activity).where(
                Activity.user_id == user.id,
                Activity.local_date.between(min(usual_start, chart_start), chart_end),
            )
        )
    )
    lead = [a for a in activities if lead_start <= a.local_date < onset]
    earlier = [a for a in activities if usual_start <= a.local_date < lead_start]
    loads = Loads(db, user, activities)
    any_earlier = db.scalar(
        select(func.count())
        .select_from(Activity)
        .where(Activity.user_id == user.id, Activity.local_date < lead_start)
    )

    gear_ids = {a.gear_id for a in lead if a.gear_id and a.type in RUN_TYPES}
    gear_use = []
    for gear in db.scalars(select(Gear).where(Gear.id.in_(gear_ids))):
        used = [a for a in lead if a.gear_id == gear.id and a.type in RUN_TYPES]
        before_onset = db.scalar(
            select(func.coalesce(func.sum(Activity.distance_m), 0)).where(
                Activity.gear_id == gear.id, Activity.local_date < onset
            )
        )
        gear_use.append(
            GearUse(
                gear_id=gear.id,
                name=gear.name,
                runs=len(used),
                distance_m=round(sum(a.distance_m or 0 for a in used), 1),
                total_distance_m=round(gear.initial_distance_m + before_onset, 1),
                retire_at_m=gear.retire_at_m,
            )
        )
    gear_use.sort(key=lambda g: -g.distance_m)

    week_start = get_profile(db, user).week_start
    weeks: dict[dt.date, WeekRunning] = {}
    day = chart_start
    while day <= chart_end:
        key = _week_start(day, week_start)
        weeks.setdefault(key, WeekRunning(week_start=key, run_distance_m=0, load=0))
        day += dt.timedelta(days=7)
    for activity in activities:
        if not chart_start <= activity.local_date <= chart_end:
            continue
        week = weeks.setdefault(
            _week_start(activity.local_date, week_start),
            WeekRunning(
                week_start=_week_start(activity.local_date, week_start), run_distance_m=0, load=0
            ),
        )
        if activity.type in RUN_TYPES:
            week.run_distance_m = round(week.run_distance_m + (activity.distance_m or 0), 1)
        week.load = round(week.load + loads.of(activity)[0], 1)

    ratio_day = training_load(user, db, onset, onset).days
    related = db.get(Activity, symptom.activity_id) if symptom.activity_id else None
    return SymptomContext(
        symptom=symptom_out(symptom, today),
        activity=(
            SymptomActivity(
                id=related.id, date=related.local_date, type=related.type, title=related.title
            )
            if related
            else None
        ),
        before=_window(lead, LEAD_DAYS, loads),
        usual=_window(earlier, USUAL_WEEKS * 7, loads) if any_earlier else None,
        load_ratio=ratio_day[0].ratio if ratio_day else None,
        gear=gear_use,
        weeks=sorted(weeks.values(), key=lambda w: w.week_start),
    )


# --- Strength ---------------------------------------------------------------------------------

STRENGTH_WEEKS = 12
RecordKind = Literal["e1rm", "heaviest", "most_reps", "longest_hold"]


class StrengthWeek(BaseModel):
    week_start: dt.date
    # Workouts with sets logged, and the sets, by the exercises' category (push, pull, legs…).
    sessions: int
    sets: int
    by_category: dict[str, int]
    # Sets per muscle: a set counts once for its exercise's main muscles, half for the others.
    by_muscle: dict[str, float]


class StrengthRecord(BaseModel):
    """A new best for an exercise, set on ``date``."""

    exercise_id: uuid.UUID
    exercise: str
    date: dt.date
    activity_id: uuid.UUID
    kind: RecordKind
    # kg for e1rm and heaviest, a count for most_reps, seconds for longest_hold.
    value: float
    previous: float
    # The unit the weight was logged in (kg or lb), to show it the same way.
    unit: str | None


class StrengthTrends(BaseModel):
    weeks: list[StrengthWeek]
    # Sets in the period from exercises without muscles (stretches and cardio aside): the
    # library can say what they train.
    unmapped_sets: int
    # Bests beaten during the period, newest first.
    records: list[StrengthRecord]
    # Weeks in a row, up to now, with at least one workout (this week counts once it has one).
    weeks_in_a_row: int


@router.get("/strength")
def strength_trends(
    user: CurrentUser, db: DbSession, start: DateQuery = None, end: DateQuery = None
) -> StrengthTrends:
    """Sets per week by kind of exercise, consistency, and the records beaten. By default
    the last 12 weeks."""
    end = end or _today(db, user)
    week_start = get_profile(db, user).week_start
    # The last 12 calendar weeks, this one included.
    start = start or _week_start(end, week_start) - dt.timedelta(weeks=STRENGTH_WEEKS - 1)
    rows = db.execute(
        select(Activity, StrengthSet, Exercise)
        .join(StrengthSet, StrengthSet.activity_id == Activity.id)
        .join(Exercise, Exercise.id == StrengthSet.exercise_id)
        .where(Activity.user_id == user.id, Activity.local_date <= end)
        .order_by(Activity.local_date, Activity.start_at, Activity.id, StrengthSet.position)
    ).all()

    weeks: dict[dt.date, StrengthWeek] = {}
    day = _week_start(start, week_start)
    while day <= end:
        weeks[day] = StrengthWeek(week_start=day, sessions=0, sets=0, by_category={}, by_muscle={})
        day += dt.timedelta(days=7)
    sessions_by_week: dict[dt.date, set[uuid.UUID]] = defaultdict(set)
    unmapped = 0
    all_session_weeks: set[dt.date] = set()
    # Per exercise, per workout: its sets, in order.
    grouped: dict[uuid.UUID, dict[uuid.UUID, tuple[Activity, list[StrengthSet]]]] = defaultdict(
        dict
    )
    exercises: dict[uuid.UUID, Exercise] = {}
    for activity, strength_set, exercise in rows:
        exercises[exercise.id] = exercise
        grouped[exercise.id].setdefault(activity.id, (activity, []))[1].append(strength_set)
        week_key = _week_start(activity.local_date, week_start)
        all_session_weeks.add(week_key)
        if activity.local_date >= start and week_key in weeks:
            week = weeks[week_key]
            sessions_by_week[week_key].add(activity.id)
            week.sets += 1
            week.by_category[exercise.category] = week.by_category.get(exercise.category, 0) + 1
            for muscles, share in ((exercise.muscles, 1.0), (exercise.secondary_muscles, 0.5)):
                for muscle in muscles:
                    week.by_muscle[muscle] = week.by_muscle.get(muscle, 0) + share
            if not (exercise.muscles or exercise.secondary_muscles) and exercise.category not in (
                "mobility",
                "cardio",
            ):
                unmapped += 1
    for key, ids in sessions_by_week.items():
        weeks[key].sessions = len(ids)

    records: list[StrengthRecord] = []
    measures: dict[RecordKind, Any] = {
        "e1rm": lambda s: s.e1rm_kg,
        "heaviest": lambda s: s.top_load_kg,
        "most_reps": lambda s: s.max_reps,
        "longest_hold": lambda s: s.max_duration_s,
    }
    for exercise_id, by_activity in grouped.items():
        exercise = exercises[exercise_id]
        best: dict[RecordKind, float] = {}
        for activity, sets in by_activity.values():
            summary = session_summary(exercise, activity, sets)
            for kind, measure in measures.items():
                value = measure(summary)
                if value is None:
                    continue
                if kind in best and value > best[kind] and activity.local_date >= start:
                    records.append(
                        StrengthRecord(
                            exercise_id=exercise.id,
                            exercise=exercise.name,
                            date=activity.local_date,
                            activity_id=activity.id,
                            kind=kind,
                            value=round(value, 2),
                            previous=round(best[kind], 2),
                            unit=summary.top_unit if kind in ("e1rm", "heaviest") else None,
                        )
                    )
                best[kind] = max(best.get(kind, value), value)
    records.sort(key=lambda r: (r.date, r.exercise), reverse=True)

    in_a_row = 0
    week = _week_start(end, week_start)
    if week not in all_session_weeks:
        week -= dt.timedelta(days=7)  # this week isn't over: it doesn't break the run
    while week in all_session_weeks:
        in_a_row += 1
        week -= dt.timedelta(days=7)
    return StrengthTrends(
        weeks=sorted(weeks.values(), key=lambda w: w.week_start),
        unmapped_sets=unmapped,
        records=records,
        weeks_in_a_row=in_a_row,
    )


# --- Running ----------------------------------------------------------------------------------

PREDICT_FROM_WEEKS = 12
# Race distances to predict, and how far from them an effort may be to predict them.
PREDICTIONS = {5000: "5 km", 10_000: "10 km", 21_097.5: "Half marathon", 42_195: "Marathon"}
SHORTEST_FRACTION = 1 / 4.5
LONGEST_MULTIPLE = 2.0
# Runs shorter than this say little about aerobic efficiency.
EFFICIENCY_MIN_S = 20 * 60


class Prediction(BaseModel):
    distance_m: float
    label: str
    seconds: float
    # The effort it's predicted from (a best effort within a run, or a whole run).
    from_distance_m: float
    from_seconds: float
    from_date: dt.date
    activity_id: uuid.UUID


class RunningWeek(BaseModel):
    week_start: dt.date
    distance_m: float
    runs: int
    longest_m: float | None


class EfficiencyPoint(BaseModel):
    activity_id: uuid.UUID
    date: dt.date
    # Metres a minute for each heartbeat a minute, and its smoothed trend.
    efficiency: float
    trend: float


class WeekZones(BaseModel):
    """Running time in heart-rate zones: easy (zones 1 and 2), moderate (3), hard (4 and 5)."""

    week_start: dt.date
    easy_s: float
    moderate_s: float
    hard_s: float


class RunningInsights(BaseModel):
    predictions: list[Prediction]
    weeks: list[RunningWeek]
    efficiency: list[EfficiencyPoint]
    # Time in zones per week, from runs with heart-rate samples; empty without a max HR.
    zones: list[WeekZones]
    max_hr: MaxHeartRate | None


@router.get("/running")
def running_insights(
    user: CurrentUser, db: DbSession, start: DateQuery = None, end: DateQuery = None
) -> RunningInsights:
    """Race predictions from the last 12 weeks' best efforts (Riegel's formula), running per
    week, and aerobic efficiency (speed per heartbeat) over time. By default the last 26 weeks."""
    start, end = _range(db, user, start, end)
    predict_from = end - dt.timedelta(weeks=PREDICT_FROM_WEEKS)
    runs = list(
        db.scalars(
            select(Activity)
            .where(
                Activity.user_id == user.id,
                Activity.type.in_(RUN_TYPES),
                Activity.local_date.between(min(start, predict_from), end),
            )
            .order_by(Activity.local_date, Activity.start_at)
        )
    )
    by_id = {run.id: run for run in runs}

    # Efforts to predict from: best efforts within recorded runs, and whole runs logged by hand.
    candidates: list[tuple[float, float, Activity]] = []
    recent = {run.id for run in runs if run.local_date >= predict_from}
    for effort in db.scalars(select(BestEffort).where(BestEffort.activity_id.in_(recent))):
        candidates.append((effort.distance_m, effort.seconds, by_id[effort.activity_id]))
    with_efforts = {c[2].id for c in candidates}
    for run in runs:
        seconds = run.moving_s or run.duration_s
        if run.id in recent and run.id not in with_efforts and run.distance_m and seconds:
            candidates.append((run.distance_m, seconds, run))
    predictions = []
    for target, label in PREDICTIONS.items():
        usable = [
            (riegel(seconds, distance, target), distance, seconds, run)
            for distance, seconds, run in candidates
            if target * SHORTEST_FRACTION <= distance <= target * LONGEST_MULTIPLE
        ]
        if not usable:
            continue
        predicted, distance, seconds, run = min(usable, key=lambda u: u[0])
        predictions.append(
            Prediction(
                distance_m=target,
                label=label,
                seconds=round(predicted),
                from_distance_m=distance,
                from_seconds=seconds,
                from_date=run.local_date,
                activity_id=run.id,
            )
        )

    week_start = get_profile(db, user).week_start
    weeks: dict[dt.date, RunningWeek] = {}
    day = _week_start(start, week_start)
    while day <= end:
        weeks[day] = RunningWeek(week_start=day, distance_m=0, runs=0, longest_m=None)
        day += dt.timedelta(days=7)
    for run in runs:
        if run.local_date < start:
            continue
        week = weeks[_week_start(run.local_date, week_start)]
        week.runs += 1
        week.distance_m = round(week.distance_m + (run.distance_m or 0), 1)
        if run.distance_m and (week.longest_m is None or run.distance_m > week.longest_m):
            week.longest_m = run.distance_m

    measured = []
    for run in runs:
        seconds = run.moving_s or run.duration_s
        if run.local_date < start or not (run.avg_hr and run.distance_m and seconds):
            continue
        if seconds < EFFICIENCY_MIN_S:
            continue
        value = efficiency(run.distance_m, seconds, run.avg_hr)
        if value is not None:
            measured.append((run, value))
    trend = exponential_trend(
        [run.local_date.toordinal() for run, _ in measured],
        [value for _, value in measured],
        half_life_days=21,
    )
    max_hr = max_heart_rate(db, user)
    zones: dict[dt.date, WeekZones] = {}
    if max_hr is not None:
        for key in weeks:
            zones[key] = WeekZones(week_start=key, easy_s=0, moderate_s=0, hard_s=0)
        recorded = [run for run in runs if run.local_date >= start]
        # The time at each heart rate kept with each recording: no samples to unpack.
        kept = db.execute(
            select(ActivityStream.activity_id, ActivityStream.hr_seconds).where(
                ActivityStream.activity_id.in_([r.id for r in recorded]),
                ActivityStream.hr_seconds.is_not(None),
            )
        )
        dates = {run.id: run.local_date for run in recorded}
        for activity_id, hr_seconds in kept:
            seconds = histogram_zone_seconds(streams.read_hr_seconds(hr_seconds), max_hr.bpm)
            week = zones[_week_start(dates[activity_id], week_start)]
            week.easy_s += seconds[0] + seconds[1]
            week.moderate_s += seconds[2]
            week.hard_s += seconds[3] + seconds[4]
    return RunningInsights(
        predictions=predictions,
        weeks=sorted(weeks.values(), key=lambda w: w.week_start),
        zones=sorted(zones.values(), key=lambda w: w.week_start),
        max_hr=max_hr,
        efficiency=[
            EfficiencyPoint(
                activity_id=run.id,
                date=run.local_date,
                efficiency=round(value, 3),
                trend=round(smoothed, 3),
            )
            for (run, value), smoothed in zip(measured, trend, strict=True)
        ],
    )


class GarminPrediction(BaseModel):
    distance_m: float
    name: str
    seconds: float


class GarminInsights(BaseModel):
    """What Garmin Connect last said about your training, when it's linked."""

    # productive | maintaining | recovery | unproductive | detraining | peaking |
    # overreaching | strained
    training_status: str | None
    training_status_on: dt.date | None
    predictions: list[GarminPrediction]
    predictions_on: dt.date | None


@router.get("/garmin")
def garmin_insights(user: CurrentUser, db: DbSession) -> GarminInsights:
    """Garmin's training status and race predictions, as of the last sync that found them."""
    connection = db.scalar(
        select(Connection).where(Connection.user_id == user.id, Connection.provider == "garmin")
    )
    if connection is None:
        return GarminInsights(
            training_status=None, training_status_on=None, predictions=[], predictions_on=None
        )
    left_out = set(connection.left_out or ())
    stored = {} if "race_predictions" in left_out else connection.race_predictions or {}
    predictions = [
        GarminPrediction(distance_m=metres, name=name, seconds=stored[key])
        for metres, name in PREDICTIONS.items()
        if (key := f"{metres:g}") in stored
    ]
    status_shown = "training_status" not in left_out
    return GarminInsights(
        training_status=connection.training_status if status_shown else None,
        training_status_on=connection.training_status_on if status_shown else None,
        predictions=predictions,
        predictions_on=connection.predictions_on if predictions else None,
    )


class ActivityAnalysis(BaseModel):
    # Metres a minute for each heartbeat a minute, over the whole activity.
    efficiency: float | None
    # How much efficiency fell from the first half to the second, in percent (from samples).
    decoupling_pct: float | None


@router.get("/activities/{activity_id}")
def activity_analysis(activity_id: uuid.UUID, user: CurrentUser, db: DbSession) -> ActivityAnalysis:
    """Aerobic efficiency and decoupling for one run (or ride, walk…), when it has the data."""
    activity = get_owned(db, Activity, activity_id, user)
    seconds = activity.moving_s or activity.duration_s
    value = (
        efficiency(activity.distance_m, seconds, activity.avg_hr)
        if activity.distance_m and seconds and activity.avg_hr
        else None
    )
    drift = None
    stream = db.get(ActivityStream, activity.id)
    if stream is not None:
        columns = streams.decode(stream.data)
        if columns.get("dist") and columns.get("hr"):
            drift = decoupling(columns["t"], columns["dist"], columns["hr"])
    return ActivityAnalysis(
        efficiency=round(value, 3) if value is not None else None,
        decoupling_pct=round(drift, 1) if drift is not None else None,
    )


class MatWeek(BaseModel):
    week_start: dt.date
    sessions: int
    mat_s: float
    # Seconds per discipline (activity type key).
    by_discipline: dict[str, float]
    # Of the sessions that say so: time sparring (positional and rolling) and drilling.
    sparring_s: float
    drilling_s: float


class TechniqueCount(BaseModel):
    technique_id: uuid.UUID
    name: str
    sessions: int
    last: dt.date


class DisciplineSummary(BaseModel):
    discipline: str
    name: str
    # In the period asked for.
    sessions: int
    mat_s: float
    # Sessions without a time, which add nothing to mat_s.
    untimed_sessions: int
    total_mat_s: float
    last_session: dt.date | None
    # The latest rank milestone, and the training since the day it was awarded (as the
    # milestone counts it).
    rank: str | None
    stripes: int | None
    rank_milestone_id: uuid.UUID | None
    promoted_on: dt.date | None
    days_since_promotion: int | None
    sessions_since_promotion: int | None
    mat_s_since_promotion: float | None
    # In the period: sparring and drilling time and rounds, from the sessions that say so,
    # and what was covered most.
    sparring_s: float
    drilling_s: float
    rounds: int
    techniques: list[TechniqueCount]


class MartialArtsInsights(BaseModel):
    weeks: list[MatWeek]
    # Disciplines with any session or promotion, the most recently trained first.
    disciplines: list[DisciplineSummary]


TOP_TECHNIQUES = 5


def _extra_number(activity: Activity, key: str) -> float:
    value = (activity.extra or {}).get(key)
    return value if isinstance(value, int | float) and not isinstance(value, bool) else 0


def _covered(
    db: Session, sessions: dict[uuid.UUID, Activity], summaries: dict[str, "DisciplineSummary"]
) -> None:
    """Each discipline's most covered techniques from the library in the period, the most
    sessions first (blocks written in, such as a warm-up, aren't techniques)."""
    counts: dict[str, dict[uuid.UUID, TechniqueCount]] = defaultdict(dict)
    covered = db.scalars(
        select(ActivityTechnique)
        .where(
            ActivityTechnique.activity_id.in_(list(sessions)),
            ActivityTechnique.technique_id.is_not(None),
        )
        .order_by(ActivityTechnique.position)
    )
    seen: set[tuple[uuid.UUID, uuid.UUID]] = set()
    for item in covered:
        session = sessions[item.activity_id]
        key = item.technique_id
        assert key is not None
        if (session.id, key) in seen:
            continue  # once a session
        seen.add((session.id, key))
        found = counts[session.type].get(key)
        if found is None:
            counts[session.type][key] = TechniqueCount(
                technique_id=key,
                name=item.title,
                sessions=1,
                last=session.local_date,
            )
        else:
            found.sessions += 1
            found.last = max(found.last, session.local_date)
    for discipline, found in counts.items():
        top = sorted(found.values(), key=lambda t: (-t.sessions, -t.last.toordinal(), t.name))
        summaries[discipline].techniques = top[:TOP_TECHNIQUES]


@router.get("/martial-arts")
def martial_arts(
    user: CurrentUser, db: DbSession, start: DateQuery = None, end: DateQuery = None
) -> MartialArtsInsights:
    """Mat time per week and per discipline, each discipline's current rank (its latest rank
    milestone), and the sessions and mat time since it. By default the last 26 weeks."""
    start, end = _range(db, user, start, end)
    types = activity_types()
    kinds = [key for key, kind in types.items() if kind.category == "martial_arts"]
    sessions = db.scalars(
        select(Activity)
        .where(Activity.user_id == user.id, Activity.type.in_(kinds), Activity.local_date <= end)
        .order_by(Activity.local_date, Activity.start_at)
    )
    latest: dict[str, Milestone] = {}
    for milestone in db.scalars(
        select(Milestone)
        .where(
            Milestone.user_id == user.id,
            Milestone.kind == "rank",
            Milestone.activity_type.in_(kinds),
            Milestone.date <= end,
        )
        .order_by(Milestone.date, Milestone.created_at)
    ):
        latest[milestone.activity_type] = milestone
    # As of the end of the period.
    today = min(_today(db, user), end)
    summaries: dict[str, DisciplineSummary] = {}

    def summary_for(key: str) -> DisciplineSummary:
        if key not in summaries:
            rank = latest.get(key)
            kind = types.get(key)
            summaries[key] = DisciplineSummary(
                discipline=key,
                name=kind.name if kind else key,
                sessions=0,
                mat_s=0,
                untimed_sessions=0,
                total_mat_s=0,
                last_session=None,
                rank=rank.title if rank else None,
                stripes=rank.stripes if rank else None,
                rank_milestone_id=rank.id if rank else None,
                promoted_on=rank.date if rank else None,
                days_since_promotion=(today - rank.date).days if rank else None,
                sessions_since_promotion=0 if rank else None,
                mat_s_since_promotion=0 if rank else None,
                sparring_s=0,
                drilling_s=0,
                rounds=0,
                techniques=[],
            )
        return summaries[key]

    week_start = get_profile(db, user).week_start
    weeks: dict[dt.date, MatWeek] = {}
    day = _week_start(start, week_start)
    while day <= end:
        weeks[day] = MatWeek(
            week_start=day, sessions=0, mat_s=0, by_discipline={}, sparring_s=0, drilling_s=0
        )
        day += dt.timedelta(days=7)
    in_period: dict[uuid.UUID, Activity] = {}
    for session in sessions:
        seconds = session.duration_s or session.moving_s or 0
        summary = summary_for(session.type)
        summary.total_mat_s += seconds
        summary.last_session = session.local_date
        if summary.promoted_on is not None and session.local_date >= summary.promoted_on:
            summary.sessions_since_promotion = (summary.sessions_since_promotion or 0) + 1
            summary.mat_s_since_promotion = (summary.mat_s_since_promotion or 0) + seconds
        if session.local_date < start:
            continue
        in_period[session.id] = session
        sparring, drilling = (
            _extra_number(session, "sparring_s"),
            _extra_number(session, "drilling_s"),
        )
        summary.sessions += 1
        summary.mat_s += seconds
        summary.untimed_sessions += 0 if seconds else 1
        summary.sparring_s += sparring
        summary.drilling_s += drilling
        summary.rounds += int(_extra_number(session, "rounds"))
        week = weeks[_week_start(session.local_date, week_start)]
        week.sessions += 1
        week.mat_s += seconds
        week.by_discipline[session.type] = week.by_discipline.get(session.type, 0) + seconds
        week.sparring_s += sparring
        week.drilling_s += drilling
    _covered(db, in_period, summaries)
    for key in latest:
        summary_for(key)
    return MartialArtsInsights(
        weeks=sorted(weeks.values(), key=lambda w: w.week_start),
        disciplines=sorted(
            summaries.values(),
            key=lambda s: max(d for d in (s.last_session, s.promoted_on) if d is not None),
            reverse=True,
        ),
    )
