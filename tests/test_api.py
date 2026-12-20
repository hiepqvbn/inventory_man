from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
from datetime import date, timedelta
from sqlite3 import connect
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient

from backend.database import database_path
from backend.main import create_app

ITEM = {"name": "Camera", "category": "Photography", "purpose": "Fun"}


@pytest.fixture
def client(tmp_path):
    with TestClient(create_app(database_path=tmp_path / "api-test.sqlite3")) as api:
        yield api


def add(client, **fields):
    response = client.post("/api/items", json={**ITEM, **fields})
    assert response.status_code == 201, response.text
    return response.json()


def test_database_path_preserves_default_and_allows_overrides(tmp_path, monkeypatch):
    monkeypatch.setattr("backend.database.Path.home", lambda: tmp_path)
    monkeypatch.delenv("INVENTORY_DB_PATH", raising=False)
    monkeypatch.delenv("INVENTORY_DATA_DIR", raising=False)

    assert database_path() == tmp_path / "Library" / "Application Support" / "Inventory" / "inventory.sqlite3"

    monkeypatch.setenv("INVENTORY_DATA_DIR", str(tmp_path / "instance"))
    assert database_path() == tmp_path / "instance" / "inventory.sqlite3"

    monkeypatch.setenv("INVENTORY_DB_PATH", str(tmp_path / "custom.sqlite3"))
    assert database_path() == tmp_path / "custom.sqlite3"


def test_health_reports_database_readiness_without_details(client):
    response = client.get("/api/health")
    assert response.status_code == 200
    assert response.json() == {"status": "ok"}
    assert response.headers["cache-control"] == "no-store"

    with closing(connect(client.app.state.database_path)) as db, db:
        db.execute("DROP TABLE categories")

    response = client.get("/api/health")
    assert response.status_code == 503
    assert response.json() == {"detail": "Inventory is unavailable."}
    assert response.headers["cache-control"] == "no-store"


def test_item_crud_filters_and_safe_retry(client):
    assert client.get("/api/items").json() == []
    identifier = str(uuid4())
    first = add(client, id=identifier, name="Camera 100%")
    assert first["id"] == identifier
    assert first["purchase_price"] is None
    assert first["status"] == "Keep"
    assert add(client, id=identifier, name="Camera 100%") == first
    add(client, name="Lens", purchase_price=0, purchase_year=2020)
    path = "/api/items/" + identifier
    changed = client.patch(path, json={"status": "To sell", "purchase_price": 8000, "purchase_year": 2024})
    assert changed.status_code == 200, changed.text
    assert changed.json()["updated_at"] > first["updated_at"]
    assert client.get(path).json()["status"] == "To sell"
    for sort in ("price", "year", "name"):
        assert client.get("/api/items", params={"sort": sort}).json()[0]["id"] == identifier
    filters = {"q": "100%", "category": "Photography", "purpose": "Fun", "status": "To sell"}
    assert [row["id"] for row in client.get("/api/items", params=filters).json()] == [identifier]
    assert client.get("/api/items", params={"q": "100_"}).json() == []
    assert client.patch(path, json={"purchase_price": None}).json()["purchase_price"] is None
    assert client.delete(path).status_code == 204
    assert client.get(path).status_code == 404


def test_status_migration_preserves_existing_records(tmp_path):
    path = tmp_path / "legacy-statuses.sqlite3"
    renamed = {"Use more": "Underused", "Repair": "Needs repair", "Sell": "To sell"}
    with TestClient(create_app(database_path=path)) as client:
        items = {legacy: add(client, name=legacy, status=status) for legacy, status in renamed.items()}
        kept = add(client, name="Kept")

    with closing(connect(path)) as db, db:
        db.executemany("UPDATE items SET status = ? WHERE id = ?", [
            (legacy, item["id"]) for legacy, item in items.items()
        ])

    for _ in range(2):
        with TestClient(create_app(database_path=path)) as client:
            assert client.get("/api/items/" + kept["id"]).json() == kept
            for legacy, item in items.items():
                assert client.get("/api/items/" + item["id"]).json() == item
                assert client.get("/api/items", params={"status": legacy}).json() == [item]
        with closing(connect(path)) as db:
            assert dict(db.execute("SELECT name, status FROM items")) == {**renamed, "Kept": "Keep"}


@pytest.mark.parametrize("fields", [
    {"name": " "}, {"category": "Unknown category"}, {"purpose": "Hobby"},
    {"purchase_price": -1}, {"purchase_price": 1.5}, {"purchase_price": "10"},
    {"purchase_year": 9999}, {"status": "Unknown"},
])
def test_rejects_invalid_item_input(client, fields):
    response = client.post("/api/items", json={**ITEM, **fields})
    assert response.status_code == 422
    assert client.get("/api/items").json() == []


def test_dashboard_excludes_history_and_counts_only_unknown_prices(client):
    add(client, name="Desk", purchase_price=1200, purpose="Work", category="Furniture")
    add(client, name="Gift", purchase_price=None)
    add(client, name="Spare", purchase_price=0, status="To sell", estimated_resale_price=700)
    add(client, name="Old camera", purchase_price=10000, status="Sold")
    add(client, name="Old lens", purchase_price=5000, status="Donated")
    data = client.get("/api/dashboard")
    assert data.headers["cache-control"] == "no-store"
    metrics = data.json()
    assert metrics["owned_items"] == 3
    assert metrics["known_purchase_cost"] == 1200
    assert metrics["missing_prices"] == 1
    assert metrics["items_for_sale"] == 1
    assert [item["name"] for item in metrics["sale_items"]] == ["Spare"]
    assert metrics["estimated_resale_value"] == 700
    assert {row["label"]: row["total"] for row in metrics["spending_by_purpose"]}["Work"] == 1200
    assert metrics["spending_by_category"][0] == {"label": "Furniture", "total": 1200}
    assert {row["name"] for row in metrics["recently_added"]} == {"Desk", "Gift", "Spare"}
    assert len(client.get("/api/items").json()) == 5


def test_wishlist_conversion_is_atomic_and_preserves_review_history(client):
    response = client.post("/api/wishlist", json={**ITEM, "estimated_price": 18000})
    assert response.status_code == 201, response.text
    wish = response.json()
    assert date.fromisoformat(wish["review_date"]) - date.fromisoformat(wish["date_added"]) == timedelta(days=30)
    path = "/api/wishlist/" + wish["id"]
    assert client.post(path + "/convert").status_code == 409
    assert client.patch(path, json={"decision": "Purchased"}).status_code == 200
    with ThreadPoolExecutor(max_workers=2) as executor:
        results = list(executor.map(lambda _: client.post(path + "/convert", json={"purchase_price": 17500}), range(2)))
    assert all(result.status_code == 200 for result in results)
    converted = results[0].json()
    assert results[1].json()["id"] == converted["id"]
    assert converted["purchase_price"] == 17500
    assert client.get(path).json()["inventory_item_id"] == converted["id"]
    assert len(client.get("/api/items").json()) == 1
    assert client.delete("/api/items/" + converted["id"]).status_code == 204
    assert client.post(path + "/convert").status_code == 409
    assert client.delete(path).status_code == 204


def test_category_rename_cascades_and_can_delete_only_unused_categories(client):
    assert len(client.get("/api/categories").json()) == 11
    assert client.post("/api/categories", json={"name": "Art / craft"}).status_code == 201
    item = add(client, category="Art / craft")
    wish = client.post("/api/wishlist", json={**ITEM, "category": "Art / craft"}).json()
    assert client.delete("/api/categories/Art%20%2F%20craft").status_code == 409
    assert client.patch("/api/categories/Art%20%2F%20craft", json={"name": "Studio"}).status_code == 200
    assert client.get("/api/items/" + item["id"]).json()["category"] == "Studio"
    assert client.get("/api/wishlist/" + wish["id"]).json()["category"] == "Studio"
    assert client.post("/api/categories", json={"name": "studio"}).status_code == 409
    assert client.patch("/api/items/" + item["id"], json={"name": None}).status_code == 422
    assert client.delete("/api/categories/Computing").status_code == 204
