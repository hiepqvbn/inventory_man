from datetime import datetime
from pathlib import Path
from tempfile import TemporaryDirectory
from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response, status
from fastapi.responses import FileResponse
from sqlalchemy import select
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session
from starlette.background import BackgroundTask

from . import services
from .backup import create_backup
from .database import get_db
from .models import Category, Item, WishlistItem
from .schemas import (
    CategoryInput, ConversionInput, Dashboard, ItemCreate, ItemRead, ItemUpdate,
    Purpose, Status, TagInfo, TagMerge, TagUpdate, WishlistCreate, WishlistRead, WishlistUpdate,
)

router = APIRouter(prefix="/api")
Db = Annotated[Session, Depends(get_db)]


@router.get("/health")
def health(db: Db):
    try:
        db.execute(select(1).select_from(Category).limit(1))
    except SQLAlchemyError as error:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "Inventory is unavailable.") from error
    return {"status": "ok"}


@router.get("/dashboard")
def dashboard(db: Db) -> Dashboard:
    return services.read_dashboard(db)


@router.get("/tags")
def list_tags(db: Db) -> list[str]:
    return services.list_tags(db)


@router.get("/tags/catalog")
def tag_catalog(db: Db) -> list[TagInfo]:
    return services.tag_catalog(db)


@router.patch("/tags", status_code=204)
def update_tag(name: str, payload: TagUpdate, db: Db) -> Response:
    services.update_tag(db, name, payload)
    return Response(status_code=204)


@router.post("/tags/merge", status_code=204)
def merge_tags(payload: TagMerge, db: Db) -> Response:
    services.merge_tags(db, payload)
    return Response(status_code=204)


@router.delete("/tags", status_code=204)
def delete_tag(name: str, db: Db) -> Response:
    services.delete_tag(db, name)
    return Response(status_code=204)


@router.get("/categories")
def list_categories(db: Db) -> list[str]:
    return list(db.scalars(select(Category.name).order_by(Category.position)))


@router.post("/categories", status_code=201)
def create_category(payload: CategoryInput, db: Db) -> str:
    return services.save_category(db, payload.name)


@router.patch("/categories/{name:path}")
def update_category(name: str, payload: CategoryInput, db: Db) -> str:
    return services.save_category(db, payload.name, previous_name=name)


@router.delete("/categories/{name:path}", status_code=204)
def remove_category(name: str, db: Db) -> Response:
    services.delete_category(db, name)
    return Response(status_code=204)


@router.get("/items", response_model=list[ItemRead])
def list_items(
    db: Db, q: str = "", category: str | None = None, purpose: Purpose | None = None,
    status: Annotated[list[Status] | None, Query()] = None,
    sort: Literal["recent", "name", "price", "year"] = "recent",
    tag: Annotated[list[str] | None, Query()] = None, year: int | Literal["unknown"] | None = None,
):
    return services.list_items(db, q, category, purpose, status, sort, tag, year)


@router.post("/items", response_model=ItemRead, status_code=201)
def create_item(payload: ItemCreate, db: Db):
    return services.create_item(db, payload)


@router.get("/items/{identifier}", response_model=ItemRead)
def get_item(identifier: UUID, db: Db):
    return services.find_record(db, Item, identifier)


@router.patch("/items/{identifier}", response_model=ItemRead)
def update_item(identifier: UUID, payload: ItemUpdate, db: Db):
    return services.update_record(db, Item, identifier, payload.model_dump(mode="json", exclude_unset=True))


@router.delete("/items/{identifier}", status_code=204)
def delete_item(identifier: UUID, db: Db) -> Response:
    services.delete_record(db, Item, identifier)
    return Response(status_code=204)


@router.get("/wishlist", response_model=list[WishlistRead])
def list_wishlist(db: Db):
    return list(db.scalars(select(WishlistItem).order_by(WishlistItem.date_added.desc(), WishlistItem.name)))


@router.post("/wishlist", response_model=WishlistRead, status_code=201)
def create_wishlist(payload: WishlistCreate, db: Db):
    return services.create_wishlist_item(db, payload)


@router.get("/wishlist/{identifier}", response_model=WishlistRead)
def get_wishlist(identifier: UUID, db: Db):
    return services.find_record(db, WishlistItem, identifier)


@router.patch("/wishlist/{identifier}", response_model=WishlistRead)
def update_wishlist(identifier: UUID, payload: WishlistUpdate, db: Db):
    return services.update_record(db, WishlistItem, identifier, payload.model_dump(mode="json", exclude_unset=True))


@router.delete("/wishlist/{identifier}", status_code=204)
def delete_wishlist(identifier: UUID, db: Db) -> Response:
    services.delete_record(db, WishlistItem, identifier)
    return Response(status_code=204)


@router.post("/wishlist/{identifier}/convert", response_model=ItemRead)
def convert_wishlist(identifier: UUID, db: Db, payload: ConversionInput | None = None):
    fields = payload.model_dump(exclude_unset=True) if payload else {}
    return services.convert_wishlist_item(db, identifier, fields)


@router.get("/backup")
def download_backup(request: Request):
    folder = TemporaryDirectory(prefix="inventory-backup-")
    filename = datetime.now().strftime("inventory-%Y%m%d-%H%M%S.sqlite3")
    try:
        path = create_backup(request.app.state.database_path, Path(folder.name) / filename)
    except Exception as exc:
        folder.cleanup()
        raise HTTPException(500, "Inventory could not create a backup.") from exc
    return FileResponse(
        path, media_type="application/vnd.sqlite3", filename=filename, background=BackgroundTask(folder.cleanup),
    )
