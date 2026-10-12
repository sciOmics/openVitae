"""Recognising one session recorded twice: a run logged by hand and then synced from the watch,
or the same recording arriving from two places (a FIT file and a GPX export of it).

Two records are the same session when their types agree and either their times overlap for at
least half of the shorter one, or (when either has only a date) they are on the same day with
distances within 5% (or durations within 20%, or nothing to compare).
"""

import datetime as dt
import uuid
from collections.abc import Collection
from dataclasses import dataclass

from sqlalchemy import select
from sqlalchemy.orm import Session

from openvitae.models import Activity
from openvitae.services.planning import RUN_TYPES

# Records entered by a person; everything else came from a device or service.
MANUAL_SOURCES = frozenset({"manual", "workbook"})
WALK_TYPES = frozenset({"walk", "hike"})
# A start time without a duration matches a recording that starts within this of it.
LOOSE_START = dt.timedelta(minutes=10)
DAY = dt.timedelta(days=1)

# What devices measure. When a recording completes an activity entered by hand, these come
# from the recording; what only a person knows (title, effort, notes, gear…) is kept.
DEVICE_FIELDS = (
    "duration_s",
    "moving_s",
    "distance_m",
    "elevation_gain_m",
    "elevation_loss_m",
    "start_altitude_m",
    "avg_hr",
    "max_hr",
    "avg_cadence",
    "calories",
)
# Filled from a recording only when empty.
PERSONAL_FIELDS = ("title", "rpe", "terrain")


def _family(activity_type: str) -> str:
    if activity_type in RUN_TYPES:
        return "run"
    if activity_type in WALK_TYPES:
        return "walk"
    return activity_type


@dataclass(frozen=True)
class Recorded:
    """What matching needs to know about a recorded session."""

    type: str
    local_date: dt.date
    # None when only the day is known (a row from another app's file, say).
    start_at: dt.datetime | None
    duration_s: float | None
    moving_s: float | None
    distance_m: float | None


def _overlap_score(candidate: Activity, recorded: Recorded) -> float | None:
    assert recorded.start_at is not None and candidate.start_at is not None
    start = recorded.start_at
    end = start + dt.timedelta(seconds=recorded.duration_s or 0)
    if not candidate.duration_s:
        latest = max(end, start + LOOSE_START)
        return 1.0 if start - LOOSE_START <= candidate.start_at <= latest else None
    other_end = candidate.start_at + dt.timedelta(seconds=candidate.duration_s)
    overlap = (min(end, other_end) - max(start, candidate.start_at)).total_seconds()
    shorter = min(candidate.duration_s, recorded.duration_s or candidate.duration_s)
    if overlap <= 0 or overlap < shorter / 2:
        return None
    return 1 + overlap / max(candidate.duration_s, recorded.duration_s or 0, 1)


def _same_day_score(candidate: Activity, recorded: Recorded) -> float | None:
    if candidate.local_date != recorded.local_date:
        return None
    if candidate.distance_m and recorded.distance_m:
        close = abs(candidate.distance_m - recorded.distance_m) <= 0.05 * recorded.distance_m
        return 0.6 if close else None
    durations = [d for d in (recorded.duration_s, recorded.moving_s) if d]
    if candidate.duration_s and durations:
        close = any(abs(candidate.duration_s - d) <= 0.2 * d for d in durations)
        return 0.5 if close else None
    if candidate.distance_m and not recorded.distance_m:
        return None
    return 0.3


def find_same_session(
    db: Session,
    user_id: uuid.UUID,
    recorded: Recorded,
    *,
    exclude: Collection[uuid.UUID] = (),
) -> Activity | None:
    """The activity already recorded for this session, if there is one."""
    candidates = db.scalars(
        select(Activity).where(
            Activity.user_id == user_id,
            Activity.local_date.between(recorded.local_date - DAY, recorded.local_date + DAY),
        )
    )
    best: tuple[float, Activity] | None = None
    for candidate in candidates:
        if candidate.id in exclude:
            continue
        # "Other" from a device usually means it didn't know (e.g. a class); trust the times.
        loose = "other" in (candidate.type, recorded.type)
        if not loose and _family(candidate.type) != _family(recorded.type):
            continue
        if candidate.start_at is not None and recorded.start_at is not None:
            score = _overlap_score(candidate, recorded)
        elif loose:
            score = None  # a date alone isn't enough when the types don't agree
        else:
            score = _same_day_score(candidate, recorded)
        if score is not None and (best is None or score > best[0]):
            best = (score, candidate)
    return best[1] if best else None
