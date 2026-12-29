"""Photos of meals: kept without their metadata, moved with an export when asked for."""

import datetime as dt
import io
import uuid
import zipfile

import pytest
from fastapi.testclient import TestClient

from openvitae.models import MealPhoto, User
from openvitae.services.photos import BadPhoto, clean_jpeg

from .test_portability import export, fresh_client, read_csv, upload  # noqa: F401 (fixture)

PHOTOS = "/api/v1/meal-photos"
WHERE = b"GPS 51.5072N 0.1276W"


def segment(marker: int, payload: bytes) -> bytes:
    return bytes([0xFF, marker]) + (len(payload) + 2).to_bytes(2, "big") + payload


def jpeg(width: int = 1600, height: int = 1200, *, scan: bytes = b"\x12\x34" * 50) -> bytes:
    """The structure of a JPEG, as the server reads it: metadata, a frame with its size, and
    a scan (whose bytes the server never decodes)."""
    return b"".join(
        [
            b"\xff\xd8",
            segment(0xE0, b"JFIF\x00\x01\x01\x00\x00\x01\x00\x01\x00\x00"),
            segment(0xE1, b"Exif\x00\x00" + WHERE),
            segment(0xE1, b"http://ns.adobe.com/xap/1.0/\x00<x:xmpmeta>iPhone</x:xmpmeta>"),
            segment(0xFE, b"made on my phone"),
            segment(0xDB, bytes(65)),
            segment(0xC0, b"\x08" + height.to_bytes(2, "big") + width.to_bytes(2, "big") + b"\x01"),
            segment(0xDA, b"\x01\x01\x00\x00\x3f\x00"),
            scan,
            b"\xff\xd9",
        ]
    )


def add(client: TestClient, photo: bytes, *, date="2026-10-04", meal="lunch", **form):
    return client.post(
        PHOTOS,
        data={"date": date, "meal": meal, **form},
        files={"photo": ("plate.jpg", photo, "image/jpeg")},
    )


def test_metadata_is_dropped_and_the_picture_kept():
    photo = clean_jpeg(jpeg(1600, 1200))
    assert (photo.width, photo.height) == (1600, 1200)
    assert WHERE not in photo.data and b"iPhone" not in photo.data
    assert b"made on my phone" not in photo.data
    assert photo.data.startswith(b"\xff\xd8\xff\xe0") and photo.data.endswith(b"\xff\xd9")
    assert b"\x12\x34" * 50 in photo.data

    for bad in (b"\x89PNG\r\n\x1a\n", jpeg()[:40], b"\xff\xd8" + b"\x00" * 20):
        with pytest.raises(BadPhoto):
            clean_jpeg(bad)
    with pytest.raises(BadPhoto, match="4096 pixels"):
        clean_jpeg(jpeg(8000, 6000))


def test_a_photo_goes_with_its_meal(owner_client: TestClient):
    c = owner_client
    response = add(c, jpeg())
    assert response.status_code == 201, response.text
    photo = response.json()
    assert (photo["date"], photo["meal"], photo["width"]) == ("2026-10-04", "lunch", 1600)
    add(c, jpeg(), meal="breakfast")
    add(c, jpeg(), date="2026-10-05")

    day = c.get(PHOTOS, params={"start": "2026-10-04"}).json()
    assert [p["meal"] for p in day] == ["breakfast", "lunch"]

    image = c.get(f"{PHOTOS}/{photo['id']}/image")
    assert image.headers["content-type"] == "image/jpeg"
    assert image.headers["cache-control"] == "no-store"
    assert WHERE not in image.content and image.content == clean_jpeg(jpeg()).data

    moved = c.patch(f"{PHOTOS}/{photo['id']}", json={"meal": "dinner"}).json()
    assert moved["meal"] == "dinner"

    path = c.app.state.settings.files_dir / f"photos/{photo['id']}"
    stored = next(c.app.state.settings.files_dir.glob(f"photos/*/2026/{photo['id']}.jpg"))
    assert stored.is_file() and not path.exists()
    assert c.delete(f"{PHOTOS}/{photo['id']}").status_code == 204
    assert not stored.exists()
    assert c.get(f"{PHOTOS}/{photo['id']}/image").status_code == 404


def test_a_retried_upload_keeps_one_photo(owner_client: TestClient):
    c = owner_client
    photo_id = str(uuid.uuid4())
    first = add(c, jpeg(), id=photo_id).json()
    again = add(c, jpeg(), id=photo_id)
    assert again.status_code == 201 and again.json() == first
    assert len(c.get(PHOTOS, params={"start": "2026-10-04"}).json()) == 1


def test_only_photos_are_taken(owner_client: TestClient):
    c = owner_client
    assert add(c, b"\x89PNG\r\n\x1a\n" + bytes(100)).status_code == 415
    assert add(c, jpeg(scan=bytes(4 * 1024 * 1024))).status_code == 413
    assert add(c, jpeg(), meal="brunch").status_code == 422
    assert c.get(PHOTOS, params={"start": "2026-10-04"}).json() == []


def test_another_accounts_photos_are_out_of_reach(owner_client: TestClient):
    c = owner_client
    with c.app.state.session_factory() as db:
        stranger = User(username="stranger", display_name="S", password_hash="x")
        db.add(stranger)
        db.flush()
        theirs = MealPhoto(
            user_id=stranger.id,
            local_date=dt.date(2026, 10, 4),
            meal="lunch",
            path="photos/x/2026/y.jpg",
            width=1,
            height=1,
            size=1,
        )
        db.add(theirs)
        db.commit()
        their_id = theirs.id
    assert c.get(PHOTOS, params={"start": "2026-10-04"}).json() == []
    assert c.get(f"{PHOTOS}/{their_id}/image").status_code == 404
    assert c.delete(f"{PHOTOS}/{their_id}").status_code == 404
    assert add(c, jpeg(), id=str(their_id)).status_code == 409


def test_photos_move_with_an_export_only_when_asked(
    owner_client: TestClient,
    fresh_client: TestClient,  # noqa: F811
):
    c = owner_client
    photo = add(c, jpeg()).json()

    plain = export(c)
    assert "meal_photos.csv" not in zipfile.ZipFile(io.BytesIO(plain)).namelist()

    response = c.get("/api/v1/export", params={"photos": "true"})
    assert response.status_code == 200
    full = response.content
    names = zipfile.ZipFile(io.BytesIO(full)).namelist()
    assert f"photos/{photo['id']}.jpg" in names
    assert read_csv(full, "meal_photos.csv") == [
        {
            "id": photo["id"],
            "date": "2026-10-04",
            "meal": "lunch",
            "file": f"photos/{photo['id']}.jpg",
        }
    ]

    files_dir = fresh_client.app.state.settings.files_dir
    preview = upload(fresh_client, "export.zip", full, dry_run=True).json()
    assert preview["tables"]["meal_photos.csv"]["added"] == 1
    assert not list(files_dir.glob("photos/**/*.jpg"))  # a preview writes nothing

    result = upload(fresh_client, "export.zip", full).json()
    assert result["applied"], result["errors"]
    image = fresh_client.get(f"{PHOTOS}/{photo['id']}/image")
    assert image.content == clean_jpeg(jpeg()).data

    # Again changes nothing.
    again = upload(fresh_client, "export.zip", full).json()
    assert again["tables"]["meal_photos.csv"] == {
        "added": 0,
        "updated": 0,
        "unchanged": 1,
        "rejected": 0,
    }


def test_a_photo_missing_from_the_export_stops_the_import(
    owner_client: TestClient,
    fresh_client: TestClient,  # noqa: F811
):
    c = owner_client
    add(c, jpeg())
    add(c, jpeg(), meal="dinner")
    full = c.get("/api/v1/export", params={"photos": "true"}).content
    source = zipfile.ZipFile(io.BytesIO(full))
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w") as out:
        dropped = False
        for info in source.infolist():
            if info.filename.startswith("photos/") and not dropped:
                dropped = True  # one photo lost on the way
                continue
            out.writestr(info, source.read(info))
    result = upload(fresh_client, "export.zip", buffer.getvalue()).json()
    assert result["applied"] is False
    assert "isn't in the .zip" in result["errors"][0]["message"]
    files_dir = fresh_client.app.state.settings.files_dir
    assert not list(files_dir.glob("photos/**/*.jpg"))  # the one written was removed again
