"""Exporting all data as CSV files, and importing them back."""

import datetime as dt
from typing import Annotated

from fastapi import APIRouter, File, HTTPException, Query, Response, UploadFile, status
from pydantic import BaseModel

from openvitae.api.deps import CurrentUser, DbSession, UserCatalog
from openvitae.services.portability import RowError, export_zip, import_files, read_upload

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
