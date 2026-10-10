"""Running records: the best efforts over standard distances, and where a run ranks."""

import datetime as dt
import uuid

from fastapi import APIRouter
from pydantic import BaseModel
from sqlalchemy import func, select

from openvitae.api.common import get_owned
from openvitae.api.deps import CurrentUser, DbSession, UserCatalog
from openvitae.models import Activity, BestEffort
from openvitae.services.efforts import DISTANCES
from openvitae.services.planning import RUN_TYPES

router = APIRouter(tags=["records"], dependencies=[UserCatalog])

TOP = 5


class EffortOut(BaseModel):
    distance_m: float
    label: str
    seconds: float
    # When it started, in seconds from the start of the activity.
    start_s: float
    # Its place among all your runs at this distance (1 = your record); None if not a run.
    rank: int | None


class RecordEffort(BaseModel):
    activity_id: uuid.UUID
    date: dt.date
    type: str
    title: str | None
    seconds: float


class DistanceRecords(BaseModel):
    distance_m: float
    label: str
    # Fastest first.
    efforts: list[RecordEffort]


def _runs(user_id: uuid.UUID):
    return (
        select(BestEffort, Activity)
        .join(Activity, Activity.id == BestEffort.activity_id)
        .where(BestEffort.user_id == user_id, Activity.type.in_(RUN_TYPES))
    )


@router.get("/activities/{activity_id}/best-efforts")
def activity_best_efforts(
    activity_id: uuid.UUID, user: CurrentUser, db: DbSession
) -> list[EffortOut]:
    activity = get_owned(db, Activity, activity_id, user)
    efforts = db.scalars(
        select(BestEffort)
        .where(BestEffort.activity_id == activity.id)
        .order_by(BestEffort.distance_m)
    )
    result = []
    for effort in efforts:
        rank = None
        if activity.type in RUN_TYPES:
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
            rank = (faster or 0) + 1
        result.append(
            EffortOut(
                distance_m=effort.distance_m,
                label=DISTANCES.get(effort.distance_m, f"{effort.distance_m:g} m"),
                seconds=effort.seconds,
                start_s=effort.start_s,
                rank=rank,
            )
        )
    return result


@router.get("/records")
def running_records(user: CurrentUser, db: DbSession) -> list[DistanceRecords]:
    """Your fastest runs over each standard distance (only distances you've covered)."""
    records = []
    for distance, label in DISTANCES.items():
        rows = db.execute(
            _runs(user.id)
            .where(BestEffort.distance_m == distance)
            .order_by(BestEffort.seconds, Activity.local_date)
            .limit(TOP)
        ).all()
        if not rows:
            continue
        records.append(
            DistanceRecords(
                distance_m=distance,
                label=label,
                efforts=[
                    RecordEffort(
                        activity_id=activity.id,
                        date=activity.local_date,
                        type=activity.type,
                        title=activity.title,
                        seconds=effort.seconds,
                    )
                    for effort, activity in rows
                ],
            )
        )
    return records
