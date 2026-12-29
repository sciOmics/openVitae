"""Exporting all data as CSV files, and importing them back; and measurements from other apps'
files, with the columns chosen by the person."""

import datetime as dt
import os
import tempfile
from typing import IO, Annotated, Literal

from fastapi import APIRouter, File, Form, HTTPException, Query, Response, UploadFile, status
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field, ValidationError
from starlette.background import BackgroundTask

from openvitae.api.deps import AppSettings, CurrentUser, DbSession, UserCatalog
from openvitae.api.profile import get_profile
from openvitae.services.portability import RowError, export_zip, import_files, read_upload
from openvitae.services.sheet_import import (
    SAMPLE_ROWS,
    DateOrder,
    Sheet,
    column_values,
    guess,
    guess_activities,
    guess_type,
    import_activities,
    import_measurements,
    read_sheet,
)

router = APIRouter(tags=["data"], dependencies=[UserCatalog])

MAX_UPLOAD_BYTES = 50 * 1024 * 1024


class TableCounts(BaseModel):
    added: int
    updated: int
    unchanged: int
    rejected: int


class RowProblem(BaseModel):
    file: str
    line: int | None
    message: str


class ImportResult(BaseModel):
    # True when the changes were saved: not a preview, and no row was rejected.
    applied: bool
    tables: dict[str, TableCounts]
    errors: list[RowProblem]
    error_count: int
    # What converting a spreadsheet guessed or skipped.
    notes: list[str]


@router.get("/export", response_class=Response)
def export_data(
    user: CurrentUser,
    db: DbSession,
    settings: AppSettings,
    photos: Annotated[bool, Query(description="Include the meal photos (larger)")] = False,
) -> Response:
    """Everything, as CSV files in a .zip (with a README explaining the columns), and the meal
    photos when asked for."""
    stamp = dt.datetime.now().strftime("%Y%m%d-%H%M%S")
    headers = {
        "Content-Disposition": f'attachment; filename="openvitae-export-{stamp}.zip"',
        "Cache-Control": "no-store",
    }
    if not photos:
        return Response(export_zip(db, user), media_type="application/zip", headers=headers)
    # With photos it can run to hundreds of MB: written to a file, sent, then removed.
    handle, path = tempfile.mkstemp(suffix=".zip", dir=settings.data_dir)
    try:
        with os.fdopen(handle, "wb") as out:
            export_zip(db, user, settings.files_dir, out)
    except BaseException:
        os.unlink(path)
        raise
    return FileResponse(
        path,
        media_type="application/zip",
        headers=headers,
        background=BackgroundTask(os.unlink, path),
    )


@router.post("/import")
def import_data(
    file: Annotated[
        UploadFile,
        File(description="An export .zip, one .csv file from it, or a training spreadsheet"),
    ],
    user: CurrentUser,
    db: DbSession,
    settings: AppSettings,
    dry_run: Annotated[
        bool, Query(description="Only report what would change (the default)")
    ] = True,
) -> ImportResult:
    """Add and update records from an export (with its meal photos, if it has them). Nothing
    is saved unless every row is valid."""
    name = file.filename or ""
    if name.lower().endswith(".zip"):
        # An export with its meal photos can be large: read from the spooled file as needed.
        content: bytes | IO[bytes] = file.file
    else:
        content = file.file.read(MAX_UPLOAD_BYTES + 1)
        if len(content) > MAX_UPLOAD_BYTES:
            raise HTTPException(status.HTTP_413_CONTENT_TOO_LARGE, detail="File larger than 50 MB")
    try:
        upload = read_upload(name, content, db, user)
    except RowError as error:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, detail=str(error)) from None
    report = import_files(
        db,
        user,
        upload.files,
        dry_run=dry_run,
        photos=upload.photos,
        files_dir=settings.files_dir,
    )
    return ImportResult(
        applied=not dry_run and report.error_count == 0,
        tables={name: TableCounts(**vars(counts)) for name, counts in report.tables.items()},
        errors=[RowProblem(**problem) for problem in report.errors],
        error_count=report.error_count,
        notes=upload.notes,
    )


# --- Measurements from other apps ------------------------------------------------------------


class ColumnMetric(BaseModel):
    column: Annotated[int, Field(ge=0)]
    metric: Annotated[str, Field(min_length=1, max_length=64)]
    # The column's unit, when it isn't the metric's own: lb, in (for cm) or min (for hours).
    unit: Annotated[str, Field(max_length=16)] | None = None


ActivityField = Literal[
    "type",
    "title",
    "duration_s",
    "moving_s",
    "distance_m",
    "elevation_gain_m",
    "avg_hr",
    "max_hr",
    "calories",
    "avg_cadence",
    "rpe",
    "notes",
]


class ColumnField(BaseModel):
    column: Annotated[int, Field(ge=0)]
    field: ActivityField
    # The column's unit, where the field has a choice: time (1:02:03), s, min or h for a
    # duration; km, mi or m for distance; m or ft for climb.
    unit: Annotated[str, Field(max_length=16)] | None = None


class ColumnValue(BaseModel):
    value: str
    count: int
    # The activity type it most likely means, for a column of kinds of activity.
    type: str


class ColumnValues(BaseModel):
    """A column's different values, for one that has only a few (a column of kinds)."""

    column: int
    values: list[ColumnValue]


class SheetPreview(BaseModel):
    columns: list[str]
    # The first rows, as text, and how many there are.
    sample: list[list[str]]
    rows: int
    # A guess at which columns hold what, from their names and the first readings.
    date_column: int | None
    time_column: int | None
    date_order: DateOrder
    metrics: list[ColumnMetric]
    # The same, for activities: the start time's column (when the date has none) and fields.
    activity_time_column: int | None
    activity_fields: list[ColumnField]
    values: list[ColumnValues]


class SheetMapping(BaseModel):
    date_column: Annotated[int, Field(ge=0)]
    time_column: Annotated[int, Field(ge=0)] | None = None
    date_order: DateOrder
    metrics: Annotated[list[ColumnMetric], Field(min_length=1, max_length=50)]


class SheetActivityMapping(BaseModel):
    date_column: Annotated[int, Field(ge=0)]
    time_column: Annotated[int, Field(ge=0)] | None = None
    date_order: DateOrder
    fields: Annotated[list[ColumnField], Field(min_length=1, max_length=50)]
    # The type column's values, as activity types; any other value is guessed.
    types: Annotated[dict[str, str], Field(max_length=200)] = {}


class SheetResult(BaseModel):
    # True when the rows were saved: not a preview, and nothing was wrong.
    applied: bool
    added: int
    updated: int
    unchanged: int
    errors: list[str]
    error_count: int
    # Activities left out because they're here already (logged by hand, or recorded).
    skipped: int


Table = Annotated[UploadFile, File(description="A CSV file or a spreadsheet (.xlsx)")]


def _sheet(file: UploadFile) -> Sheet:
    content = file.file.read(MAX_UPLOAD_BYTES + 1)
    if len(content) > MAX_UPLOAD_BYTES:
        raise HTTPException(status.HTTP_413_CONTENT_TOO_LARGE, detail="File larger than 50 MB")
    try:
        return read_sheet(file.filename or "", content)
    except RowError as error:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, detail=str(error)) from None


@router.post("/import/sheet")
def preview_sheet(file: Table, user: CurrentUser, db: DbSession) -> SheetPreview:
    """The columns and first rows of another app's file, with a guess at which column is the
    date (and time) and which hold which metric."""
    sheet = _sheet(file)
    profile = get_profile(db, user)
    found = guess(sheet, profile.weight_unit)
    activities = guess_activities(sheet, found.date_column, profile.distance_unit)
    kinds = [(i, column_values(sheet, i)) for i in range(len(sheet.columns))]
    return SheetPreview(
        columns=sheet.columns,
        sample=sheet.rows[:SAMPLE_ROWS],
        rows=len(sheet.rows),
        date_column=found.date_column,
        time_column=found.time_column,
        date_order=found.date_order,
        metrics=[ColumnMetric(column=c, metric=m, unit=u) for c, m, u in found.metrics],
        activity_time_column=activities.time_column,
        activity_fields=[ColumnField(column=c, field=f, unit=u) for c, f, u in activities.fields],
        values=[
            ColumnValues(
                column=i,
                values=[ColumnValue(value=v, count=n, type=guess_type(v)) for v, n in values],
            )
            for i, values in kinds
            if values is not None
        ],
    )


@router.post("/import/sheet/measurements")
def import_sheet_measurements(
    file: Table,
    mapping: Annotated[str, Form(description="Which columns hold what: a SheetMapping as JSON")],
    user: CurrentUser,
    db: DbSession,
    dry_run: Annotated[bool, Query(description="Only report what would change")] = True,
) -> SheetResult:
    """Readings from the chosen columns. Nothing is saved unless every reading is valid, and
    each is known by its metric and time, so importing the same file again changes nothing."""
    try:
        chosen = SheetMapping.model_validate_json(mapping)
    except ValidationError as error:
        detail = f"mapping: {error.errors()[0]['msg']}"
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, detail=detail) from None
    sheet = _sheet(file)
    columns = [(m.column, m.metric, m.unit) for m in chosen.metrics]
    try:
        report = import_measurements(
            db,
            user,
            sheet,
            chosen.date_column,
            chosen.time_column,
            chosen.date_order,
            columns,
            dry_run=dry_run,
        )
    except RowError as error:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, detail=str(error)) from None
    return SheetResult(**vars(report))


@router.post("/import/sheet/activities")
def import_sheet_activities(
    file: Table,
    mapping: Annotated[str, Form(description="Which columns hold what: a SheetActivityMapping")],
    user: CurrentUser,
    db: DbSession,
    dry_run: Annotated[bool, Query(description="Only report what would change")] = True,
) -> SheetResult:
    """Activities from the chosen columns. Nothing is saved unless every row is valid; each is
    known by its row, so importing the same file again changes nothing, and one that's here
    already from elsewhere is left out."""
    try:
        chosen = SheetActivityMapping.model_validate_json(mapping)
    except ValidationError as error:
        detail = f"mapping: {error.errors()[0]['msg']}"
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, detail=detail) from None
    sheet = _sheet(file)
    columns = [(f.column, f.field, f.unit) for f in chosen.fields]
    try:
        report = import_activities(
            db,
            user,
            sheet,
            chosen.date_column,
            chosen.time_column,
            chosen.date_order,
            columns,
            chosen.types,
            dry_run=dry_run,
        )
    except RowError as error:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, detail=str(error)) from None
    return SheetResult(**vars(report))
