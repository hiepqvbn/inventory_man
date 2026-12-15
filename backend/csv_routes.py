"""Preview, confirm, and export inventory CSV files."""
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from .csv_io import CSVFormatError, ImportPreview, export_csv, preview_import
from .database import begin_write, get_db
from .services import build_item

router = APIRouter(prefix="/api/csv", tags=["CSV"])


class CSVUpload(BaseModel):
    csv: str = Field(min_length=1, max_length=5_000_000)


class CSVConfirmation(CSVUpload):
    fingerprint: str = Field(pattern=r"^[a-f0-9]{64}$")
    confirm: Literal[True]
    include_duplicates: set[int] = Field(default_factory=set)


class ImportResult(BaseModel):
    imported: int
    skipped: int


def _read_preview(db: Session, content: str) -> ImportPreview:
    try:
        return preview_import(db, content)
    except (CSVFormatError, UnicodeError) as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


@router.post("/preview")
def preview(upload: CSVUpload, db: Session = Depends(get_db)) -> ImportPreview:
    return _read_preview(db, upload.csv)


@router.post("/import")
def import_items(upload: CSVConfirmation, db: Session = Depends(get_db)) -> ImportResult:
    begin_write(db)
    current = _read_preview(db, upload.csv)
    if current.fingerprint != upload.fingerprint:
        raise HTTPException(status_code=409, detail="Inventory changed. Preview the CSV again before importing.")
    duplicate_rows = {row.row for row in current.rows if row.status == "duplicate"}
    if not upload.include_duplicates <= duplicate_rows:
        raise HTTPException(status_code=422, detail="Only rows marked as possible duplicates can be included.")
    items = [
        build_item(db, row.item.model_dump(mode="json", exclude_unset=True, exclude={"id"}))
        for row in current.rows
        if row.item is not None and (row.status == "valid" or row.row in upload.include_duplicates)
    ]
    db.add_all(items)
    db.commit()
    return ImportResult(imported=len(items), skipped=len(current.rows) - len(items))


@router.get("/export")
def download(db: Session = Depends(get_db)) -> Response:
    return Response(
        content=export_csv(db),
        media_type="text/csv",
        headers={"Content-Disposition": 'attachment; filename="inventory.csv"', "Cache-Control": "no-store"},
    )
