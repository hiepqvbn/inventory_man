"""Parse and validate inventory spreadsheets before writing."""
import csv
import hashlib
import io
import json
import re
from typing import Literal
from unicodedata import normalize

from pydantic import BaseModel, ValidationError
from sqlalchemy import select
from sqlalchemy.orm import Session

from .models import Category, Item
from .schemas import LEGACY_STATUSES, Condition, ItemCreate, Purpose, Status, UseFrequency

COLUMNS = (
    ("Item", "name"),
    ("Category", "category"),
    ("Purpose", "purpose"),
    ("Paid (JPY)", "purchase_price"),
    ("Purchase year", "purchase_year"),
    ("Condition", "condition"),
    ("Est. resale (JPY)", "estimated_resale_price"),
    ("Notes", "notes"),
    ("Use frequency", "use_frequency"),
    ("Next action", "status"),
    ("Part number", "part_number"),
    ("Tags", "tags"),
    ("Purchase month", "purchase_month"),
    ("Purchase day", "purchase_day"),
    ("Purchase link", "purchase_url"),
    ("Actual selling price (JPY)", "actual_selling_price"),
    ("Estimated repair cost (JPY)", "estimated_repair_cost"),
    ("Sold year", "sold_year"),
    ("Sold month", "sold_month"),
    ("Sold day", "sold_day"),
)
REQUIRED = ("name", "category", "purpose")
LABELS = {field: heading for heading, field in COLUMNS}
CHOICES = {"purpose": Purpose, "condition": Condition, "use_frequency": UseFrequency, "status": Status}
JPY = re.compile(
    r"(?:JPY\s*|¥\s*)?([0-9]{1,3}(?:,[0-9]{3})+|[0-9]+)"
    r"(?:\.0+)?(?:\s*(?:JPY|円|¥))?", re.IGNORECASE,
)


class CSVFormatError(ValueError):
    pass


class PreviewRow(BaseModel):
    row: int
    name: str | None
    status: Literal["valid", "invalid", "duplicate"]
    errors: list[str]
    item: ItemCreate | None = None


class PreviewCounts(BaseModel):
    valid: int
    invalid: int
    duplicate: int


class ImportPreview(BaseModel):
    rows: list[PreviewRow]
    counts: PreviewCounts
    fingerprint: str


def _identity(value: str) -> str:
    return " ".join(normalize("NFKC", value).casefold().split())


CHOICE_VALUES = {
    field: {_identity(choice.value): choice.value for choice in choices}
    for field, choices in CHOICES.items()
}
CHOICE_VALUES["status"].update({_identity(previous): status.value for previous, status in LEGACY_STATUSES.items()})


def _item_key(name: str, category: str) -> tuple[str, str]:
    return _identity(name), _identity(category)


def _amount(value: str) -> int:
    match = JPY.fullmatch(normalize("NFKC", value).strip())
    if not match:
        raise ValueError("Enter a non-negative whole yen amount.")
    digits = match[1].replace(",", "").lstrip("0") or "0"
    if len(digits) > 19:
        raise ValueError("The amount is too large.")
    return int(digits)


def _date_component(value: str) -> int:
    digits = normalize("NFKC", value)
    if not re.fullmatch(r"[0-9]{1,4}", digits):
        raise ValueError("Enter digits.")
    return int(digits)


def _records(content: str):
    reader = csv.reader(io.StringIO(content.lstrip("\ufeff"), newline=""), strict=True)
    try:
        while True:
            start = reader.line_num + 1
            record = next(reader, None)
            if record is None:
                break
            if any(value.strip() for value in record):
                yield start, record
    except csv.Error as exc:
        raise CSVFormatError(f"Malformed CSV near line {reader.line_num}. {exc}.") from exc


def _parse_cells(record, fields, category_names):
    data, errors = {}, []
    if any(value.strip() for value in record[len(fields):]):
        errors.append("This row has more values than the header.")
    for field, raw in zip(fields, record):
        if field is None or not raw.strip():
            continue
        value = raw if field == "notes" else raw.strip()
        try:
            if field == "category":
                value = category_names.get(_identity(value), value)
            elif field in CHOICE_VALUES:
                value = CHOICE_VALUES[field].get(_identity(value), value)
            elif field in {"purchase_price", "estimated_resale_price", "actual_selling_price", "estimated_repair_cost"}:
                value = _amount(value)
            elif field in {"purchase_year", "purchase_month", "purchase_day", "sold_year", "sold_month", "sold_day"}:
                value = _date_component(value)
            elif field == "tags":
                value = json.loads(value) if value.startswith("[") else [
                    tag.strip() for tag in value.split(";") if tag.strip()
                ]
            data[field] = value
        except ValueError as exc:
            errors.append(f"{LABELS[field]}: {exc}")
    return data, errors


def _preview_rows(content, category_names, existing):
    records = iter(_records(content))
    first = next(records, None)
    if first is None:
        raise CSVFormatError("The file does not contain an inventory header.")
    _, header = first
    known_fields = {_identity(heading): field for heading, field in COLUMNS}
    fields = [known_fields.get(_identity(heading)) for heading in header]
    duplicate_headers = [heading for heading, field in COLUMNS if fields.count(field) > 1]
    missing_headers = [LABELS[field] for field in REQUIRED if field not in fields]
    if duplicate_headers:
        raise CSVFormatError(f"Repeated columns: {', '.join(duplicate_headers)}.")
    if missing_headers:
        raise CSVFormatError(f"Missing columns: {', '.join(missing_headers)}.")

    normalized = {}
    for category in category_names:
        key = _identity(category)
        normalized[key] = category if key not in normalized else None
    category_lookup = {key: value for key, value in normalized.items() if value is not None}
    exact_categories = set(category_names)
    seen = {}
    rows = []
    for number, record in records:
        data, errors = _parse_cells(record, fields, category_lookup)
        if "category" in data and data["category"] not in exact_categories:
            errors.append(f"Category: {data['category']} is not an inventory category.")
        try:
            item = ItemCreate.model_validate(data)
        except ValidationError as exc:
            for issue in exc.errors(include_url=False, include_context=False):
                message = issue["msg"].removeprefix("Value error, ")
                if issue["loc"]:
                    field = issue["loc"][0]
                    message = f"{LABELS.get(field, field)}: {message}"
                errors.append(message)
            item = None
        if errors:
            rows.append(PreviewRow(row=number, name=data.get("name"), status="invalid", errors=errors))
            continue
        assert item is not None
        key = _item_key(item.name, item.category)
        warnings = []
        if key in existing:
            warnings.append("An item with the same name and category is already in Inventory.")
        if key in seen:
            warnings.append(f"Same name and category as CSV row {seen[key]}.")
        seen.setdefault(key, number)
        rows.append(PreviewRow(
            row=number, name=item.name, status="duplicate" if warnings else "valid", errors=warnings, item=item,
        ))
    return rows


def preview_import(session: Session, content: str) -> ImportPreview:
    categories = list(session.scalars(select(Category.name)))
    existing: dict[tuple[str, str], list[str]] = {}
    for item_id, name, category in session.execute(select(Item.id, Item.name, Item.category).order_by(Item.id)):
        existing.setdefault(_item_key(name, category), []).append(str(item_id))
    rows = _preview_rows(content, categories, existing)
    counts = PreviewCounts(
        valid=sum(row.status == "valid" for row in rows),
        invalid=sum(row.status == "invalid" for row in rows),
        duplicate=sum(row.status == "duplicate" for row in rows),
    )
    digest = hashlib.sha256(content.encode("utf-8"))
    # Matching IDs prevent duplicate confirmations from being replayed.
    digest_data = [
        (row.model_dump(mode="json"), existing.get(_item_key(row.item.name, row.item.category), []) if row.item else [])
        for row in rows
    ]
    digest.update(json.dumps(digest_data, sort_keys=True).encode())
    return ImportPreview(rows=rows, counts=counts, fingerprint=digest.hexdigest())


def export_csv(session: Session) -> str:
    output = io.StringIO(newline="")
    writer = csv.writer(output)
    writer.writerow(heading for heading, _ in COLUMNS)
    items = session.scalars(select(Item).order_by(Item.created_at, Item.id))
    for item in items:
        writer.writerow(
            (json.dumps(item.tags, ensure_ascii=False) if item.tags else "") if field == "tags" else getattr(item, field)
            for _, field in COLUMNS
        )
    return "\ufeff" + output.getvalue()
