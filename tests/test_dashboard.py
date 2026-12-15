from datetime import date

import pytest
from fastapi.testclient import TestClient

from backend.main import create_app


class JanuaryDate(date):
    @classmethod
    def today(cls):
        return cls(2025, 1, 15)


@pytest.fixture
def api(monkeypatch, tmp_path):
    monkeypatch.setattr("backend.services.date", JanuaryDate)
    monkeypatch.setattr("backend.schemas.date", JanuaryDate)
    with TestClient(create_app(database_path=tmp_path / "dashboard.sqlite3")) as client:
        yield client


def add(api, path, name, **fields):
    response = api.post(path, json={"name": name, "purpose": "Life", "category": "Mobile & tablets", **fields})
    assert response.status_code == 201, response.text
    return response.json()


def test_six_months_and_empty_dashboard(api):
    home = api.get("/api/dashboard").json()
    assert home["monthly_purchases"] == [
        {"month": month, "total": 0, "items": 0, "missing_prices": 0}
        for month in ("2024-08", "2024-09", "2024-10", "2024-11", "2024-12", "2025-01")
    ]
    assert home["purchase_history_by_category"] == []
    assert home["recently_purchased"] == []
    assert home["planned_wishlist"] == {"items": 0, "estimated_total": None}


def test_spending_uses_date_precision_and_keeps_purchase_history(api):
    items = "/api/items"
    add(api, items, "New month only", purchase_year=2025, purchase_month=1, purchase_price=200, status="Donated")
    add(api, items, "Sold", purchase_year=2025, purchase_month=1, purchase_day=9, purchase_price=300, status="Sold")
    add(api, items, "Price unknown", category="Computing", purchase_year=2025, purchase_month=1, purchase_day=12)
    add(api, items, "Free", category="Other", purchase_year=2025, purchase_month=1, purchase_day=15, purchase_price=0)
    add(api, items, "December", category="Gaming", purchase_year=2024, purchase_month=12, purchase_price=400)
    add(api, items, "Before the chart", purchase_year=2024, purchase_month=7, purchase_price=500)
    add(api, items, "Year only", purchase_year=2025, purchase_price=800)
    add(api, items, "Date unknown", purchase_price=100)

    home = api.get("/api/dashboard").json()
    assert home["owned_items"] == 6
    assert home["known_purchase_cost"] == 1800
    assert home["monthly_purchases"][-2:] == [
        {"month": "2024-12", "total": 400, "items": 1, "missing_prices": 0},
        {"month": "2025-01", "total": 500, "items": 4, "missing_prices": 1},
    ]
    assert sum(month["items"] for month in home["monthly_purchases"]) == 5
    assert home["purchase_history_by_category"] == [
        {"label": "Mobile & tablets", "total": 1900, "items": 5, "missing_prices": 0},
        {"label": "Gaming", "total": 400, "items": 1, "missing_prices": 0},
        {"label": "Computing", "total": 0, "items": 1, "missing_prices": 1},
        {"label": "Other", "total": 0, "items": 1, "missing_prices": 0},
    ]
    assert [item["name"] for item in home["recently_purchased"]] == ["Free", "Price unknown", "Sold"]


@pytest.mark.parametrize("historical_status", ["Sold", "Discarded"])
def test_edit_and_sale_update_ownership_without_erasing_spending(api, historical_status):
    item = add(api, "/api/items", "Camera", purchase_year=2025, purchase_month=1, purchase_price=4000)
    assert item["cost_per_month"] == {"amount": 4000, "approximate": True}
    path = "/api/items/" + item["id"]
    listed = api.patch(path, json={"name": "Lens", "status": "To sell", "estimated_resale_price": 1350})
    assert listed.status_code == 200
    assert [item["name"] for item in api.get("/api/items", params={"status": "To sell"}).json()] == ["Lens"]
    home = api.get("/api/dashboard").json()
    assert (home["owned_items"], home["items_for_sale"]) == (1, 1)
    assert home["estimated_resale_value"] == 1350
    assert home["monthly_purchases"][-1]["total"] == 4000

    historical = api.patch(path, json={"status": historical_status})
    assert historical.status_code == 200
    assert historical.json()["cost_per_month"] is None
    assert api.get("/api/items", params={"status": historical_status}).json() == [historical.json()]
    home = api.get("/api/dashboard").json()
    assert (home["owned_items"], home["known_purchase_cost"], home["items_for_sale"]) == (0, 0, 0)
    assert home["monthly_purchases"][-1]["total"] == home["purchase_history_by_category"][0]["total"] == 4000
    assert home["recently_purchased"][0]["name"] == "Lens"
    assert home["monthly_cost_items"] == []


def test_wishlist_totals_only_planned_decisions_and_known_estimates(api):
    wishlist = "/api/wishlist"
    add(api, wishlist, "Already bought", decision="Purchased", estimated_price=100)
    add(api, wishlist, "Passed", decision="Skipped", estimated_price=200)
    add(api, wishlist, "Waiting")
    assert api.get("/api/dashboard").json()["planned_wishlist"] == {"items": 1, "estimated_total": None}

    add(api, wishlist, "Approved free", decision="Approved", estimated_price=0)
    assert api.get("/api/dashboard").json()["planned_wishlist"] == {"items": 2, "estimated_total": 0}
    add(api, wishlist, "Waiting with price", estimated_price=1500)
    assert api.get("/api/dashboard").json()["planned_wishlist"] == {"items": 3, "estimated_total": 1500}
