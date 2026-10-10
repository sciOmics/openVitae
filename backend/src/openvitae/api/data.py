"""Exporting all data as CSV files, and importing them back; and measurements from other apps'
files, with the columns chosen by the person."""

import datetime as dt
from typing import Annotated

from fastapi import APIRouter, File, Form, HTTPException, Query, Response, UploadFile, status
from pydantic import BaseModel, Field, ValidationError

from openvitae.api.deps import CurrentUser, DbSession, UserCatalog
from openvitae.api.profile import get_profile
from openvitae.services.portability import RowError, export_zip, import_files, read_upload
from openvitae.services.sheet_import import (
    SAMPLE_ROWS,
    DateOrder,
    Sheet,
    guess,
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
def export_data(user: CurrentUser, db: DbSession) -> Response:
    """Everything, as CSV files in a .zip (with a README explaining the columns)."""
    stamp = dt.datetime.now().strftime("%Y%m%d-%H%M%S")
    return Response(
        export_zip(db, user),
        media_type="application/zip",
        headers={
            "Content-Disposition": f'attachment; filename="openvitae-export-{stamp}.zip"',
            "Cache-Control": "no-store",
        },
    )


@router.post("/import")
def import_data(
    file: Annotated[
        UploadFile,
        File(description="An export .zip, one .csv file from it, or a training spreadsheet"),
    ],
    user: CurrentUser,
    db: DbSession,
    dry_run: Annotated[
        bool, Query(description="Only report what would change (the default)")
    ] = True,
) -> ImportResult:
    """Add and update records from an export. Nothing is saved unless every row is valid."""
    content = file.file.read(MAX_UPLOAD_BYTES + 1)
    if len(content) > MAX_UPLOAD_BYTES:
        raise HTTPException(status.HTTP_413_CONTENT_TOO_LARGE, detail="File larger than 50 MB")
    try:
        upload = read_upload(file.filename or "", content)
    except RowError as error:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, detail=str(error)) from None
    report = import_files(db, user, upload.files, dry_run=dry_run)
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


class SheetMapping(BaseModel):
    date_column: Annotated[int, Field(ge=0)]
    time_column: Annotated[int, Field(ge=0)] | None = None
    date_order: DateOrder
    metrics: Annotated[list[ColumnMetric], Field(min_length=1, max_length=50)]


class SheetResult(BaseModel):
    # True when the readings were saved: not a preview, and nothing was wrong.
    applied: bool
    added: int
    updated: int
    unchanged: int
    errors: list[str]
    error_count: int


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
    found = guess(sheet, get_profile(db, user).weight_unit)
    return SheetPreview(
        columns=sheet.columns,
        sample=sheet.rows[:SAMPLE_ROWS],
        rows=len(sheet.rows),
        date_column=found.date_column,
        time_column=found.time_column,
        date_order=found.date_order,
        metrics=[ColumnMetric(column=c, metric=m, unit=u) for c, m, u in found.metrics],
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
