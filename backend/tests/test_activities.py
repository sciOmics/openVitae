import uuid

import pytest
from fastapi.testclient import TestClient

from openvitae.models import Gear, User

RUN = {
    "type": "run",
    "date": "2026-09-13",
    "start_time": "08:30:00",
    "timezone": "America/Chicago",
    "duration_s": 245.5 * 60,
    "distance_m": 42_380,
    "avg_hr": 148,
    "rpe": 8,
    "terrain": "road",
    "location": "Riverside Park",
}


def create(client: TestClient, **fields):
    response = client.post("/api/v1/activities", json={**RUN, **fields})
    assert response.status_code in (200, 201), response.text
    return response.json()


def test_activity_types_are_listed(owner_client: TestClient):
    types = {t["key"]: t for t in owner_client.get("/api/v1/activity-types").json()}
    assert types["run"]["has_distance"] is True
    assert types["bjj"]["category"] == "martial_arts"


def test_create_converts_local_start_to_utc(owner_client: TestClient):
    run = create(owner_client)
    assert run["start_at"].startswith("2026-09-13T13:30:00")  # 08:30 CDT = 13:30 UTC
    assert run["start_time"] == "08:30:00"
    assert run["date"] == "2026-09-13"
    assert run["pace_s_per_km"] == pytest.approx(245.5 * 60 / 42.38)
    assert run["source"] == "manual"


def test_date_only_activities_have_no_start(owner_client: TestClient):
    bjj = create(owner_client, type="bjj", start_time=None, distance_m=None, duration_s=5400)
    assert bjj["start_at"] is None and bjj["start_time"] is None
    assert bjj["pace_s_per_km"] is None


def test_timezone_defaults_to_the_profile(owner_client: TestClient):
    owner_client.patch("/api/v1/profile", json={"timezone": "Europe/Paris"})
    run = create(owner_client, timezone=None, start_time="09:00:00")
    assert run["timezone"] == "Europe/Paris"
    assert run["start_at"].startswith("2026-09-13T07:00:00")


def test_list_is_newest_first_and_filters(owner_client: TestClient):
    create(owner_client, date="2026-09-01")
    create(owner_client, date="2026-09-03", type="strength", distance_m=None)
    create(owner_client, date="2026-09-02")
    dates = [a["date"] for a in owner_client.get("/api/v1/activities").json()]
    assert dates == ["2026-09-03", "2026-09-02", "2026-09-01"]

    runs = owner_client.get("/api/v1/activities", params={"type": "run"}).json()
    assert {a["type"] for a in runs} == {"run"}
    window = owner_client.get(
        "/api/v1/activities", params={"start": "2026-09-02", "end": "2026-09-02"}
    ).json()
    assert [a["date"] for a in window] == ["2026-09-02"]


def test_search_finds_every_word_in_title_notes_or_place(owner_client: TestClient):
    create(owner_client, date="2026-09-01", title="Long run", notes="Hot, hilly")
    create(owner_client, date="2026-09-02", title="Easy run", location="Track")
    create(owner_client, date="2026-09-03", title="100% effort_test")

    def found(q: str) -> list[str]:
        return [a["date"] for a in owner_client.get("/api/v1/activities", params={"q": q}).json()]

    assert found("run") == ["2026-09-02", "2026-09-01"]
    assert found("LONG hilly") == ["2026-09-01"]  # every word, in any of the fields
    assert found("track") == ["2026-09-02"]
    assert found("long track") == []
    # % and _ are only themselves.
    assert found("100%") == ["2026-09-03"]
    assert found("t_st") == []
    assert found("   ") == ["2026-09-03", "2026-09-02", "2026-09-01"]


def test_update_changes_only_sent_fields(owner_client: TestClient):
    run = create(owner_client)
    updated = owner_client.patch(
        f"/api/v1/activities/{run['id']}", json={"start_time": "08:15:00", "notes": "Hot"}
    ).json()
    assert updated["start_at"].startswith("2026-09-13T13:15:00")
    assert updated["notes"] == "Hot"
    assert updated["avg_hr"] == 148

    cleared = owner_client.patch(f"/api/v1/activities/{run['id']}", json={"avg_hr": None}).json()
    assert cleared["avg_hr"] is None
    refused = owner_client.patch(f"/api/v1/activities/{run['id']}", json={"type": None})
    assert refused.status_code == 422


def test_delete(owner_client: TestClient):
    run = create(owner_client)
    assert owner_client.delete(f"/api/v1/activities/{run['id']}").status_code == 204
    assert owner_client.get(f"/api/v1/activities/{run['id']}").status_code == 404


def test_create_with_client_id_is_idempotent(owner_client: TestClient):
    client_id = str(uuid.uuid4())
    first = owner_client.post("/api/v1/activities", json={**RUN, "id": client_id})
    retry = owner_client.post("/api/v1/activities", json={**RUN, "id": client_id})
    assert first.status_code == 201 and retry.status_code == 200
    assert len(owner_client.get("/api/v1/activities").json()) == 1


@pytest.mark.parametrize(
    "fields",
    [
        {"type": "parkour"},
        {"rpe": 11},
        {"avg_hr": 400},
        {"terrain": "lava"},
        {"timezone": "Mars/Olympus_Mons"},
        {"distance_m": -5},
    ],
)
def test_invalid_values_are_rejected(owner_client: TestClient, fields):
    assert owner_client.post("/api/v1/activities", json={**RUN, **fields}).status_code == 422


def test_other_users_records_are_invisible(owner_client: TestClient):
    run = create(owner_client)
    with owner_client.app.state.session_factory() as db:
        stranger = User(username="stranger", display_name="S", password_hash="x")
        db.add(stranger)
        db.flush()
        foreign_gear = Gear(user_id=stranger.id, name="Not yours")
        db.add(foreign_gear)
        db.commit()
        foreign_gear_id = str(foreign_gear.id)

    response = owner_client.post("/api/v1/activities", json={**RUN, "gear_id": foreign_gear_id})
    assert response.status_code == 422
    assert owner_client.get(f"/api/v1/gear/{foreign_gear_id}").status_code == 404
    assert owner_client.get(f"/api/v1/activities/{run['id']}").status_code == 200
