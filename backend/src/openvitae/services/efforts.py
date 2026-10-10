"""Best efforts: the fastest 400 m, 1 km, mile, 5 km… within each activity with samples,
kept so records and rankings don't need every stream decoded again."""

import uuid

from sqlalchemy import delete
from sqlalchemy.orm import Session

from openvitae.analysis import best_efforts
from openvitae.ids import uuid7
from openvitae.models import Activity, ActivityStream, BestEffort
from openvitae.services import streams

# Distances (m) and how they're called.
DISTANCES: dict[float, str] = {
    400: "400 m",
    1000: "1 km",
    1609.344: "1 mile",
    5000: "5 km",
    10_000: "10 km",
    21_097.5: "Half marathon",
    42_195: "Marathon",
}


def record_best_efforts(db: Session, activity: Activity, columns: streams.Columns) -> None:
    """Replace an activity's best efforts with those in ``columns``."""
    db.execute(delete(BestEffort).where(BestEffort.activity_id == activity.id))
    found = best_efforts(
        columns.get("t", []),
        columns.get("dist", [None] * len(columns.get("t", []))),
        list(DISTANCES),
    )
    for distance, (seconds, start) in found.items():
        db.add(
            BestEffort(
                id=uuid7(),
                user_id=activity.user_id,
                activity_id=activity.id,
                distance_m=distance,
                seconds=seconds,
                start_s=start,
            )
        )


def refresh_best_efforts(db: Session, activity_id: uuid.UUID) -> None:
    """Work an activity's best efforts out again from its stored samples (or clear them)."""
    activity = db.get(Activity, activity_id)
    stream = db.get(ActivityStream, activity_id)
    columns = streams.decode(stream.data) if stream is not None else {}
    record_best_efforts(db, activity, columns)
