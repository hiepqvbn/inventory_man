import csv
import io
import json
import sqlite3

import pytest
from fastapi.testclient import TestClient

from backend.main import create_app


@pytest.fixture
def api(tmp_path):
    with TestClient(create_app(database_path=tmp_path / "metadata.sqlite3")) as client:
        yield client


def add(api, name, **fields):
    response = api.post("/api/items", json={
        "name": name, "category": "Gaming", "purpose": "Fun", **fields,
    })
    assert response.status_code == 201, response.text
    return response.json()


def test_tags_part_number_and_overlapping_spending(api):
    console = add(api, "Console", part_number="001-HD/L", purchase_price=20000,
                  tags=["Nintendo", "Travel", "  nintendo  "])
    add(api, "Cable", category="Computing", purpose="Work", tags=["nintendo"], purchase_price=0)
    add(api, "Gift", tags=["Nintendo"])
    add(api, "Old console", tags=["Nintendo"], purchase_price=80000, status="Sold")
    add(api, "Old cable", category="Computing", tags=["Travel"], purchase_price=1000, status="Donated")

    assert set(console["tags"]) == {"Nintendo", "Travel"}
    assert set(api.get("/api/tags").json()) == {"Nintendo", "Travel"}
    by_number = api.get("/api/items", params={"q": "001-hd/l"}).json()
    assert [item["id"] for item in by_number] == [console["id"]]
    tagged = api.get("/api/items", params={"tag": "NINTENDO", "status": "Keep"}).json()
    assert {item["name"] for item in tagged} == {"Cable", "Console", "Gift"}

    home = api.get("/api/dashboard").json()
    assert home["known_purchase_cost"] == 20000
    assert {metric["label"]: metric for metric in home["spending_by_tag"]} == {
        "Nintendo": {"label": "Nintendo", "total": 20000, "items": 3, "missing_prices": 1},
        "Travel": {"label": "Travel", "total": 20000, "items": 1, "missing_prices": 0},
    }
    path = "/api/items/" + console["id"]
    assert set(api.patch(path, json={"part_number": None}).json()["tags"]) == {"Nintendo", "Travel"}
    assert api.patch(path, json={"tags": []}).json()["tags"] == []


def test_legacy_database_migrates_without_changing_existing_records(tmp_path):
    path = tmp_path / "legacy.sqlite3"
    with TestClient(create_app(database_path=path)) as original:
        item = add(original, "Existing item")
        wishlist = original.post("/api/wishlist", json={
            "name": "Existing wish", "category": "Other", "purpose": "Life",
        })
        assert wishlist.status_code == 201, wishlist.text
        original_wish = wishlist.json()

    # Represent the prior schema in this isolated fixture.
    with sqlite3.connect(path) as database:
        database.execute("DROP TABLE item_tags")
        database.execute("DROP TABLE tags")
        database.execute("DROP TABLE item_media")
        database.execute("ALTER TABLE items DROP COLUMN part_number")

    for _ in range(2):
        with TestClient(create_app(database_path=path)) as upgraded:
            assert upgraded.get("/api/items").json() == [item]
            assert upgraded.get("/api/wishlist").json() == [original_wish]
            assert upgraded.get("/api/tags").json() == []


def import_csv(api, content):
    preview = api.post("/api/csv/preview", json={"csv": content})
    assert preview.status_code == 200, preview.text
    result = preview.json()
    assert result["counts"] == {"valid": 2, "invalid": 0, "duplicate": 0}
    response = api.post("/api/csv/import", json={
        "csv": content, "fingerprint": result["fingerprint"], "confirm": True,
    })
    assert response.status_code == 200, response.text
    assert response.json() == {"imported": 2, "skipped": 0}


def test_csv_roundtrip_preserves_tags_and_part_numbers(api, tmp_path):
    source = io.StringIO(newline="")
    writer = csv.writer(source)
    writer.writerow(["Item", "Category", "Purpose", "Paid (JPY)", "Part number", "Tags"])
    writer.writerow(["Camera", "Photography", "Fun", "", "000-ABC/21",
                     json.dumps(["Desk, living", "Archive; label", "Trip"])])
    writer.writerow(["Charger", "Computing", "Work", 0, "A-004", "Trip; Office"])
    import_csv(api, source.getvalue())

    exported = api.get("/api/csv/export")
    assert exported.status_code == 200, exported.text
    with TestClient(create_app(database_path=tmp_path / "roundtrip.sqlite3")) as restored:
        import_csv(restored, exported.text)
        items = {item["name"]: item for item in restored.get("/api/items").json()}
    assert items["Camera"]["part_number"] == "000-ABC/21"
    assert set(items["Camera"]["tags"]) == {"Desk, living", "Archive; label", "Trip"}
    assert items["Camera"]["purchase_price"] is None
    assert items["Charger"]["part_number"] == "A-004"
    assert set(items["Charger"]["tags"]) == {"Trip", "Office"}
    assert items["Charger"]["purchase_price"] == 0
