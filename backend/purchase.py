from datetime import date
from math import floor

DAYS_PER_MONTH = 365.2425 / 12


def validate_purchase_date(
    year: int | None, month: int | None, day: int | None, today: date, *, label: str = "purchase",
) -> None:
    if year is None:
        if month is not None or day is not None:
            raise ValueError(f"Enter a {label} year first.")
        return
    if month is None and day is not None:
        raise ValueError(f"Enter a {label} month before the day.")
    try:
        earliest = date(year, month or 1, day or 1)
    except ValueError as exc:
        raise ValueError(f"Choose a valid {label} date.") from exc
    if earliest > today:
        raise ValueError(f"The {label} date cannot be in the future.")


def calculate_monthly_cost(
    price: int | None, year: int | None, month: int | None, day: int | None, today: date,
) -> tuple[int, bool] | None:
    if price is None:
        return None
    if price == 0:
        return 0, False
    if year is None:
        return None
    if day is not None and month is not None:
        start = date(year, month, day)
    elif month is not None and (year, month) <= (today.year, today.month):
        start = min(date(year, month, 15), today)
    elif month is None and year < today.year:
        start = date(year, 7, 1)
    else:
        return None
    months = max(1, (today - start).days / DAYS_PER_MONTH)
    return floor(price / months + 0.5), day is None
