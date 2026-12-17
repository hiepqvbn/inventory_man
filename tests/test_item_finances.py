import csv
import io
import sqlite3
from contextlib import closing
from datetime import date

import pytest
from fastapi.testclient import TestClient

from backend.main import create_app


def add(api, name, **fields):
    response = api.post("/api/items", json={"name": name, "category": "Other", "purpose": "Life", **fields})
    response.raise_for_status()
    return response.json()


@pytest.fixture
def api(tmp_path):
    with TestClient(create_app(database_path=tmp_path / "finances.sqlite3")) as client:
        yield client


def finances(api):
    return api.get("/api/dashboard").json()["financial_summary"]


def test_dashboard_net_spending_uses_only_known_actual_transactions(api):
    add(api, "Keep", purchase_price=400, actual_selling_price=10000)
    add(api, "Underused", status="Underused")
    add(api, "Listing", status="To sell", purchase_price=100, estimated_resale_price=800)
    add(api, "Free listing", status="To sell", purchase_price=0)
    add(api, "Repair", status="Needs repair", purchase_price=200, estimated_repair_cost=90000)
    donated = add(api, "Donated", status="Donated / discarded", purchase_price=300, actual_selling_price=50000)
    discarded = add(api, "Discarded", status="Discarded", purchase_price=500, actual_selling_price=50000)
    sold = add(api, "Sold at a profit", status="Sold", purchase_price=400, purchase_year=2024,
               purchase_month=2, actual_selling_price=2300, sold_year=2025)
    free_sale = add(api, "Unknown purchase price", status="Sold", actual_selling_price=0)
    unknown_sale = add(api, "Unknown sale price", status="Sold", purchase_price=100, estimated_resale_price=999)

    assert donated["status"] == "Donated" and donated["net_item_cost"] == 300
    assert discarded["status"] == "Discarded" and discarded["net_item_cost"] == 500
    assert sold["net_item_cost"] == -1900 and sold["purchase_price"] == 400
    assert free_sale["net_item_cost"] is None and unknown_sale["net_item_cost"] is None
    groups = api.get("/api/items", params=[("status", "Donated"), ("status", "Discarded")]).json()
    assert {item["id"] for item in groups} == {donated["id"], discarded["id"]}

    dashboard = api.get("/api/dashboard").json()
    assert dashboard["owned_items"] == 5
    assert dashboard["estimated_resale_value"] == 800
    assert dashboard["missing_expected_sale_prices"] == 1
    assert dashboard["financial_summary"] == {
        "historical_purchase_cost": 2000, "actual_sale_proceeds": 2300, "net_spending": -300,
        "missing_purchase_prices": 2, "missing_selling_prices": 1,
    }
    assert dashboard["spending_by_year"][0] == {"year": 2024, "total": 400, "items": 1, "missing_prices": 0}


def test_unknown_and_zero_financial_totals_are_distinct(api):
    assert finances(api) == {
        "historical_purchase_cost": 0, "actual_sale_proceeds": 0, "net_spending": 0,
        "missing_purchase_prices": 0, "missing_selling_prices": 0,
    }
    item = add(api, "Missing prices", status="Sold")
    assert finances(api) == {
        "historical_purchase_cost": None, "actual_sale_proceeds": None, "net_spending": None,
        "missing_purchase_prices": 1, "missing_selling_prices": 1,
    }
    path = "/api/items/" + item["id"]
    assert api.patch(path, json={"purchase_price": 0}).json()["net_item_cost"] is None
    assert finances(api)["historical_purchase_cost"] == 0
    assert finances(api)["net_spending"] is None
    assert api.patch(path, json={"actual_selling_price": 0}).json()["net_item_cost"] == 0
    assert finances(api)["actual_sale_proceeds"] == 0
    assert finances(api)["net_spending"] == 0


def test_sale_and_repair_estimates_survive_status_transitions(api):
    listing = add(api, "Lens", status="To sell", purchase_price=700, estimated_resale_price=450, estimated_repair_cost=120)
    path = "/api/items/" + listing["id"]
    sold = api.patch(path, json={"status": "Sold"}).json()
    assert sold["actual_selling_price"] is None
    assert sold["net_item_cost"] is None
    assert sold["estimated_resale_price"] == 450
    sold = api.patch(path, json={"actual_selling_price": 520, "sold_year": 2024, "sold_month": 2, "sold_day": 29}).json()
    assert sold["purchase_price"] == 700 and sold["net_item_cost"] == 180
    assert finances(api)["net_spending"] == 180

    repair = api.patch(path, json={"status": "Needs repair"}).json()
    assert repair["net_item_cost"] == 700
    assert repair["estimated_resale_price"] == 450 and repair["estimated_repair_cost"] == 120
    assert finances(api)["actual_sale_proceeds"] == 0
    assert api.patch(path, json={"status": "Donated"}).json()["net_item_cost"] == 700
    assert finances(api)["net_spending"] == 700
    resold = api.patch(path, json={"status": "Sold"}).json()
    assert resold["actual_selling_price"] == 520 and resold["sold_day"] == 29
    assert resold["net_item_cost"] == 180

    bad_dates = [{"sold_year": 2023}, {"sold_year": None, "sold_day": 2}, {"sold_year": date.today().year + 1}]
    for fields in bad_dates + [{"actual_selling_price": -1}, {"estimated_repair_cost": 1.5}]:
        assert api.patch(path, json=fields).status_code == 422
    assert api.get(path).json()["sold_day"] == 29
    partial = api.patch(path, json={"sold_month": None}).json()
    assert (partial["sold_year"], partial["sold_month"], partial["sold_day"]) == (2024, None, None)
    cleared = api.patch(path, json={"sold_year": None}).json()
    assert (cleared["sold_year"], cleared["sold_month"], cleared["sold_day"]) == (None, None, None)


def test_finance_migration_preserves_legacy_records_without_guessing_sales(tmp_path):
    path = tmp_path / "prior.sqlite3"
    with TestClient(create_app(database_path=path)) as original:
        sold = add(original, "Historical sale", status="Sold", purchase_price=1700, estimated_resale_price=800,
                   purchase_year=2021, purchase_month=5, tags=["Personal"])
        discarded = add(original, "Disposed", status="Discarded", purchase_price=100)
    with closing(sqlite3.connect(path)) as connection, connection:
        for column in ("actual_selling_price", "estimated_repair_cost", "sold_year", "sold_month", "sold_day"):
            connection.execute(f"ALTER TABLE items DROP COLUMN {column}")
    with TestClient(create_app(database_path=path)) as upgraded:
        assert upgraded.get("/api/items/" + sold["id"]).json() == sold
        assert upgraded.get("/api/items/" + discarded["id"]).json() == discarded
        assert finances(upgraded)["missing_selling_prices"] == 1


def test_csv_retains_sale_details_and_inactive_estimates(api):
    content = (
        "Item,Category,Purpose,Paid (JPY),Next action,Est. resale (JPY),Actual selling price (JPY),"
        "Estimated repair cost (JPY),Sold year,Sold month,Sold day\n"
        "One,Other,Life,100,Sold,1500,0,800,2024,2,29\n"
        "Two,Other,Life,300,Donated / discarded,400,,,,,\n"
    )
    preview = api.post("/api/csv/preview", json={"csv": content}).json()
    assert preview["counts"] == {"valid": 2, "invalid": 0, "duplicate": 0}
    response = api.post("/api/csv/import", json={"csv": content, "fingerprint": preview["fingerprint"], "confirm": True})
    assert response.json() == {"imported": 2, "skipped": 0}
    exported = api.get("/api/csv/export").text.lstrip("\ufeff")
    rows = {row["Item"]: row for row in csv.DictReader(io.StringIO(exported))}
    assert rows["One"]["Actual selling price (JPY)"] == "0"
    assert rows["One"]["Estimated repair cost (JPY)"] == "800"
    assert rows["One"]["Sold day"] == "29"
    assert rows["Two"]["Next action"] == "Donated" and rows["Two"]["Actual selling price (JPY)"] == ""
    assert finances(api)["actual_sale_proceeds"] == 0
    assert finances(api)["net_spending"] == 400
