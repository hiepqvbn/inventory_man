from hashlib import sha256
from io import BytesIO
from pathlib import PurePosixPath
from typing import Literal
from uuid import UUID

from fastapi import HTTPException
from PIL import Image, ImageOps, UnidentifiedImageError
from pillow_heif import register_heif_opener
from sqlalchemy import select
from sqlalchemy.orm import Session

from .database import begin_write
from .models import Item, ItemMedia, timestamp

MAX_UPLOAD_BYTES = 20 * 1024 * 1024
MAX_PHOTO_PIXELS = 64_000_000
PHOTO_FORMATS = ("JPEG", "PNG", "WEBP", "HEIF", "AVIF", "GIF")
MediaKind = Literal["cover", "document"]

register_heif_opener(thumbnails=False)


def _prepare_photo(data: bytes, kind: MediaKind) -> bytes:
    try:
        with Image.open(BytesIO(data), formats=PHOTO_FORMATS) as image:
            if image.width * image.height > MAX_PHOTO_PIXELS:
                raise HTTPException(413, "This photo is too large to process.")
            ImageOps.exif_transpose(image, in_place=True)
            edge = 960 if kind == "cover" else 2560
            image.thumbnail((edge, edge), Image.Resampling.LANCZOS)
            rgba = image.convert("RGBA")
            rgb = Image.new("RGB", rgba.size, "white")
            rgb.paste(rgba, mask=rgba.getchannel("A"))
            output = BytesIO()
            rgb.save(output, "JPEG", quality=88, optimize=True)
            return output.getvalue()
    except Image.DecompressionBombError as exc:
        raise HTTPException(413, "This photo is too large to process.") from exc
    except (UnidentifiedImageError, OSError, ValueError, SyntaxError) as exc:
        feedback = "Choose a readable photo." if kind == "cover" else "Choose a readable photo or PDF."
        raise HTTPException(415, feedback) from exc


def _prepare_upload(data: bytes, kind: MediaKind) -> tuple[str, bytes]:
    if not data:
        raise HTTPException(422, "Choose a file to upload.")
    if kind == "document" and data.startswith(b"%PDF-") and b"%%EOF" in data[-4096:]:
        return "application/pdf", data
    return "image/jpeg", _prepare_photo(data, kind)


def _filename(name: str, kind: MediaKind) -> str:
    name = PurePosixPath(name.replace("\\", "/")).name
    name = "".join(character for character in name if character.isprintable()).strip()
    return name or ("Cover photo" if kind == "cover" else "Document")


def list_media(db: Session, item_id: UUID) -> list[ItemMedia]:
    if db.scalar(select(Item.id).where(Item.id == str(item_id))) is None:
        raise HTTPException(404, "Item not found.")
    query = select(ItemMedia).where(ItemMedia.item_id == str(item_id))
    return list(db.scalars(query.order_by(ItemMedia.kind, ItemMedia.created_at, ItemMedia.id)))


def get_media(db: Session, item_id: UUID, media_id: UUID) -> ItemMedia:
    row = db.scalar(select(ItemMedia).where(ItemMedia.item_id == str(item_id), ItemMedia.id == str(media_id)))
    if row is None:
        raise HTTPException(404, "Attachment not found.")
    return row


def store_media(db: Session, item_id: UUID, filename: str, data: bytes, kind: MediaKind) -> ItemMedia:
    media_type, contents = _prepare_upload(data, kind)
    name = _filename(filename, kind)
    digest = sha256(contents).hexdigest()
    begin_write(db)
    item = db.get(Item, str(item_id))
    if item is None:
        raise HTTPException(404, "Item not found.")
    by_kind = select(ItemMedia).where(ItemMedia.item_id == item.id, ItemMedia.kind == kind)
    duplicate = db.scalar(by_kind.where(ItemMedia.filename == name, ItemMedia.digest == digest).limit(1))
    if duplicate is not None:
        return duplicate
    if kind == "cover" and item.cover is not None:
        db.delete(item.cover)
        db.flush()
    row = ItemMedia(
        item_id=item.id, kind=kind, filename=name, media_type=media_type,
        size=len(contents), data=contents, digest=digest,
    )
    db.add(row)
    item.updated_at = timestamp()
    db.commit()
    return row


def delete_media(db: Session, item_id: UUID, media_id: UUID) -> None:
    begin_write(db)
    db.delete(get_media(db, item_id, media_id))
    db.get(Item, str(item_id)).updated_at = timestamp()
    db.commit()
