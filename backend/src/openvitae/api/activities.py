"""Activities of every type, and the catalog of activity types."""

import datetime as dt
import uuid
from typing import Annotated, Any

from fastapi import APIRouter, HTTPException, Query, Response, status
from pydantic import AfterValidator, BaseModel, Field
from sqlalchemy import case, func, or_, select
from sqlalchemy.orm import Session

from openvitae.api.common import (
    TimeZoneName,
    changed_fields,
    get_owned,
    local_to_utc,
    utc_to_local_time,
)
from openvitae.api.deps import AppSettings, CurrentUser, DbSession, UserCatalog
from openvitae.api.profile import get_profile
from openvitae.catalog import Terrain, activity_types
from openvitae.ids import uuid7
from openvitae.models import Activity, ActivityStream, Exercise, Gear, StrengthSet, User
from openvitae.services.planning import link_activity
from openvitae.services.recordings import file_paths, remove_files

router = APIRouter(tags=["activities"], dependencies=[UserCatalog])

# Plausibility limits: they catch unit mistakes (e.g. km typed as metres), not real extremes.
Seconds = Annotated[float, Field(ge=0, le=7 * 86400)]
Metres = Annotated[float, Field(ge=0, le=1_000_000)]
Climb = Annotated[float, Field(ge=0, le=20_000)]
Altitude = Annotated[float, Field(ge=-500, le=9_000)]
HeartRate = Annotated[int, Field(ge=20, le=250)]
RecoveryHeartRate = Annotated[int, Field(ge=0, le=200)]
Cadence = Annotated[int, Field(ge=0, le=300)]
Calories = Annotated[int, Field(ge=0, le=30_000)]
Rpe = Annotated[int, Field(ge=1, le=10)]
Celsius = Annotated[float, Field(ge=-60, le=60)]
Percent = Annotated[float, Field(ge=0, le=100)]
Title = Annotated[str, Field(max_length=200)]
Location = Annotated[str, Field(max_length=200)]
Notes = Annotated[str, Field(max_length=10_000)]

# Fields an update may change but not clear.
REQUIRED = frozenset({"type", "date", "timezone", "extra"})


def _check_type(key: str) -> str:
    if key not in activity_types():
        raise ValueError(f"Unknown activity type: {key}")
    return key


ActivityTypeKey = Annotated[str, AfterValidator(_check_type)]

# A martial-arts session's details, kept in its extras: rounds of a set length, and the minutes
# spent sparring (positional sparring and rolling) and drilling (drills and techniques).
MAT_EXTRAS = {
    "rounds": (1, 100),
    "round_s": (10, 3600),
    "sparring_s": (0, 24 * 3600),
    "drilling_s": (0, 24 * 3600),
}


def _check_extra(extra: dict[str, Any]) -> dict[str, Any]:
    for key, (low, high) in MAT_EXTRAS.items():
        value = extra.get(key)
        if value is None:
            continue
        if (
            isinstance(value, bool)
            or not isinstance(value, int | float)
            or not low <= value <= high
        ):
            raise ValueError(f"extra.{key} must be a number from {low} to {high}")
    return extra


Extra = Annotated[dict[str, Any], AfterValidator(_check_extra)]


class ActivityIn(BaseModel):
    """An activity as entered. Times are local to ``timezone`` (default: the profile's)."""

    id: uuid.UUID | None = Field(
        default=None, description="Optional client-generated id; repeating a create is harmless."
    )
    type: ActivityTypeKey
    title: Title | None = None
    date: dt.date
    start_time: dt.time | None = None
    timezone: TimeZoneName | None = None
    duration_s: Seconds | None = None
    moving_s: Seconds | None = None
    distance_m: Metres | None = None
    elevation_gain_m: Climb | None = None
    elevation_loss_m: Climb | None = None
    start_altitude_m: Altitude | None = None
    avg_hr: HeartRate | None = None
    max_hr: HeartRate | None = None
    recovery_hr: RecoveryHeartRate | None = None
    avg_cadence: Cadence | None = None
    calories: Calories | None = None
    rpe: Rpe | None = None
    temperature_c: Celsius | None = None
    humidity_pct: Percent | None = None
    location: Location | None = None
    terrain: Terrain | None = None
    gear_id: uuid.UUID | None = None
    notes: Notes | None = None
    extra: Extra = Field(default_factory=dict)


class ActivityUpdate(BaseModel):
    """Only the fields sent are changed; send null to clear an optional field."""

    type: ActivityTypeKey | None = None
    title: Title | None = None
    date: dt.date | None = None
    start_time: dt.time | None = None
    timezone: TimeZoneName | None = None
    duration_s: Seconds | None = None
    moving_s: Seconds | None = None
    distance_m: Metres | None = None
    elevation_gain_m: Climb | None = None
    elevation_loss_m: Climb | None = None
    start_altitude_m: Altitude | None = None
    avg_hr: HeartRate | None = None
    max_hr: HeartRate | None = None
    recovery_hr: RecoveryHeartRate | None = None
    avg_cadence: Cadence | None = None
    calories: Calories | None = None
    rpe: Rpe | None = None
    temperature_c: Celsius | None = None
    humidity_pct: Percent | None = None
    location: Location | None = None
    terrain: Terrain | None = None
    gear_id: uuid.UUID | None = None
    notes: Notes | None = None
    extra: Extra | None = None


class ActivityOut(BaseModel):
    id: uuid.UUID
    type: str
    title: str | None
    date: dt.date
    start_time: dt.time | None
    timezone: str | None
    start_at: dt.datetime | None
    duration_s: float | None
    moving_s: float | None
    distance_m: float | None
    elevation_gain_m: float | None
    elevation_loss_m: float | None
    start_altitude_m: float | None
    avg_hr: int | None
    max_hr: int | None
    recovery_hr: int | None
    avg_cadence: int | None
    calories: int | None
    rpe: int | None
    temperature_c: float | None
    humidity_pct: float | None
    location: str | None
    terrain: Terrain | None
    gear_id: uuid.UUID | None
    notes: str | None
    extra: dict[str, Any]
    template_id: uuid.UUID | None
    source: str
    external_id: str | None
    # Derived: moving time (or elapsed time) per kilometre.
    pace_s_per_km: float | None
    # Derived: number of strength sets logged with it, and how many of those were for the legs.
    set_count: int
    leg_sets: int
    # Whether a device recorded samples (see /activities/{id}/stream), and a route among them.
    has_stream: bool
    has_route: bool
    created_at: dt.datetime
    updated_at: dt.datetime


# Columns copied as-is between the API models and the database model.
_PLAIN_FIELDS = (
    "type",
    "title",
    "duration_s",
    "moving_s",
    "distance_m",
    "elevation_gain_m",
    "elevation_loss_m",
    "start_altitude_m",
    "avg_hr",
    "max_hr",
    "recovery_hr",
    "avg_cadence",
    "calories",
    "rpe",
    "temperature_c",
    "humidity_pct",
    "location",
    "terrain",
    "gear_id",
    "notes",
    "extra",
)


def _local_start_time(activity: Activity) -> dt.time | None:
    return utc_to_local_time(activity.start_at, activity.timezone)


def _pace(activity: Activity) -> float | None:
    seconds = activity.moving_s or activity.duration_s
    if not seconds or not activity.distance_m:
        return None
    return seconds / (activity.distance_m / 1000)


def activity_out(
    activity: Activity, set_count: int = 0, route: bool | None = None, leg_sets: int = 0
) -> ActivityOut:
    """``route`` is None without samples, else whether they include positions."""
    return ActivityOut(
        **{name: getattr(activity, name) for name in _PLAIN_FIELDS},
        id=activity.id,
        date=activity.local_date,
        start_time=_local_start_time(activity),
        timezone=activity.timezone,
        start_at=activity.start_at,
        template_id=activity.template_id,
        source=activity.source,
        external_id=activity.external_id,
        pace_s_per_km=_pace(activity),
        set_count=set_count,
        leg_sets=leg_sets,
        has_stream=route is not None,
        has_route=bool(route),
        created_at=activity.created_at,
        updated_at=activity.updated_at,
    )


def _set_counts(db: Session, ids: list[uuid.UUID]) -> dict[uuid.UUID, tuple[int, int]]:
    """Each activity's sets, and how many of them were leg exercises."""
    legs = case((Exercise.category == "legs", 1), else_=0)
    rows = db.execute(
        select(StrengthSet.activity_id, func.count(), func.sum(legs))
        .join(Exercise, Exercise.id == StrengthSet.exercise_id)
        .where(StrengthSet.activity_id.in_(ids))
        .group_by(StrengthSet.activity_id)
    )
    return {activity_id: (total, int(leg_sets or 0)) for activity_id, total, leg_sets in rows}


def _routes(db: Session, ids: list[uuid.UUID]) -> dict[uuid.UUID, bool]:
    """Activities with samples, and whether those include a route."""
    rows = db.execute(
        select(ActivityStream.activity_id, ActivityStream.has_route).where(
            ActivityStream.activity_id.in_(ids)
        )
    )
    return dict(rows.all())


def activity_response(db: Session, activity: Activity) -> ActivityOut:
    """One activity as the API returns it, with its derived counts."""
    ids = [activity.id]
    total, legs = _set_counts(db, ids).get(activity.id, (0, 0))
    return activity_out(activity, total, _routes(db, ids).get(activity.id), legs)


def _check_gear(db: Session, user: User, gear_id: uuid.UUID | None) -> None:
    if gear_id is None:
        return
    gear = db.get(Gear, gear_id)
    if gear is None or gear.user_id != user.id:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, detail="Unknown gear")


@router.get("/activities")
def list_activities(
    user: CurrentUser,
    db: DbSession,
    start: Annotated[dt.date | None, Query(description="First local date to include")] = None,
    end: Annotated[dt.date | None, Query(description="Last local date to include")] = None,
    type: Annotated[str | None, Query(description="Only this activity type")] = None,
    q: Annotated[
        str | None,
        Query(
            max_length=100, description="Words that must all appear in the title, notes or place"
        ),
    ] = None,
    limit: Annotated[int, Query(ge=1, le=2000)] = 500,
) -> list[ActivityOut]:
    """Newest first."""
    query = select(Activity).where(Activity.user_id == user.id)
    for word in (q or "").split():
        query = query.where(
            or_(
                Activity.title.icontains(word, autoescape=True),
                Activity.notes.icontains(word, autoescape=True),
                Activity.location.icontains(word, autoescape=True),
            )
        )
    if start:
        query = query.where(Activity.local_date >= start)
    if end:
        query = query.where(Activity.local_date <= end)
    if type:
        query = query.where(Activity.type == type)
    query = query.order_by(
        Activity.local_date.desc(), Activity.start_at.desc().nulls_last(), Activity.id.desc()
    ).limit(limit)
    activities = list(db.scalars(query))
    ids = [a.id for a in activities]
    counts = _set_counts(db, ids)
    routes = _routes(db, ids)
    outs = []
    for a in activities:
        total, legs = counts.get(a.id, (0, 0))
        outs.append(activity_out(a, total, routes.get(a.id), legs))
    return outs


@router.post("/activities", status_code=status.HTTP_201_CREATED)
def create_activity(
    body: ActivityIn, response: Response, user: CurrentUser, db: DbSession
) -> ActivityOut:
    if body.id is not None and (existing := db.get(Activity, body.id)) is not None:
        if existing.user_id != user.id:
            raise HTTPException(status.HTTP_409_CONFLICT, detail="Id already in use")
        response.status_code = status.HTTP_200_OK  # a retried request
        return activity_response(db, existing)
    _check_gear(db, user, body.gear_id)
    timezone = body.timezone or get_profile(db, user).timezone
    activity = Activity(
        id=body.id or uuid7(),
        user_id=user.id,
        local_date=body.date,
        start_at=local_to_utc(body.date, body.start_time, timezone),
        timezone=timezone,
        **{name: getattr(body, name) for name in _PLAIN_FIELDS},
    )
    db.add(activity)
    db.flush()
    link_activity(db, activity)
    db.commit()
    return activity_response(db, activity)


@router.get("/activities/{activity_id}")
def read_activity(activity_id: uuid.UUID, user: CurrentUser, db: DbSession) -> ActivityOut:
    return activity_response(db, get_owned(db, Activity, activity_id, user))


@router.patch("/activities/{activity_id}")
def update_activity(
    activity_id: uuid.UUID, body: ActivityUpdate, user: CurrentUser, db: DbSession
) -> ActivityOut:
    activity = get_owned(db, Activity, activity_id, user)
    updates = changed_fields(body, required=REQUIRED)
    if "gear_id" in updates:
        _check_gear(db, user, updates["gear_id"])

    # Date, time and time zone together determine the stored UTC start.
    timing = {"date", "start_time", "timezone"} & updates.keys()
    if timing:
        date = updates.pop("date", activity.local_date)
        timezone = updates.pop("timezone", activity.timezone) or "UTC"
        start_time = updates.pop("start_time", _local_start_time(activity))
        activity.local_date = date
        activity.timezone = timezone
        activity.start_at = local_to_utc(date, start_time, timezone)

    for name, value in updates.items():
        setattr(activity, name, value)
    if timing or "type" in updates:
        db.flush()
        link_activity(db, activity)
    db.commit()
    return activity_response(db, activity)


@router.delete("/activities/{activity_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_activity(
    activity_id: uuid.UUID, user: CurrentUser, db: DbSession, settings: AppSettings
) -> None:
    """Deletes its laps, samples and original files too."""
    activity = get_owned(db, Activity, activity_id, user)
    paths = file_paths(db, activity.id)
    db.delete(activity)
    db.commit()
    remove_files(settings.files_dir, paths)
