from typing import get_args

import pytest
from fastapi.testclient import TestClient

from openvitae.api.profile import Feature

from .conftest import OWNER
from .test_activities import create


def add_shoes(client: TestClient, **fields):
    body = {"name": "Daily Trainer 3", "retire_at_m": 500_000, **fields}
    response = client.post("/api/v1/gear", json=body)
    assert response.status_code == 201, response.text
    return response.json()


def test_gear_distance_comes_from_activities(owner_client: TestClient):
    shoes = add_shoes(owner_client, initial_distance_m=10_000)
    create(owner_client, gear_id=shoes["id"], distance_m=5_000, date="2026-09-01")
    create(owner_client, gear_id=shoes["id"], distance_m=8_000, date="2026-09-05")
    create(owner_client, distance_m=3_000)  # no gear

    listed = owner_client.get("/api/v1/gear").json()[0]
    assert listed["distance_m"] == pytest.approx(23_000)
    assert listed["activity_count"] == 2
    assert listed["last_used_on"] == "2026-09-05"


def test_each_activity_type_has_one_default(owner_client: TestClient):
    old = add_shoes(owner_client, name="Old trainers", default_for=["run", "trail_run"])
    new = add_shoes(owner_client, name="Tempo Racer", default_for=["run"])
    gear = {g["name"]: g for g in owner_client.get("/api/v1/gear").json()}
    assert gear["Tempo Racer"]["default_for"] == ["run"]
    assert gear["Old trainers"]["default_for"] == ["trail_run"]
    assert {old["id"], new["id"]} == {g["id"] for g in gear.values()}


def test_unknown_default_type_is_rejected(owner_client: TestClient):
    response = owner_client.post("/api/v1/gear", json={"name": "X", "default_for": ["parkour"]})
    assert response.status_code == 422


def test_merge_moves_activities_and_keeps_the_old_name(owner_client: TestClient):
    target = add_shoes(owner_client, name="Ridge Trail 2")
    duplicate = add_shoes(owner_client, name="Ridge", initial_distance_m=1_000)
    create(owner_client, gear_id=duplicate["id"], distance_m=6_000)

    merged = owner_client.post(
        f"/api/v1/gear/{duplicate['id']}/merge", json={"into": target["id"]}
    ).json()
    assert merged["distance_m"] == pytest.approx(7_000)
    assert merged["aliases"] == ["Ridge"]
    assert owner_client.get(f"/api/v1/gear/{duplicate['id']}").status_code == 404

    itself = owner_client.post(f"/api/v1/gear/{target['id']}/merge", json={"into": target["id"]})
    assert itself.status_code == 422


def test_deleting_gear_keeps_its_activities(owner_client: TestClient):
    shoes = add_shoes(owner_client)
    run = create(owner_client, gear_id=shoes["id"])
    assert owner_client.delete(f"/api/v1/gear/{shoes['id']}").status_code == 204
    assert owner_client.get(f"/api/v1/activities/{run['id']}").json()["gear_id"] is None


def test_retired_gear_is_listed_last(owner_client: TestClient):
    add_shoes(owner_client, name="Old", retired_on="2026-01-01")
    add_shoes(owner_client, name="Current")
    assert [g["name"] for g in owner_client.get("/api/v1/gear").json()] == ["Current", "Old"]


def test_profile_defaults_and_updates(owner_client: TestClient):
    profile = owner_client.get("/api/v1/profile").json()
    assert profile["distance_unit"] == "km" and profile["weight_unit"] == "kg"
    assert profile["timezone"]
    # A new account hasn't been through the welcome steps.
    assert profile["onboarded"] is False
    assert owner_client.patch("/api/v1/profile", json={"onboarded": True}).json()["onboarded"]

    updated = owner_client.patch(
        "/api/v1/profile",
        json={
            "display_name": "David",
            "height_m": 1.80,
            "weight_unit": "lb",
            "timezone": "America/New_York",
        },
    ).json()
    assert updated["height_m"] == 1.80 and updated["weight_unit"] == "lb"
    assert owner_client.get("/api/v1/auth/me").json()["display_name"] == "David"

    assert owner_client.patch("/api/v1/profile", json={"height_m": None}).json()["height_m"] is None

    assert owner_client.patch("/api/v1/profile", json={"max_hr": 186}).json()["max_hr"] == 186
    assert owner_client.patch("/api/v1/profile", json={"max_hr": None}).json()["max_hr"] is None

    # The look starts as Vitae with a colour per discipline, and follows the person.
    assert profile["theme"] == "vitae" and profile["discipline_colors"] is True
    look = owner_client.patch(
        "/api/v1/profile", json={"theme": "midnight", "discipline_colors": False}
    ).json()
    assert look["theme"] == "midnight" and look["discipline_colors"] is False

    # Parts of the app turned off: kept once each, in order; none at first.
    assert profile["hidden_features"] == []
    hidden = owner_client.patch(
        "/api/v1/profile", json={"hidden_features": ["garmin", "food", "food"]}
    ).json()
    assert hidden["hidden_features"] == ["food", "garmin"]

    # Measurements turned off, likewise, own ones included.
    assert profile["hidden_metrics"] == []
    hidden = owner_client.patch(
        "/api/v1/profile", json={"hidden_metrics": ["waist", "body_fat", "waist", "my_grip"]}
    ).json()
    assert hidden["hidden_metrics"] == ["body_fat", "my_grip", "waist"]


@pytest.mark.parametrize(
    "fields",
    [
        {"timezone": "Nowhere/Land"},
        {"weight_unit": "stone"},
        {"height_m": 18.0},
        {"max_hr": 60},
        {"timezone": None},
        {"onboarded": None},
        {"theme": "neon"},
        {"theme": None},
        {"hidden_features": ["home"]},
        {"hidden_metrics": ["Waist size"]},
        {"hidden_metrics": None},
    ],
)
def test_profile_rejects_bad_values(owner_client: TestClient, fields):
    assert owner_client.patch("/api/v1/profile", json=fields).status_code == 422


def test_setup_creates_the_profile_in_the_browsers_time_zone(client: TestClient):
    response = client.post(
        "/api/v1/auth/setup",
        json={**OWNER, "timezone": "America/Halifax"},
    )
    assert response.status_code == 201
    assert client.get("/api/v1/profile").json()["timezone"] == "America/Halifax"


def test_a_new_account_starts_with_a_few_things_shown(client: TestClient):
    assert client.post("/api/v1/auth/setup", json=OWNER).status_code == 201
    profile = client.get("/api/v1/profile").json()
    shown = set(get_args(Feature)) - set(profile["hidden_features"])
    assert shown == {"running", "food", "goals"}
    assert profile["hidden_metrics"] == ["body_fat", "waist"]


def test_an_account_without_a_profile_yet_keeps_everything(settings):
    """Accounts from before profiles (and the demo) get one with nothing hidden."""
    from sqlalchemy.orm import Session

    from openvitae.api.profile import get_profile
    from openvitae.db import create_db_engine
    from openvitae.models import User

    engine = create_db_engine(settings.db_path)
    with Session(engine) as db:
        user = User(username="old", display_name="Old", password_hash="x")
        db.add(user)
        db.commit()
        profile = get_profile(db, user)
        assert (profile.hidden_features, profile.hidden_metrics) == ([], [])
    engine.dispose()


def test_get_profile_survives_a_concurrent_create(settings):
    from sqlalchemy.orm import Session

    from openvitae.api.profile import get_profile
    from openvitae.db import create_db_engine
    from openvitae.models import Profile, User

    engine = create_db_engine(settings.db_path)
    with Session(engine) as db:
        user = User(username="racer", display_name="R", password_hash="x")
        db.add(user)
        db.flush()
        db.add(Profile(user_id=user.id, timezone="Europe/Paris"))
        db.commit()
        user_id = user.id

    with Session(engine) as db:
        user = db.get(User, user_id)
        real_get = db.get
        looked = []

        def stale_get(model, ident, **kwargs):
            # The first look misses, as if another request hadn't committed its profile yet.
            if model is Profile and not looked:
                looked.append(True)
                return None
            return real_get(model, ident, **kwargs)

        db.get = stale_get
        assert get_profile(db, user).timezone == "Europe/Paris"
    engine.dispose()
