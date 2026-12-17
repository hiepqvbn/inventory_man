from datetime import date
from enum import StrEnum
from typing import Annotated, Literal
from uuid import UUID

from pydantic import (
    AfterValidator, BaseModel, BeforeValidator, ConfigDict, Field, HttpUrl, StringConstraints,
    computed_field, field_validator, model_validator,
)

from .purchase import calculate_monthly_cost, validate_purchase_date


class Purpose(StrEnum):
    LIFE = "Life"
    WORK = "Work"
    GROWTH = "Growth"
    FUN = "Fun"


class Condition(StrEnum):
    LIKE_NEW = "Like new"
    GOOD = "Good"
    FAIR = "Fair"
    NEEDS_REPAIR = "Needs repair"
    BROKEN = "Broken"


class UseFrequency(StrEnum):
    DAILY = "Daily"
    WEEKLY = "Weekly"
    MONTHLY = "Monthly"
    RARELY = "Rarely"
    NEVER = "Never"


class Status(StrEnum):
    KEEP = "Keep"
    UNDERUSED = "Underused"
    NEEDS_REPAIR = "Needs repair"
    TO_SELL = "To sell"
    SOLD = "Sold"
    DONATED = "Donated"
    DISCARDED = "Discarded"

    @classmethod
    def _missing_(cls, value: object) -> "Status | None":
        return LEGACY_STATUSES.get(value) if isinstance(value, str) else None


LEGACY_STATUSES = {
    "Use more": Status.UNDERUSED,
    "Repair": Status.NEEDS_REPAIR,
    "Sell": Status.TO_SELL,
    "Donated / discarded": Status.DONATED,
}
HISTORICAL_STATUSES = (Status.SOLD, Status.DONATED, Status.DISCARDED)


class Decision(StrEnum):
    WAITING = "Waiting"
    APPROVED = "Approved"
    SKIPPED = "Skipped"
    PURCHASED = "Purchased"


Name = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)]
CategoryName = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=80)]
Text = Annotated[str, Field(max_length=5000)]
PartNumber = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=160)]
Price = Annotated[int, Field(strict=True, ge=0, le=999_999_999_999)]
Year = Annotated[int, Field(strict=True, ge=1, le=9999)]
Month = Annotated[int, Field(strict=True, ge=1, le=12)]
Day = Annotated[int, Field(strict=True, ge=1, le=31)]


def normalize_tag_name(value: object) -> object:
    return " ".join(value.split()) if isinstance(value, str) else value


TagName = Annotated[str, StringConstraints(min_length=1, max_length=48), BeforeValidator(normalize_tag_name)]


def validate_web_link(value: str) -> str:
    if not value.lower().startswith(("https://", "http://")):
        raise ValueError("Enter a link starting with https:// or http://.")
    link = HttpUrl(value)
    if link.username is not None or link.password is not None:
        raise ValueError("Enter a link without login credentials.")
    return str(link)


WebLink = Annotated[str, StringConstraints(strip_whitespace=True, max_length=2048), AfterValidator(validate_web_link)]


class Input(BaseModel):
    model_config = ConfigDict(extra="forbid", from_attributes=True)


class CategoryInput(Input):
    name: CategoryName

    @field_validator("name")
    @classmethod
    def check_path(cls, value: str) -> str:
        if value in {".", ".."} or any(ord(character) < 32 or ord(character) == 127 for character in value):
            raise ValueError("Enter a category name with visible characters.")
        return value


class TagInfo(BaseModel):
    name: str
    pinned: bool
    item_count: int
    owned_count: int


class TagUpdate(Input):
    name: TagName | None = None
    pinned: bool | None = None

    @model_validator(mode="after")
    def validate_changes(self):
        if not self.model_fields_set or any(getattr(self, field) is None for field in self.model_fields_set):
            raise ValueError("Enter a tag name or pin setting.")
        return self


class TagMerge(Input):
    source: str
    target: str


class ItemFields(Input):
    purchase_price: Price | None = None
    purchase_year: Year | None = None
    purchase_month: Month | None = None
    purchase_day: Day | None = None
    purchase_url: WebLink | None = None
    condition: Condition | None = None
    estimated_resale_price: Price | None = None
    actual_selling_price: Price | None = None
    estimated_repair_cost: Price | None = None
    sold_year: Year | None = None
    sold_month: Month | None = None
    sold_day: Day | None = None
    use_frequency: UseFrequency | None = None
    notes: Text | None = None
    part_number: PartNumber | None = None

    @field_validator("purchase_year")
    @classmethod
    def check_year(cls, value: int | None) -> int | None:
        if value is not None and value > date.today().year:
            raise ValueError("Purchase year cannot be in the future.")
        return value


class ItemCreate(ItemFields):
    name: Name
    category: CategoryName
    purpose: Purpose
    status: Status = Status.KEEP
    id: UUID | None = None
    tags: list[TagName] = Field(default_factory=list)

    @model_validator(mode="after")
    def check_dates(self):
        today = date.today()
        validate_purchase_date(self.purchase_year, self.purchase_month, self.purchase_day, today)
        validate_purchase_date(self.sold_year, self.sold_month, self.sold_day, today, label="sold")
        return self


class ItemUpdate(ItemFields):
    name: Name | None = None
    category: CategoryName | None = None
    purpose: Purpose | None = None
    status: Status | None = None
    tags: list[TagName] | None = None

    @model_validator(mode="after")
    def require_non_null(self):
        for field in self.model_fields_set.intersection(("name", "category", "purpose", "status", "tags")):
            if getattr(self, field) is None:
                raise ValueError(f"{field} cannot be blank.")
        return self


class MonthlyCost(BaseModel):
    amount: int
    approximate: bool


class ItemRead(ItemCreate):
    id: UUID
    created_at: str
    updated_at: str
    cover_id: UUID | None = None

    @computed_field
    @property
    def net_item_cost(self) -> int | None:
        if self.status != Status.SOLD:
            return self.purchase_price
        if self.purchase_price is None or self.actual_selling_price is None:
            return None
        return self.purchase_price - self.actual_selling_price

    @computed_field
    @property
    def cost_per_month(self) -> MonthlyCost | None:
        if self.status in HISTORICAL_STATUSES:
            return None
        result = calculate_monthly_cost(
            self.purchase_price, self.purchase_year, self.purchase_month, self.purchase_day, date.today(),
        )
        return MonthlyCost(amount=result[0], approximate=result[1]) if result is not None else None


class WishlistFields(Input):
    estimated_price: Price | None = None
    existing_alternative: Text | None = None
    reason_for_buying: Text | None = None
    product_url: WebLink | None = None


class WishlistCreate(WishlistFields):
    name: Name
    category: CategoryName
    purpose: Purpose
    decision: Decision = Decision.WAITING


class WishlistUpdate(WishlistFields):
    name: Name | None = None
    category: CategoryName | None = None
    purpose: Purpose | None = None
    decision: Decision | None = None

    @model_validator(mode="after")
    def require_non_null(self):
        for field in self.model_fields_set.intersection(("name", "category", "purpose", "decision")):
            if getattr(self, field) is None:
                raise ValueError(f"{field} cannot be blank.")
        return self


class WishlistRead(WishlistCreate):
    id: UUID
    date_added: date
    review_date: date
    inventory_item_id: UUID | None


class ConversionInput(Input):
    purchase_price: Price | None = None


class Spending(BaseModel):
    label: str
    total: int


class PurchaseTotals(BaseModel):
    total: int = 0
    items: int = 0
    missing_prices: int = 0



class GroupedSpending(PurchaseTotals):
    label: str


class YearSpending(PurchaseTotals):
    year: int | None


class MonthSpending(PurchaseTotals):
    month: str


class PlannedWishlist(BaseModel):
    items: int
    estimated_total: int | None


class MediaRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    kind: Literal["cover", "document"]
    filename: str
    media_type: str
    size: int
    created_at: str


class FinancialSummary(BaseModel):
    historical_purchase_cost: int | None
    actual_sale_proceeds: int | None
    net_spending: int | None
    missing_purchase_prices: int
    missing_selling_prices: int


class Dashboard(BaseModel):
    owned_items: int
    financial_summary: FinancialSummary
    known_purchase_cost: int
    spending_by_purpose: list[Spending]
    spending_by_category: list[Spending]
    spending_by_tag: list[GroupedSpending]
    spending_by_year: list[YearSpending]
    monthly_purchases: list[MonthSpending]
    purchase_history_by_category: list[GroupedSpending]
    planned_wishlist: PlannedWishlist
    recently_purchased: list[ItemRead]
    monthly_cost_items: list[ItemRead]
    missing_prices: int
    items_for_sale: int
    sale_items: list[ItemRead]
    estimated_resale_value: int
    missing_expected_sale_prices: int
    recently_added: list[ItemRead]
