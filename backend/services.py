from collections import defaultdict
from datetime import date, timedelta
from typing import Literal, TypeVar
from unicodedata import normalize
from uuid import UUID

from fastapi import HTTPException
from sqlalchemy import func, literal, or_, select
from sqlalchemy.dialects.sqlite import insert
from sqlalchemy.orm import Session

from .database import begin_write
from .models import Category, Item, Tag, WishlistItem, item_tags, timestamp
from .purchase import calculate_monthly_cost, validate_purchase_date
from .schemas import (
    HISTORICAL_STATUSES, Dashboard, Decision, FinancialSummary, GroupedSpending, ItemCreate, ItemRead,
    MonthSpending, PlannedWishlist, PurchaseTotals, Purpose, Status, TagInfo, TagMerge, TagUpdate,
    WishlistCreate, YearSpending,
)

Record = TypeVar("Record", Item, WishlistItem)


def find_record(db: Session, model: type[Record], identifier: UUID) -> Record:
    record = db.get(model, str(identifier))
    if record is None:
        raise HTTPException(404, "Item not found.")
    return record


def require_category(db: Session, name: str) -> Category:
    category = db.get(Category, name)
    if category is None:
        raise HTTPException(422, "Choose an existing category.")
    return category


def save_category(db: Session, name: str, previous_name: str | None = None) -> str:
    begin_write(db)
    categories = list(db.scalars(select(Category)))
    if any(category.name.casefold() == name.casefold() and category.name != previous_name for category in categories):
        raise HTTPException(409, "A category with this name already exists.")
    if previous_name is None:
        position = max((category.position for category in categories), default=-1) + 1
        db.add(Category(name=name, position=position))
    else:
        category = db.get(Category, previous_name)
        if category is None:
            raise HTTPException(404, "Category not found.")
        category.name = name
    db.commit()
    return name


def delete_category(db: Session, name: str) -> None:
    begin_write(db)
    category = db.get(Category, name)
    if category is None:
        raise HTTPException(404, "Category not found.")
    for model in (Item, WishlistItem):
        if db.scalar(select(model.id).where(model.category == name).limit(1)) is not None:
            raise HTTPException(409, "This category is in use. Move its items to another category first.")
    db.delete(category)
    db.commit()


def tag_key(name: str) -> str:
    return " ".join(normalize("NFKC", name).casefold().split())


def list_tags(db: Session) -> list[str]:
    query = select(Tag.name).join(item_tags).distinct().order_by(Tag.key)
    return list(db.scalars(query))


def tag_catalog(db: Session) -> list[TagInfo]:
    rows = db.execute(
        select(
            Tag.name, Tag.pinned, func.count(Item.id).label("item_count"),
            func.count(Item.id).filter(Item.status.not_in(HISTORICAL_STATUSES)).label("owned_count"),
        )
        .outerjoin(item_tags, item_tags.c.tag_key == Tag.key)
        .outerjoin(Item, Item.id == item_tags.c.item_id)
        .group_by(Tag.key, Tag.name, Tag.pinned)
        .order_by(Tag.key)
    ).mappings()
    return [TagInfo.model_validate(row) for row in rows]


def find_tag(db: Session, name: str) -> Tag:
    tag = db.get(Tag, tag_key(name))
    if tag is None:
        raise HTTPException(404, "Tag not found.")
    return tag


def transfer_tag(db: Session, source: Tag, target: Tag) -> None:
    db.execute(
        insert(item_tags)
        .from_select(
            [item_tags.c.item_id, item_tags.c.tag_key],
            select(item_tags.c.item_id, literal(target.key)).where(item_tags.c.tag_key == source.key),
        )
        .on_conflict_do_nothing(index_elements=[item_tags.c.item_id, item_tags.c.tag_key])
    )
    db.delete(source)


def update_tag(db: Session, name: str, changes: TagUpdate) -> None:
    begin_write(db)
    tag = find_tag(db, name)
    if changes.pinned is not None:
        tag.pinned = changes.pinned
    if changes.name is not None:
        key = tag_key(changes.name)
        if tag.key == key:
            tag.name = changes.name
        else:
            if db.get(Tag, key) is not None:
                raise HTTPException(409, "A tag with this name already exists. Use Merge to combine them.")
            renamed = Tag(key=key, name=changes.name, pinned=tag.pinned)
            db.add(renamed)
            db.flush()
            transfer_tag(db, tag, renamed)
    db.commit()


def merge_tags(db: Session, choices: TagMerge) -> None:
    begin_write(db)
    source = find_tag(db, choices.source)
    target = find_tag(db, choices.target)
    if source.key == target.key:
        raise HTTPException(422, "Choose two different tags.")
    target.pinned = target.pinned or source.pinned
    transfer_tag(db, source, target)
    db.commit()


def delete_tag(db: Session, name: str) -> None:
    begin_write(db)
    db.delete(find_tag(db, name))
    db.commit()


def resolve_tags(db: Session, names: list[str]) -> list[Tag]:
    labels: dict[str, str] = {}
    for name in names:
        labels.setdefault(tag_key(name), " ".join(name.split()))
    if not labels:
        return []
    tags = {tag.key: tag for tag in db.scalars(select(Tag).where(Tag.key.in_(labels)))}
    for key, name in labels.items():
        if key not in tags:
            tags[key] = Tag(key=key, name=name)
            db.add(tags[key])
    return [tags[key] for key in sorted(tags)]


def build_item(db: Session, fields: dict) -> Item:
    return Item(
        **{key: value for key, value in fields.items() if key != "tags"},
        tag_entries=resolve_tags(db, fields.get("tags", [])),
    )


def list_items(
    db: Session, q: str, category: str | None, purpose: Purpose | None,
    status: list[Status] | None, sort: str, tags: list[str] | None = None,
    year: int | Literal["unknown"] | None = None,
) -> list[Item]:
    query = select(Item)
    if q.strip():
        query = query.where(or_(
            Item.name.icontains(q.strip(), autoescape=True),
            Item.part_number.icontains(q.strip(), autoescape=True),
        ))
    keys = {key for name in tags or [] if (key := tag_key(name))}
    if keys:
        matching = (
            select(item_tags.c.item_id)
            .where(item_tags.c.tag_key.in_(keys))
            .group_by(item_tags.c.item_id)
            .having(func.count() == len(keys))
        )
        query = query.where(Item.id.in_(matching))
    if year == "unknown":
        query = query.where(Item.purchase_year.is_(None))
    elif year is not None:
        query = query.where(Item.purchase_year == year)
    for column, value in ((Item.category, category), (Item.purpose, purpose)):
        if value is not None:
            query = query.where(column == value)
    if status:
        query = query.where(Item.status.in_(status))
    order = {
        "recent": (Item.created_at.desc(),),
        "name": (func.lower(Item.name),),
        "price": (Item.purchase_price.desc().nulls_last(),),
        "year": (
            Item.purchase_year.desc().nulls_last(), Item.purchase_month.desc().nulls_last(),
            Item.purchase_day.desc().nulls_last(),
        ),
    }
    return list(db.scalars(query.order_by(*order[sort], func.lower(Item.name), Item.id)))


def create_item(db: Session, payload: ItemCreate) -> Item:
    begin_write(db)
    fields = payload.model_dump(mode="json", exclude={"id"})
    if payload.id is not None:
        existing = db.get(Item, str(payload.id))
        if existing is not None:
            matching_tags = {entry.key for entry in existing.tag_entries} == {tag_key(tag) for tag in fields["tags"]}
            matching_fields = all(getattr(existing, field) == value for field, value in fields.items() if field != "tags")
            if not (matching_tags and matching_fields):
                raise HTTPException(409, "An earlier save already created this item. Open it in Inventory to make changes.")
            return existing
        fields["id"] = str(payload.id)
    require_category(db, payload.category)
    item = build_item(db, fields)
    db.add(item)
    db.commit()
    return item


def validate_date_update(item: Item, fields: dict, label: Literal["purchase", "sold"]) -> None:
    year_field, month_field, day_field = parts = (f"{label}_year", f"{label}_month", f"{label}_day")
    if not fields.keys() & set(parts):
        return
    if year_field in fields and fields[year_field] is None:
        fields.setdefault(month_field, None)
    if month_field in fields and fields[month_field] is None:
        fields.setdefault(day_field, None)
    year, month, day = (fields.get(field, getattr(item, field)) for field in parts)
    try:
        validate_purchase_date(year, month, day, date.today(), label=label)
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc


def update_record(db: Session, model: type[Record], identifier: UUID, fields: dict) -> Record:
    begin_write(db)
    record = find_record(db, model, identifier)
    if "category" in fields:
        require_category(db, fields["category"])
    if isinstance(record, WishlistItem) and record.inventory_item_id and fields.get("decision", Decision.PURCHASED) != Decision.PURCHASED:
        raise HTTPException(409, "A converted item keeps its Purchased decision.")
    if isinstance(record, Item):
        validate_date_update(record, fields, "purchase")
        validate_date_update(record, fields, "sold")
        if "tags" in fields:
            tags = resolve_tags(db, fields.pop("tags"))
            if record.tag_entries != tags:
                record.tag_entries = tags
                record.updated_at = timestamp()
    for field, value in fields.items():
        setattr(record, field, value)
    db.commit()
    return record


def delete_record(db: Session, model: type[Record], identifier: UUID) -> None:
    begin_write(db)
    db.delete(find_record(db, model, identifier))
    db.commit()


def create_wishlist_item(db: Session, payload: WishlistCreate) -> WishlistItem:
    begin_write(db)
    require_category(db, payload.category)
    today = date.today()
    item = WishlistItem(**payload.model_dump(mode="json"), date_added=today, review_date=today + timedelta(days=30))
    db.add(item)
    db.commit()
    return item


def convert_wishlist_item(db: Session, identifier: UUID, fields: dict) -> Item:
    begin_write(db)
    wish = find_record(db, WishlistItem, identifier)
    if wish.inventory_item_id is not None:
        item = db.get(Item, wish.inventory_item_id)
        if item is None:
            raise HTTPException(409, "This wishlist item was already converted. Its inventory item was deleted.")
        return item
    if wish.decision != Decision.PURCHASED:
        raise HTTPException(409, "Mark this wishlist item Purchased first.")
    item = Item(
        name=wish.name, category=wish.category, purpose=wish.purpose,
        purchase_price=fields.get("purchase_price", wish.estimated_price),
        purchase_url=wish.product_url, status=Status.KEEP,
    )
    db.add(item)
    db.flush()
    wish.inventory_item_id = item.id
    db.commit()
    return item


def add_purchase(totals: PurchaseTotals, price: int | None) -> None:
    totals.items += 1
    if price is None:
        totals.missing_prices += 1
    else:
        totals.total += price


def known_subtotal(totals: PurchaseTotals) -> int | None:
    if totals.items and totals.items == totals.missing_prices:
        return None
    return totals.total


def purchase_months(today: date) -> dict[tuple[int, int], MonthSpending]:
    months = {}
    current_month = today.year * 12 + today.month - 1
    for offset in range(5, -1, -1):
        year, zero_based_month = divmod(current_month - offset, 12)
        month = zero_based_month + 1
        months[year, month] = MonthSpending(month=f"{year:04d}-{month:02d}")
    return months


def planned_wishlist(db: Session) -> PlannedWishlist:
    count, total = db.execute(
        select(func.count(), func.sum(WishlistItem.estimated_price))
        .where(WishlistItem.decision.in_((Decision.WAITING, Decision.APPROVED)))
    ).one()
    return PlannedWishlist(items=count, estimated_total=total)


def read_dashboard(db: Session) -> Dashboard:
    today = date.today()
    months = purchase_months(today)
    years: dict[int | None, YearSpending] = {}
    purchase_categories: dict[str, GroupedSpending] = {}
    dated_purchases: list[tuple[tuple[int, int, int], Item]] = []
    owned: list[Item] = []
    purpose_totals = dict.fromkeys(Purpose, 0)
    category_totals: dict[str, int] = defaultdict(int)
    tag_totals: dict[str, GroupedSpending] = {}
    for_sale: list[Item] = []
    monthly_items: list[tuple[int, Item]] = []
    historical_purchases = PurchaseTotals()
    sale_proceeds = PurchaseTotals()
    missing = 0

    items = db.scalars(select(Item).order_by(Item.created_at.desc(), Item.id))
    for item in items:
        price = item.purchase_price
        year, month, day = item.purchase_year, item.purchase_month, item.purchase_day
        add_purchase(historical_purchases, price)
        if item.status == Status.SOLD:
            add_purchase(sale_proceeds, item.actual_selling_price)
        add_purchase(years.setdefault(year, YearSpending(year=year)), price)
        category = purchase_categories.setdefault(item.category, GroupedSpending(label=item.category))
        add_purchase(category, price)
        if year is not None and month is not None:
            dated_purchases.append(((year, month, day or 0), item))
            if (period := months.get((year, month))) is not None:
                add_purchase(period, price)

        if item.status in HISTORICAL_STATUSES:
            continue
        owned.append(item)
        if (monthly := calculate_monthly_cost(price, year, month, day, today)) is not None:
            monthly_items.append((monthly[0], item))
        if price is None:
            missing += 1
        else:
            purpose_totals[item.purpose] += price
            category_totals[item.category] += price
        for tag in item.tags:
            add_purchase(tag_totals.setdefault(tag, GroupedSpending(label=tag)), price)
        if item.status == Status.TO_SELL:
            for_sale.append(item)

    dated_purchases.sort(key=lambda entry: entry[0], reverse=True)
    monthly_items.sort(key=lambda entry: (entry[0], entry[1].name.casefold(), entry[1].id))
    historical_cost = known_subtotal(historical_purchases)
    actual_proceeds = known_subtotal(sale_proceeds)
    net_spending = historical_cost - actual_proceeds if historical_cost is not None and actual_proceeds is not None else None
    return Dashboard(
        owned_items=len(owned), known_purchase_cost=sum(purpose_totals.values()), missing_prices=missing,
        financial_summary=FinancialSummary(
            historical_purchase_cost=historical_cost, actual_sale_proceeds=actual_proceeds, net_spending=net_spending,
            missing_purchase_prices=historical_purchases.missing_prices, missing_selling_prices=sale_proceeds.missing_prices,
        ),
        spending_by_purpose=[{"label": label, "total": total} for label, total in purpose_totals.items()],
        spending_by_category=[
            {"label": label, "total": total}
            for label, total in sorted(category_totals.items(), key=lambda entry: (-entry[1], entry[0].casefold()))
        ],
        spending_by_tag=sorted(tag_totals.values(), key=lambda entry: (-entry.total, tag_key(entry.label))),
        spending_by_year=sorted(years.values(), key=lambda entry: -(entry.year or 0)),
        monthly_purchases=list(months.values()),
        purchase_history_by_category=sorted(
            purchase_categories.values(), key=lambda entry: (-entry.total, entry.label.casefold()),
        ),
        planned_wishlist=planned_wishlist(db),
        recently_purchased=[ItemRead.model_validate(item) for _, item in dated_purchases[:3]],
        monthly_cost_items=[ItemRead.model_validate(item) for _, item in monthly_items[:5]],
        items_for_sale=len(for_sale), sale_items=[ItemRead.model_validate(item) for item in for_sale[:3]],
        estimated_resale_value=sum(item.estimated_resale_price for item in for_sale if item.estimated_resale_price is not None),
        missing_expected_sale_prices=sum(item.estimated_resale_price is None for item in for_sale),
        recently_added=[ItemRead.model_validate(item) for item in owned[:5]],
    )
