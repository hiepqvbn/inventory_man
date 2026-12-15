from pathlib import PurePosixPath
from typing import Annotated
from urllib.parse import quote
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response
from sqlalchemy.orm import Session
from starlette.concurrency import run_in_threadpool

from . import media
from .database import get_db
from .schemas import MediaRead

router = APIRouter(prefix="/api/items/{item_id}")
Db = Annotated[Session, Depends(get_db)]
Filename = Annotated[str, Query(min_length=1, max_length=250)]


async def upload_body(request: Request) -> bytes:
    length = request.headers.get("content-length", "")
    if length.isdecimal() and int(length) > media.MAX_UPLOAD_BYTES:
        raise HTTPException(413, "Choose a file under 20 MB.")
    contents = bytearray()
    async for chunk in request.stream():
        if len(contents) + len(chunk) > media.MAX_UPLOAD_BYTES:
            raise HTTPException(413, "Choose a file under 20 MB.")
        contents.extend(chunk)
    return bytes(contents)


@router.get("/media", response_model=list[MediaRead])
def list_attachments(item_id: UUID, db: Db):
    return media.list_media(db, item_id)


@router.put("/cover", response_model=MediaRead)
async def put_cover(item_id: UUID, filename: Filename, request: Request, db: Db):
    contents = await upload_body(request)
    return await run_in_threadpool(media.store_media, db, item_id, filename, contents, "cover")


@router.post("/documents", response_model=MediaRead, status_code=201)
async def post_document(item_id: UUID, filename: Filename, request: Request, db: Db):
    contents = await upload_body(request)
    return await run_in_threadpool(media.store_media, db, item_id, filename, contents, "document")


@router.get("/media/{media_id}")
def read_attachment(item_id: UUID, media_id: UUID, db: Db):
    row = media.get_media(db, item_id, media_id)
    extension = ".jpg" if row.media_type == "image/jpeg" else ".pdf"
    name = quote(PurePosixPath(row.filename).with_suffix(extension).name, safe="")
    disposition = "inline" if row.media_type == "image/jpeg" else "attachment"
    return Response(
        row.data, media_type=row.media_type,
        headers={
            "Content-Disposition": f"{disposition}; filename*=UTF-8''{name}",
            "X-Content-Type-Options": "nosniff",
        },
    )


@router.delete("/media/{media_id}", status_code=204)
def delete_attachment(item_id: UUID, media_id: UUID, db: Db):
    media.delete_media(db, item_id, media_id)
    return Response(status_code=204)
