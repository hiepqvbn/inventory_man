from datetime import UTC, date, datetime
from uuid import uuid4

from sqlalchemy import Column, Date, ForeignKey, Index, LargeBinary, Table, text
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship


def timestamp() -> str:
    return datetime.now(UTC).isoformat(timespec="microseconds")


class Base(DeclarativeBase):
    pass


class Category(Base):
    __tablename__ = "categories"

    name: Mapped[str] = mapped_column(primary_key=True)
    position: Mapped[int]


class Tag(Base):
    __tablename__ = "tags"

    key: Mapped[str] = mapped_column(primary_key=True)
    name: Mapped[str]
    pinned: Mapped[bool] = mapped_column(server_default=text("0"))


item_tags = Table(
    "item_tags", Base.metadata,
    Column("item_id", ForeignKey("items.id", ondelete="CASCADE"), primary_key=True),
    Column("tag_key", ForeignKey("tags.key", ondelete="CASCADE"), primary_key=True, index=True),
)


class ItemMedia(Base):
    __tablename__ = "item_media"
    __table_args__ = (
        Index("unique_item_cover", "item_id", unique=True, sqlite_where=text("kind = 'cover'")),
    )

    id: Mapped[str] = mapped_column(primary_key=True, default=lambda: str(uuid4()))
    item_id: Mapped[str] = mapped_column(ForeignKey("items.id", ondelete="CASCADE"), index=True)
    kind: Mapped[str]
    filename: Mapped[str]
    media_type: Mapped[str]
    size: Mapped[int]
    digest: Mapped[str]
    data: Mapped[bytes] = mapped_column(LargeBinary, deferred=True)
    created_at: Mapped[str] = mapped_column(default=timestamp)


class Item(Base):
    __tablename__ = "items"

    id: Mapped[str] = mapped_column(primary_key=True, default=lambda: str(uuid4()))
    name: Mapped[str]
    category: Mapped[str] = mapped_column(
        ForeignKey("categories.name", onupdate="CASCADE", ondelete="RESTRICT"), index=True
    )
    purpose: Mapped[str]
    purchase_price: Mapped[int | None]
    purchase_year: Mapped[int | None]
    purchase_month: Mapped[int | None]
    purchase_day: Mapped[int | None]
    purchase_url: Mapped[str | None]
    condition: Mapped[str | None]
    estimated_resale_price: Mapped[int | None]
    actual_selling_price: Mapped[int | None]
    estimated_repair_cost: Mapped[int | None]
    sold_year: Mapped[int | None]
    sold_month: Mapped[int | None]
    sold_day: Mapped[int | None]
    use_frequency: Mapped[str | None]
    status: Mapped[str] = mapped_column(default="Keep", index=True)
    notes: Mapped[str | None]
    part_number: Mapped[str | None]
    created_at: Mapped[str] = mapped_column(default=timestamp)
    updated_at: Mapped[str] = mapped_column(default=timestamp, onupdate=timestamp)

    tag_entries: Mapped[list[Tag]] = relationship(secondary=item_tags, order_by=Tag.key, lazy="selectin")
    cover: Mapped[ItemMedia | None] = relationship(
        primaryjoin=lambda: (Item.id == ItemMedia.item_id) & (ItemMedia.kind == "cover"),
        viewonly=True, lazy="selectin",
    )

    @property
    def tags(self) -> list[str]:
        return [tag.name for tag in self.tag_entries]

    @property
    def cover_id(self) -> str | None:
        return self.cover.id if self.cover else None


class WishlistItem(Base):
    __tablename__ = "wishlist"

    id: Mapped[str] = mapped_column(primary_key=True, default=lambda: str(uuid4()))
    name: Mapped[str]
    category: Mapped[str] = mapped_column(
        ForeignKey("categories.name", onupdate="CASCADE", ondelete="RESTRICT"), index=True
    )
    purpose: Mapped[str]
    estimated_price: Mapped[int | None]
    date_added: Mapped[date] = mapped_column(Date)
    review_date: Mapped[date] = mapped_column(Date)
    existing_alternative: Mapped[str | None]
    reason_for_buying: Mapped[str | None]
    product_url: Mapped[str | None]
    decision: Mapped[str] = mapped_column(default="Waiting")
    # Retain the conversion after the owned item is deleted.
    inventory_item_id: Mapped[str | None] = mapped_column(unique=True)
