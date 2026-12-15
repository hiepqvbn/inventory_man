from io import BytesIO

from fastapi.testclient import TestClient
from PIL import Image
from pillow_heif import from_pillow

from backend.main import create_app
from backend.media import MAX_UPLOAD_BYTES


def add_item(api, name):
    response = api.post("/api/items", json={"name": name, "category": "Gaming", "purpose": "Fun"})
    assert response.status_code == 201, response.text
    return "/api/items/" + response.json()["id"]


def put_photo(api, path, name, contents):
    return api.put(path + "/cover", params={"filename": name}, content=contents)


def test_cover_resizes_preserves_orientation_and_strips_metadata(tmp_path):
    exif = Image.Exif()
    exif[270] = "Internal description"
    exif[274] = 6
    jpg = BytesIO()
    Image.new("RGB", (1200, 600), "red").save(jpg, "JPEG", exif=exif)
    heic = BytesIO()
    from_pillow(Image.new("RGB", (24, 32), "blue")).save(heic)

    with TestClient(create_app(database_path=tmp_path / "photos.sqlite3")) as api:
        path = add_item(api, "Console")
        other = add_item(api, "Controller")
        first = put_photo(api, path, "Front.jpg", jpg.getvalue())
        assert first.status_code == 200, first.text
        first_id = first.json()["id"]
        download = api.get(path + "/media/" + first_id)
        assert download.headers["cache-control"] == "no-store"
        assert download.headers["content-type"] == "image/jpeg"
        with Image.open(BytesIO(download.content)) as image:
            assert image.size == (480, 960)
            assert not image.getexif()
        assert api.get(other + "/media/" + first_id).status_code == 404

        assert put_photo(api, path, "Bad.jpg", b"not an image").status_code == 415
        oversized = api.put(path + "/cover?filename=large.jpg", content=b"x",
                            headers={"Content-Length": str(MAX_UPLOAD_BYTES + 1)})
        assert oversized.status_code == 413
        assert api.get(path).json()["cover_id"] == first_id

        new_photo = put_photo(api, path, "New photo.heic", heic.getvalue())
        assert new_photo.status_code == 200, new_photo.text
        second_id = new_photo.json()["id"]
        assert second_id != first_id
        assert api.get(path).json()["cover_id"] == second_id
        assert api.get(path + "/media/" + first_id).status_code == 404
        assert len(api.get(path + "/media").json()) == 1
        assert api.delete(path + "/media/" + second_id).status_code == 204
        assert api.get(path).json()["cover_id"] is None


def test_multiple_documents_retry_and_backup(tmp_path):
    doc = BytesIO()
    Image.new("RGB", (32, 32), "white").save(doc, "PDF")
    label = BytesIO()
    Image.new("RGB", (64, 24), "white").save(label, "PNG")
    with TestClient(create_app(database_path=tmp_path / "documents.sqlite3")) as api:
        path = add_item(api, "Device")
        manual = api.post(path + "/documents", params={"filename": "説明書.pdf"}, content=doc.getvalue())
        assert manual.status_code == 201, manual.text
        manual_id = manual.json()["id"]
        retry = api.post(path + "/documents", params={"filename": "説明書.pdf"}, content=doc.getvalue())
        assert retry.json()["id"] == manual_id
        photo = api.post(path + "/documents", params={"filename": "Model label.png"}, content=label.getvalue())
        assert photo.status_code == 201, photo.text
        assert len(api.get(path + "/media").json()) == 2

        download = api.get(path + "/media/" + manual_id)
        assert download.content == doc.getvalue()
        assert download.headers["content-type"] == "application/pdf"
        assert download.headers["content-disposition"].startswith("attachment;")
        backup = api.get("/api/backup")
        assert backup.status_code == 200, backup.text if not backup.is_success else ""
        saved_path = tmp_path / "restored.sqlite3"
        saved_path.write_bytes(backup.content)

        assert api.delete(path).status_code == 204
        assert api.get(path + "/media/" + photo.json()["id"]).status_code == 404

    with TestClient(create_app(database_path=saved_path)) as restored:
        assert restored.get(path + "/media/" + manual_id).content == doc.getvalue()
        assert len(restored.get(path + "/media").json()) == 2
