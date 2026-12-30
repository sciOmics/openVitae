"""A race's build-up, week by week: the long run, time on feet, climb and back-to-back days, with
what's planned for the weeks still to come and when the taper starts."""

import datetime as dt
import uuid
from collections import defaultdict

from fastapi import APIRouter
from pydantic import BaseModel
from sqlalchemy import select

from openvitae.api.common import get_owned
from openvitae.api.deps import CurrentUser, DbSession
from openvitae.api.insights import _week_start
from openvitae.api.planning import _today
from openvitae.api.profile import get_profile
from openvitae.models import Activity, PlannedWorkout, Race
from openvitae.services.planning import RUN_TYPES

router = APIRouter(tags=["planning"])

# Without a length set, a build-up of twelve weeks.
DEFAULT_WEEKS = 12
# Time on feet counts runs of every kind, hikes and walks.
ON_FOOT = RUN_TYPES | {"hike", "walk"}
# A back-to-back is two days in a row with at least an hour on your feet each.
BACK_TO_BACK_S = 60 * 60
# The taper: a week before races under a half marathon, two before a half, three before a
# marathon or longer.
HALF_M = 21_097.5
MARATHON_M = 42_195


class BlockWeek(BaseModel):
    week_start: dt.date
    # The longest run's distance and time (the longest by distance, else by time).
    long_run_m: float | None
    long_run_s: float | None
    time_on_feet_s: float
    climb_m: float
    back_to_backs: int
    # The longest run planned that week, by its targets, for weeks still to come.
    planned_long_run_m: float | None
    planned_long_run_s: float | None
    taper: bool


class RaceBlock(BaseModel):
    race_id: uuid.UUID
    start: dt.date
    taper_start: dt.date
    taper_days: int
    days_until: int
    weeks: list[BlockWeek]


def taper_days(distance_m: float | None) -> int:
    """Two weeks for a race of no set distance."""
    if distance_m is None:
        return 14
    if distance_m >= MARATHON_M:
        return 21
    return 14 if distance_m >= HALF_M - 100 else 7


def _seconds(activity: Activity) -> float:
    return activity.moving_s or activity.duration_s or 0


@router.get("/races/{race_id}/block")
def race_block(race_id: uuid.UUID, user: CurrentUser, db: DbSession) -> RaceBlock:
    """Week by week from the start of the build-up to race week."""
    race = get_owned(db, Race, race_id, user)
    week_start = get_profile(db, user).week_start
    race_week = _week_start(race.date, week_start)
    count = race.block_weeks or DEFAULT_WEEKS
    start = race_week - dt.timedelta(weeks=count - 1)
    # Back-to-backs need the day before the first.
    activities = list(
        db.scalars(
            select(Activity).where(
                Activity.user_id == user.id,
                Activity.local_date.between(start - dt.timedelta(days=1), race.date),
                Activity.type.in_(ON_FOOT),
            )
        )
    )
    planned = [
        p
        for p in db.scalars(
            select(PlannedWorkout).where(
                PlannedWorkout.user_id == user.id,
                PlannedWorkout.date.between(start, race.date),
                PlannedWorkout.type.in_(RUN_TYPES),
                PlannedWorkout.activity_id.is_(None),
            )
        )
        if p.manual_status is None
    ]
    today = _today(db, user)
    taper = taper_days(race.distance_m)
    taper_start = race.date - dt.timedelta(days=taper)

    on_feet: dict[dt.date, float] = defaultdict(float)
    for activity in activities:
        on_feet[activity.local_date] += _seconds(activity)

    weeks = []
    for n in range(count):
        first = start + dt.timedelta(weeks=n)
        last = first + dt.timedelta(days=6)
        done = [a for a in activities if first <= a.local_date <= last]
        runs = [a for a in done if a.type in RUN_TYPES]
        longest = max(runs, key=lambda a: (a.distance_m or 0, _seconds(a)), default=None)
        ahead = [p for p in planned if first <= p.date <= last and p.date >= today]
        days = [first + dt.timedelta(days=d) for d in range(7)]
        weeks.append(
            BlockWeek(
                week_start=first,
                long_run_m=longest.distance_m if longest else None,
                long_run_s=(_seconds(longest) or None) if longest else None,
                time_on_feet_s=round(sum(_seconds(a) for a in done)),
                climb_m=round(sum(a.elevation_gain_m or 0 for a in done)),
                back_to_backs=sum(
                    on_feet[day] >= BACK_TO_BACK_S
                    and on_feet[day - dt.timedelta(days=1)] >= BACK_TO_BACK_S
                    for day in days
                ),
                planned_long_run_m=max(
                    (p.target_distance_m for p in ahead if p.target_distance_m), default=None
                ),
                planned_long_run_s=max(
                    (p.target_duration_s for p in ahead if p.target_duration_s), default=None
                ),
                taper=last >= taper_start,
            )
        )
    return RaceBlock(
        race_id=race.id,
        start=start,
        taper_start=taper_start,
        taper_days=taper,
        days_until=(race.date - today).days,
        weeks=weeks,
    )
