"""Recordings from devices: uploading FIT, GPX and TCX files, and what they hold (laps and
second-by-second samples)."""

import datetime as dt
import uuid
from typing import Annotated, Literal

from fastapi import APIRouter, File, HTTPException, Query, UploadFile, status
from fastapi.responses import FileResponse
from pydantic import BaseModel
from sqlalchemy import select

from openvitae.api.activities import ActivityOut, activity_response
from openvitae.api.common import get_owned
from openvitae.api.deps import AppSettings, CurrentUser, DbSession, UserCatalog
from openvitae.models import Activity, ActivityFile, ActivityLap, ActivityStream
from openvitae.services import streams
from openvitae.services.recordings import CannotSeparate, import_upload, separate_recording

router = APIRouter(tags=["recordings"], dependencies=[UserCatalog])

# Samples sent for charts unless more are asked for; a long run at one per second has 20,000+.
DEFAULT_POINTS = 2000


class FileOutcome(BaseModel):
    name: str
    status: Literal["added", "merged", "duplicate", "skipped", "failed"]
    message: str | None
    activity_id: uuid.UUID | None
    # The activity's date and type, to show what came in.
    date: dt.date | None
    type: str | None


class UploadResult(BaseModel):
    outcomes: list[FileOutcome]


class RecordingFile(BaseModel):
    id: uuid.UUID
    kind: str
    original_name: str
    size_bytes: int
    origin: str
    created_at: dt.datetime
    # It completed an activity that already existed, and can be separated from it again.
    matched: bool


class Separated(BaseModel):
    original: ActivityOut
    separated: ActivityOut


class LapOut(BaseModel):
    position: int
    start_at: dt.datetime | None
    duration_s: float | None
    moving_s: float | None
    distance_m: float | None
    elevation_gain_m: float | None
    elevation_loss_m: float | None
    avg_hr: int | None
    max_hr: int | None
    avg_cadence: int | None
    avg_power_w: int | None
    calories: int | None
    intensity: str | None
    trigger: str | None


class StreamOut(BaseModel):
    # Samples recorded; ``data`` may hold fewer (see ``max_points``).
    point_count: int
    has_route: bool
    channels: list[str]
    data: dict[str, list[float | None]]


@router.post("/activity-files")
def upload_recordings(
    files: Annotated[
        list[UploadFile],
        File(description="FIT, GPX or TCX files, or .zip or .gz files holding them"),
    ],
    user: CurrentUser,
    db: DbSession,
    settings: AppSettings,
) -> UploadResult:
    """Import recordings. Each becomes a new activity, or completes the one already logged for
    the same session (one entered by hand keeps your notes, effort and gear)."""
    outcomes = []
    for upload in files:
        outcomes.extend(
            import_upload(
                db,
                user,
                upload.filename or "upload",
                upload.file,
                files_dir=settings.files_dir,
                origin="upload",
            )
        )
    ids = {o.activity_id for o in outcomes if o.activity_id}
    activities = {a.id: a for a in db.scalars(select(Activity).where(Activity.id.in_(ids)))}
    return UploadResult(
        outcomes=[
            FileOutcome(
                name=o.name,
                status=o.status,
                message=o.message,
                activity_id=o.activity_id,
                date=activities[o.activity_id].local_date if o.activity_id in activities else None,
                type=activities[o.activity_id].type if o.activity_id in activities else None,
            )
            for o in outcomes
        ]
    )


@router.get("/activities/{activity_id}/files")
def list_recording_files(
    activity_id: uuid.UUID, user: CurrentUser, db: DbSession
) -> list[RecordingFile]:
    get_owned(db, Activity, activity_id, user)
    files = db.scalars(
        select(ActivityFile)
        .where(ActivityFile.activity_id == activity_id)
        .order_by(ActivityFile.created_at)
    )
    return [
        RecordingFile(
            id=f.id,
            kind=f.kind,
            original_name=f.original_name,
            size_bytes=f.size_bytes,
            origin=f.origin,
            created_at=f.created_at,
            matched=f.replaced is not None,
        )
        for f in files
    ]


@router.post("/activity-files/{file_id}/separate")
def separate_recording_file(
    file_id: uuid.UUID, user: CurrentUser, db: DbSession, settings: AppSettings
) -> Separated:
    """Undo a match: the recording becomes an activity of its own, with its samples and laps,
    and the activity it completed gets back the values it had before."""
    record = get_owned(db, ActivityFile, file_id, user)
    try:
        original, separated = separate_recording(db, user, record, settings.files_dir)
    except CannotSeparate as error:
        raise HTTPException(status.HTTP_409_CONFLICT, detail=str(error)) from None
    db.commit()
    return Separated(
        original=activity_response(db, original), separated=activity_response(db, separated)
    )


@router.get("/activity-files/{file_id}", response_class=FileResponse)
def download_recording_file(
    file_id: uuid.UUID, user: CurrentUser, db: DbSession, settings: AppSettings
) -> FileResponse:
    """The original file, exactly as it was imported."""
    record = get_owned(db, ActivityFile, file_id, user)
    path = settings.files_dir / record.path
    if not path.is_file():
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="The file is missing from storage")
    return FileResponse(
        path,
        media_type="application/octet-stream",
        filename=record.original_name,
        headers={"Cache-Control": "private, no-store"},
    )


@router.get("/activities/{activity_id}/laps")
def list_laps(activity_id: uuid.UUID, user: CurrentUser, db: DbSession) -> list[LapOut]:
    get_owned(db, Activity, activity_id, user)
    laps = db.scalars(
        select(ActivityLap)
        .where(ActivityLap.activity_id == activity_id)
        .order_by(ActivityLap.position)
    )
    return [LapOut.model_validate(lap, from_attributes=True) for lap in laps]


@router.get("/activities/{activity_id}/stream")
def read_stream(
    activity_id: uuid.UUID,
    user: CurrentUser,
    db: DbSession,
    max_points: Annotated[
        int, Query(ge=100, le=100_000, description="Thin the samples out to at most this many")
    ] = DEFAULT_POINTS,
) -> StreamOut:
    """Samples as columns: ``t`` (seconds from the start) and the channels recorded, e.g.
    ``lat``, ``lon``, ``alt`` (m), ``dist`` (m), ``speed`` (m/s), ``hr``, ``cad``, ``power``."""
    get_owned(db, Activity, activity_id, user)
    stream = db.get(ActivityStream, activity_id)
    if stream is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="No samples for this activity")
    data = streams.downsample(streams.decode(stream.data), max_points)
    return StreamOut(
        point_count=stream.point_count,
        has_route=stream.has_route,
        channels=list(data),
        data=data,
    )
