"""Made-up data for trying openVitae: it imports cleanly, and the command only fills a new
server."""

import datetime as dt
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from openvitae import cli
from openvitae.config import get_settings
from openvitae.main import create_app
from openvitae.services.demo import demo_files
from openvitae.services.portability import write_zip

from .conftest import CSRF_HEADER, make_settings

PASSWORD = "a long enough demo password"


def test_the_demo_data_goes_in_through_the_usual_import(owner_client: TestClient):
    archive = write_zip(demo_files(dt.date(2026, 10, 10), weeks=6))
    result = owner_client.post(
        "/api/v1/import",
        params={"dry_run": "false"},
        files={"file": ("demo.zip", archive, "application/zip")},
    ).json()
    assert result["applied"] and result["error_count"] == 0, result["errors"][:3]
    # The starter exercises are used as they are, not changed or copied.
    exercises = result["tables"]["exercises.csv"]
    assert (exercises["added"], exercises["updated"]) == (0, 0)
    activities = owner_client.get("/api/v1/activities", params={"limit": 500}).json()
    assert {a["type"] for a in activities} >= {"run", "strength", "bike"}
    assert all(a["date"] <= "2026-10-09" for a in activities)  # up to yesterday
    workouts = [a for a in activities if a["type"] == "strength"]
    assert owner_client.get(f"/api/v1/workouts/{workouts[0]['id']}").json()["sets"]
    balance = owner_client.get("/api/v1/nutrition/energy", params={"end": "2026-10-09"}).json()
    assert balance["estimate"] is not None  # enough food and weigh-ins for the estimate
    # The same data each time.
    assert demo_files(dt.date(2026, 10, 10), weeks=6) == demo_files(dt.date(2026, 10, 10), weeks=6)


def test_the_demo_command_fills_only_a_new_server(tmp_path: Path, monkeypatch):
    monkeypatch.setenv("OPENVITAE_DATA_DIR", str(tmp_path))
    monkeypatch.setattr(cli.getpass, "getpass", lambda prompt="": PASSWORD)
    get_settings.cache_clear()
    try:
        assert cli.main(["demo", "--weeks", "3"]) == 0
        assert cli.main(["demo", "--weeks", "3"]) == 1  # there's an account now
        assert cli.main(["demo", "--zip", str(tmp_path / "demo.zip")]) == 0
    finally:
        get_settings.cache_clear()
    assert (tmp_path / "demo.zip").stat().st_size > 0
    app = create_app(make_settings(tmp_path))
    with TestClient(app, base_url="https://testserver", headers=CSRF_HEADER) as client:
        signed_in = client.post(
            "/api/v1/auth/login", json={"username": "demo", "password": PASSWORD}
        )
        assert signed_in.status_code == 200
        assert client.get("/api/v1/profile").json()["onboarded"] is True
        assert len(client.get("/api/v1/activities").json()) > 5


@pytest.mark.parametrize("username", ["no", "spaces in it"])
def test_the_demo_command_wants_a_proper_username(username: str, tmp_path: Path, monkeypatch):
    monkeypatch.setenv("OPENVITAE_DATA_DIR", str(tmp_path))
    get_settings.cache_clear()
    try:
        assert cli.main(["demo", "--username", username]) == 1
    finally:
        get_settings.cache_clear()
