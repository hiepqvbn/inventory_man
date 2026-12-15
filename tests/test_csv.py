import csv
import io

import pytest
from fastapi.testclient import TestClient

from backend.main import create_app


@pytest.fixture
def client(tmp_path):
    with TestClient(create_app(database_path=tmp_path / "csv-test.sqlite3")) as api:
        yield api


def preview(client, content):
    response = client.post("/api/csv/preview", json={"csv": content})
    response.raise_for_status()
    return response.json()


def commit(client, content, fingerprint, **extra):
    return client.post(
        "/api/csv/import",
        json={"csv": content, "fingerprint": fingerprint, "confirm": True, **extra},
    )


def read_export(client):
    response = client.get("/api/csv/export")
    response.raise_for_status()
    assert "attachment" in response.headers["content-disposition"]
    return list(csv.DictReader(io.StringIO(response.text.lstrip("\ufeff"))))


def test_preview_validates_and_import_preserves_blank_and_zero_prices(client):
    content = (
        "\ufeffItem,Category,Purpose,Paid (JPY),Purchase year,Condition,Est. resale (JPY),"
        "Notes,Use frequency,Next action\n"
        'Camera,photography,FUN,"￥12,345",2020,Good,JPY 5000,"First line\nSecond line",Monthly,Sell\n'
        "Unknown cost,Other,Life,,,,,,,\n"
        "Gift,Other,Life,0,,,,,,Donated\n"
        "Bad data,Absent category,Life,12.50,none,,,,,\n"
        " camera ,Photography,Fun,10000,,,,,,\n"
    )
    result = preview(client, content)
    assert result["counts"] == {"valid": 3, "invalid": 1, "duplicate": 1}
    assert result["rows"][0]["item"]["purchase_price"] == 12345
    assert result["rows"][0]["item"]["estimated_resale_price"] == 5000
    assert result["rows"][1]["row"] == 4
    assert result["rows"][1]["item"]["purchase_price"] is None
    assert result["rows"][2]["item"]["purchase_price"] == 0
    assert "Category" in " ".join(result["rows"][3]["errors"])
    assert "Paid (JPY)" in " ".join(result["rows"][3]["errors"])
    assert "Purchase year" in " ".join(result["rows"][3]["errors"])
    assert read_export(client) == []
    assert commit(client, content, result["fingerprint"], confirm=False).status_code == 422
    assert read_export(client) == []

    assert commit(client, content, result["fingerprint"]).json() == {"imported": 3, "skipped": 2}
    rows = {row["Item"]: row for row in read_export(client)}
    assert set(rows) == {"Camera", "Unknown cost", "Gift"}
    assert rows["Camera"]["Notes"] == "First line\nSecond line"
    assert rows["Camera"]["Paid (JPY)"] == "12345"
    assert rows["Camera"]["Next action"] == "To sell"
    assert rows["Unknown cost"]["Paid (JPY)"] == ""
    assert rows["Gift"]["Paid (JPY)"] == "0"
    assert rows["Gift"]["Next action"] == "Donated"
    assert commit(client, content, result["fingerprint"]).status_code == 409


def test_import_statuses_accepts_legacy_and_current_labels(client):
    content = (
        "Item,Category,Purpose,Next action\n"
        "Book,Other,Growth,USE   MORE\n"
        "Lamp,Other,Life,repair\n"
        "Chair,Furniture,Life,to sell\n"
        "Mug,Home & kitchen,Life,Discarded\n"
    )
    result = preview(client, content)
    expected = {"Book": "Underused", "Lamp": "Needs repair", "Chair": "To sell", "Mug": "Discarded"}
    assert {row["name"]: row["item"]["status"] for row in result["rows"]} == expected
    assert commit(client, content, result["fingerprint"]).json() == {"imported": 4, "skipped": 0}
    assert {row["Item"]: row["Next action"] for row in read_export(client)} == expected


def test_rechecks_duplicates_after_preview_and_supports_explicit_inclusion(client):
    content = "Item,Category,Purpose\nBook,Other,Growth\n"
    first = preview(client, content)
    client.post("/api/items", json={"name": "Book", "category": "Other", "purpose": "Growth"}).raise_for_status()
    assert commit(client, content, first["fingerprint"]).status_code == 409
    duplicate = preview(client, content)
    assert duplicate["counts"]["duplicate"] == 1
    assert commit(client, content, duplicate["fingerprint"]).json() == {"imported": 0, "skipped": 1}
    assert commit(client, content, duplicate["fingerprint"], include_duplicates=[3]).status_code == 422
    assert commit(client, content, duplicate["fingerprint"], include_duplicates=[2]).json() == {
        "imported": 1, "skipped": 0,
    }
    assert commit(client, content, duplicate["fingerprint"], include_duplicates=[2]).status_code == 409
    assert [row["Item"] for row in read_export(client)] == ["Book", "Book"]


@pytest.mark.parametrize("content", [
    "Item,Category\nLamp,Other\n",
    "Item,Item,Category,Purpose\nLamp,Lamp,Other,Life\n",
    'Item,Category,Purpose\n"Lamp,Other,Life',
])
def test_rejects_unreadable_csv(client, content):
    assert client.post("/api/csv/preview", json={"csv": content}).status_code == 422
    assert read_export(client) == []
