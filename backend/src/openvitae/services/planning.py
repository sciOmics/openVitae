"""Linking logged activities to planned workouts, and planned-workout status."""

import datetime as dt
import re
from typing import Literal

from sqlalchemy import select
from sqlalchemy.orm import Session

from openvitae.api.common import utc_to_local_time
from openvitae.models import Activity, PlannedWorkout

Status = Literal["planned", "completed", "missed", "skipped"]

# Any kind of run fulfils a planned run, e.g. a trail run on a long-run day.
RUN_TYPES = frozenset({"run", "trail_run", "treadmill_run"})


def compatible(planned_type: str, activity_type: str) -> bool:
    return planned_type == activity_type or (
        planned_type in RUN_TYPES and activity_type in RUN_TYPES
    )


def fulfils(activity: Activity, planned: PlannedWorkout) -> bool:
    return activity.local_date == planned.date and compatible(planned.type, activity.type)


def status_of(planned: PlannedWorkout, today: dt.date) -> Status:
    if planned.activity_id is not None or planned.manual_status == "done":
        return "completed"
    if planned.manual_status == "skipped":
        return "skipped"
    return "missed" if planned.date < today else "planned"


def _slot(activity: Activity) -> str | None:
    """morning or evening, from the activity's local start time."""
    time = utc_to_local_time(activity.start_at, activity.timezone)
    if time is None:
        return None
    return "morning" if time.hour < 12 else "evening"


def link_activity(db: Session, activity: Activity) -> None:
    """Link an activity to an open planned workout of the same kind on the same day.

    Called after an activity is created or edited; an existing link is dropped if the activity
    no longer fits it (its date or type changed), unless it was made by hand.
    """
    current = db.scalar(
        select(PlannedWorkout).where(
            PlannedWorkout.activity_id == activity.id, PlannedWorkout.user_id == activity.user_id
        )
    )
    if current is not None:
        if current.linked_by_hand or fulfils(activity, current):
            return
        current.activity_id = None
        db.flush()
    candidates = [
        planned
        for planned in db.scalars(
            select(PlannedWorkout).where(
                PlannedWorkout.user_id == activity.user_id,
                PlannedWorkout.date == activity.local_date,
                PlannedWorkout.activity_id.is_(None),
            )
        )
        if planned.manual_status != "skipped" and compatible(planned.type, activity.type)
    ]
    if not candidates:
        return
    slot = _slot(activity)
    # Prefer the plan for the template that was done, then the same time of day, then an
    # "any time" plan, then anything else that day.
    candidates.sort(
        key=lambda p: (
            p.template_id is None or p.template_id != activity.template_id,
            p.time_of_day != slot,
            p.time_of_day != "any",
        )
    )
    candidates[0].activity_id = activity.id
    candidates[0].linked_by_hand = False
    db.flush()


def link_planned(db: Session, planned: PlannedWorkout) -> None:
    """Link a planned workout to an already-logged activity that fulfils it, if there is one.
    A link made by hand stays."""
    if planned.activity_id is not None:
        activity = db.get(Activity, planned.activity_id)
        if activity is not None and (planned.linked_by_hand or fulfils(activity, planned)):
            return
        planned.activity_id = None
    planned.linked_by_hand = False
    if planned.manual_status == "skipped":
        return
    taken = select(PlannedWorkout.activity_id).where(
        PlannedWorkout.user_id == planned.user_id, PlannedWorkout.activity_id.is_not(None)
    )
    for activity in db.scalars(
        select(Activity)
        .where(
            Activity.user_id == planned.user_id,
            Activity.local_date == planned.date,
            Activity.id.not_in(taken),
        )
        .order_by(Activity.start_at.nulls_last())
    ):
        if compatible(planned.type, activity.type):
            planned.activity_id = activity.id
            break
    db.flush()


# Words in a planned workout's tags or title that mark it as a hard session: the kind to move
# on a day the body isn't ready, and that heavy legs the day before would spoil.
HARD_WORDS = frozenset(
    {
        "long", "tempo", "interval", "intervals", "hill", "hills", "race", "threshold",
        "fartlek", "vo2", "vo2max", "track", "speed", "hard", "key", "sparring", "competition",
    }
)  # fmt: skip
EASY_WORDS = frozenset({"easy", "recovery", "shakeout", "rest"})


def _words(text: str) -> set[str]:
    return set(re.findall(r"[a-z0-9]+", text.lower()))


def is_hard(planned: PlannedWorkout) -> bool:
    """A long run, intervals, tempo, hills, a race, sparring or anything tagged hard; tags
    decide before the title, and an easy or recovery tag keeps a session easy. A tag about the
    week (a recovery week) says nothing about the session itself."""
    tags = set().union(*(_words(tag) for tag in planned.tags or [] if "week" not in _words(tag)))
    if tags & EASY_WORDS:
        return False
    if tags & HARD_WORDS:
        return True
    title = _words(planned.title or "")
    return bool(title & HARD_WORDS) and not title & EASY_WORDS
