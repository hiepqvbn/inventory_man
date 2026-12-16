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


def test_tag_intersection_combines_search_and_existing_filters(api):
    handheld = add(api, "Handheld", part_number="MODEL-X", tags=[" Travel ", "NINTENDO", "Nintendo"])
    add(api, "Home console", part_number="MODEL-X", tags=["Nintendo"])
    add(api, "Cartridge", tags=["Travel", "Nintendo"])
    add(api, "Old console", part_number="MODEL-X", tags=["Travel", "Nintendo"], status="Sold")
    add(api, "Unrelated", part_number="MODEL-X", category="Computing", purpose="Work", tags=["Travel", "Nintendo"])
    query = [("tag", "nintendo"), ("tag", " travel "), ("tag", "ＮＩＮＴＥＮＤＯ"),
             ("q", "model-x"), ("category", "Gaming"), ("purpose", "Fun"), ("status", "Keep")]
    matched = api.get("/api/items", params=query).json()
    assert [item["id"] for item in matched] == [handheld["id"]]
    assert api.get("/api/items", params=query + [("tag", "unused")]).json() == []
    assert api.get("/api/tags/catalog").json() == [
        {"name": "NINTENDO", "pinned": False, "item_count": 5, "owned_count": 4},
        {"name": "Travel", "pinned": False, "item_count": 4, "owned_count": 3},
    ]


def test_tag_management_preserves_items_and_deduplicates_associations(api):
    first = add(api, "Watch", tags=["Apple", "apple inc.", " Watch  collector "], purchase_price=0)
    second = add(api, "Phone", tags=["apple inc."], status="Discarded")
    path = "/api/items/" + first["id"]
    assert api.patch("/api/tags", params={"name": "apple inc."}, json={"pinned": True}).status_code == 204
    assert api.patch("/api/tags", params={"name": "apple inc."}, json={"name": " apple  "}).status_code == 409
    assert api.patch("/api/tags", params={"name": "watch collector"}, json={"name": "  Watch / Gear  "}).status_code == 204
    assert api.patch("/api/tags", params={"name": "Watch / Gear"}, json={"name": "WATCH / GEAR"}).status_code == 204
    assert api.post("/api/tags/merge", json={"source": "apple", "target": "APPLE"}).status_code == 422
    assert api.post("/api/tags/merge", json={"source": "apple inc.", "target": "Apple"}).status_code == 204
    assert api.get(path).json() == {**first, "tags": ["Apple", "WATCH / GEAR"]}
    assert api.get("/api/items/" + second["id"]).json() == {**second, "tags": ["Apple"]}
    assert api.get("/api/tags/catalog").json() == [
        {"name": "Apple", "pinned": True, "item_count": 2, "owned_count": 1},
        {"name": "WATCH / GEAR", "pinned": False, "item_count": 1, "owned_count": 1},
    ]

    assert api.patch("/api/tags", params={"name": "Apple"}, json={"pinned": False}).status_code == 204
    assert api.patch(path, json={"tags": ["Apple"]}).status_code == 200
    assert api.get("/api/tags/catalog").json()[1] == {
        "name": "WATCH / GEAR", "pinned": False, "item_count": 0, "owned_count": 0,
    }
    assert api.delete("/api/tags", params={"name": "Apple"}).status_code == 204
    assert api.get(path).json()["tags"] == []
    assert api.get("/api/items/" + second["id"]).json()["tags"] == []
    assert api.get("/api/tags").json() == []
    assert api.get("/api/tags/catalog").json()[0]["name"] == "WATCH / GEAR"
    assert len(api.get("/api/items").json()) == 2


def test_large_tag_sets_and_whitespace_validation(api):
    labels = [f"Tag {index:03}" for index in range(200)]
    item = add(api, "Tagged item", tags=labels + ["Straße", " STRASSE ", " Ｔａｇ  ０００ "])
    assert item["tags"] == ["Straße", *labels]
    assert len(api.get("/api/tags/catalog").json()) == 201
    assert len(api.get("/api/items", params=[("tag", tag) for tag in labels]).json()) == 1
    path = "/api/items/" + item["id"]
    updated = api.patch(path, json={"tags": ["new tag", *labels]})
    assert updated.status_code == 200, updated.text
    assert len(updated.json()["tags"]) == 201
    assert api.patch(path, json={"tags": ["\u3000\u00a0"]}).status_code == 422


def test_existing_tag_table_migrates_pins_without_losing_associations(tmp_path):
    path = tmp_path / "legacy-tags.sqlite3"
    with TestClient(create_app(database_path=path)) as original:
        item = add(original, "Raspberry Pi", tags=["Robotics"])

    with sqlite3.connect(path) as database:
        database.execute("ALTER TABLE tags DROP COLUMN pinned")

    with TestClient(create_app(database_path=path)) as upgraded:
        assert upgraded.get("/api/tags/catalog").json() == [
            {"name": "Robotics", "pinned": False, "item_count": 1, "owned_count": 1},
        ]
        assert upgraded.get("/api/items").json() == [item]
        assert upgraded.patch("/api/tags", params={"name": "Robotics"}, json={"pinned": True}).status_code == 204

    with TestClient(create_app(database_path=path)) as reopened:
        assert reopened.get("/api/tags/catalog").json()[0]["pinned"] is True
        assert reopened.get("/api/items").json() == [item]
