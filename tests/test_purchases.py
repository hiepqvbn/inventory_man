import csv
import io
import sqlite3
from contextlib import closing
from datetime import date

import pytest
from fastapi.testclient import TestClient

from backend.main import create_app
from backend.purchase import calculate_monthly_cost

ITEM = {"name": "Phone", "category": "Mobile & tablets", "purpose": "Life"}


@pytest.fixture
def api(tmp_path):
    with TestClient(create_app(database_path=tmp_path / "purchases.sqlite3")) as client:
        yield client


def add(api, **fields):
    response = api.post("/api/items", json={**ITEM, **fields})
    assert response.status_code == 201, response.text
    return response.json()


def test_monthly_cost_uses_price_and_elapsed_time():
    today = date(2026, 5, 20)
    assert calculate_monthly_cost(100_000, 2021, 5, 20, today) == (1667, False)
    assert calculate_monthly_cost(100_000, 2021, 5, None, today)[1] is True
    assert calculate_monthly_cost(100_000, 2021, None, None, today)[1] is True
    assert calculate_monthly_cost(100_000, 2026, None, None, today) is None
    assert calculate_monthly_cost(100_000, 2026, 5, None, today) == (100_000, True)
    assert calculate_monthly_cost(100_000, 2026, 5, 20, today) == (100_000, False)
    assert calculate_monthly_cost(0, 2021, None, None, today) == (0, False)
    assert calculate_monthly_cost(0, None, None, None, today) == (0, False)
    assert calculate_monthly_cost(None, 2021, 5, 20, today) is None


def test_partial_dates_validate_and_preserve_precision(api):
    phone = add(api, purchase_year=2024, purchase_month=2, purchase_day=29, purchase_price=100_000)
    assert phone["purchase_day"] == 29
    assert phone["cost_per_month"]["approximate"] is False
    path = "/api/items/" + phone["id"]
    bad = api.patch(path, json={"purchase_year": 2023})
    assert bad.status_code == 422
    assert api.get(path).json()["purchase_day"] == 29

    month_only = api.patch(path, json={"purchase_day": None}).json()
    assert month_only["purchase_month"] == 2 and month_only["purchase_day"] is None
    assert month_only["cost_per_month"]["approximate"] is True
    year_only = api.patch(path, json={"purchase_month": None}).json()
    assert year_only["purchase_year"] == 2024 and year_only["purchase_month"] is None
    cleared = api.patch(path, json={"purchase_year": None}).json()
    assert cleared["purchase_year"] is None and cleared["cost_per_month"] is None
    for bad_date in (
        {"purchase_month": 3},
        {"purchase_year": 2024, "purchase_day": 12},
        {"purchase_year": 2023, "purchase_month": 2, "purchase_day": 29},
        {"purchase_year": date.today().year + 1, "purchase_month": 1},
    ):
        assert api.post("/api/items", json={**ITEM, **bad_date}).status_code == 422


def test_yearly_history_and_filters_include_archived_purchases(api):
    first = add(api, name="Current", purchase_year=2024, purchase_month=1, purchase_price=600)
    old = add(api, name="Sold", purchase_year=2024, purchase_price=400, status="Sold")
    add(api, name="Donated", purchase_year=2023, purchase_price=300, status="Donated")
    add(api, name="Unknown price", purchase_year=2024)
    add(api, name="Unknown year", purchase_price=50)
    add(api, name="Free", purchase_year=2022, purchase_price=0)
    assert old["cost_per_month"] is None

    home = api.get("/api/dashboard").json()
    assert home["known_purchase_cost"] == 650
    assert home["spending_by_year"] == [
        {"year": 2024, "total": 1000, "items": 3, "missing_prices": 1},
        {"year": 2023, "total": 300, "items": 1, "missing_prices": 0},
        {"year": 2022, "total": 0, "items": 1, "missing_prices": 0},
        {"year": None, "total": 50, "items": 1, "missing_prices": 0},
    ]
    assert [item["name"] for item in home["monthly_cost_items"]] == ["Free", "Current"]
    by_year = api.get("/api/items", params={"year": 2024, "sort": "year"}).json()
    assert by_year[0]["id"] == first["id"]
    assert {item["name"] for item in by_year} == {"Current", "Sold", "Unknown price"}
    assert [item["name"] for item in api.get("/api/items", params={"year": "unknown"}).json()] == ["Unknown year"]


def test_links_validate_and_carry_over_once_on_conversion(api):
    for url in ("javascript:alert(1)", "example.com", "https://user:secret@example.com/path"):
        assert api.post("/api/items", json={**ITEM, "purchase_url": url}).status_code == 422
        assert api.post("/api/wishlist", json={**ITEM, "product_url": url}).status_code == 422
    url = "https://example.com/phone?color=blue"
    wish_response = api.post("/api/wishlist", json={**ITEM, "product_url": url, "decision": "Purchased"})
    assert wish_response.status_code == 201, wish_response.text
    wish = wish_response.json()
    assert wish["product_url"] == url
    conversion = "/api/wishlist/" + wish["id"] + "/convert"
    owned = api.post(conversion).json()
    assert owned["purchase_url"] == url
    actual = "https://example.org/order"
    assert api.patch("/api/items/" + owned["id"], json={"purchase_url": actual}).json()["purchase_url"] == actual
    assert api.post(conversion).json()["purchase_url"] == actual


def test_csv_round_trips_purchase_precision_and_reports_bad_dates(api):
    header = "Item,Category,Purpose,Purchase year,Purchase month,Purchase day,Purchase link\n"
    content = header + (
        "Phone,Mobile & tablets,Life,2021,5,20,https://example.com/phone\n"
        "Case,Mobile & tablets,Life,2021,5,,\n"
        "Cable,Mobile & tablets,Life,2021,,,\n"
        "Invalid calendar date,Other,Life,2021,2,30,\n"
    )
    preview = api.post("/api/csv/preview", json={"csv": content})
    assert preview.status_code == 200, preview.text
    result = preview.json()
    assert result["counts"] == {"valid": 3, "invalid": 1, "duplicate": 0}
    assert "Choose a valid purchase date" in result["rows"][-1]["errors"][0]
    response = api.post("/api/csv/import", json={"csv": content, "fingerprint": result["fingerprint"], "confirm": True})
    assert response.json() == {"imported": 3, "skipped": 1}
    records = {row["Item"]: row for row in csv.DictReader(io.StringIO(api.get("/api/csv/export").text.lstrip("\ufeff")))}
    assert records["Phone"]["Purchase link"] == "https://example.com/phone"
    assert records["Phone"]["Purchase day"] == "20"
    assert records["Case"]["Purchase month"] == "5" and records["Case"]["Purchase day"] == ""
    assert records["Cable"]["Purchase year"] == "2021" and records["Cable"]["Purchase month"] == ""


def test_migration_preserves_year_only_and_existing_wishes(tmp_path):
    path = tmp_path / "prior.sqlite3"
    with TestClient(create_app(database_path=path)) as original:
        item = add(original, purchase_year=2021, purchase_price=1000)
        wish = original.post("/api/wishlist", json=ITEM).json()
    with closing(sqlite3.connect(path)) as db, db:
        for column in ("purchase_month", "purchase_day", "purchase_url"):
            db.execute(f"ALTER TABLE items DROP COLUMN {column}")
        db.execute("ALTER TABLE wishlist DROP COLUMN product_url")

    with TestClient(create_app(database_path=path)) as upgraded:
        assert upgraded.get("/api/items").json() == [item]
        assert upgraded.get("/api/wishlist").json() == [wish]
