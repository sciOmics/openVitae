"""Training load: effort (RPE, 1 to 10) times minutes, so every kind of training counts in the
same unit. A session without an effort of its own is estimated from its heart rate when it was
recorded (time in each zone, at the effort that zone stands for), and counted as estimated."""

import datetime as dt
import uuid
from collections.abc import Iterable
from zoneinfo import ZoneInfo

from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.orm import Session

from openvitae.analysis import average_hr_load, estimated_max_hr, heart_rate_load
from openvitae.api.profile import get_profile
from openvitae.models import Activity, ActivityStream, User
from openvitae.services.streams import read_hr_seconds


class MaxHeartRate(BaseModel):
    bpm: int
    # Worked out from age (no maximum set in the profile).
    estimated: bool


def max_heart_rate(db: Session, user: User) -> MaxHeartRate | None:
    """From the profile, else estimated from age."""
    profile = get_profile(db, user)
    if profile.max_hr:
        return MaxHeartRate(bpm=profile.max_hr, estimated=False)
    if profile.birth_date is None:
        return None
    today = dt.datetime.now(ZoneInfo(profile.timezone)).date()
    born = profile.birth_date
    age = today.year - born.year - ((today.month, today.day) < (born.month, born.day))
    if not 10 <= age <= 100:
        return None
    return MaxHeartRate(bpm=estimated_max_hr(age), estimated=True)


def minutes(activity: Activity) -> float:
    return (activity.moving_s or activity.duration_s or 0) / 60


class Loads:
    """The load of each of these activities: from its effort, else estimated from its heart rate
    (the time at each heart rate kept with its recording, else its average)."""

    def __init__(self, db: Session, user: User, activities: Iterable[Activity]):
        unrated = [a.id for a in activities if a.rpe is None]
        self.max_hr = max_heart_rate(db, user) if unrated else None
        self.hr_seconds: dict[uuid.UUID, dict[int, float]] = {}
        if self.max_hr and unrated:
            kept = db.execute(
                select(ActivityStream.activity_id, ActivityStream.hr_seconds).where(
                    ActivityStream.activity_id.in_(unrated),
                    ActivityStream.hr_seconds.is_not(None),
                )
            )
            self.hr_seconds = {activity_id: read_hr_seconds(s) for activity_id, s in kept}

    def of(self, activity: Activity) -> tuple[float, bool]:
        """The load, and whether it's estimated; 0 when there's nothing to go on."""
        length = minutes(activity)
        if not length:
            return 0.0, False
        if activity.rpe is not None:
            return activity.rpe * length, False
        if self.max_hr is None:
            return 0.0, False
        if seconds := self.hr_seconds.get(activity.id):
            return heart_rate_load(seconds, self.max_hr.bpm), True
        if activity.avg_hr:
            return average_hr_load(activity.avg_hr, length, self.max_hr.bpm), True
        return 0.0, False
