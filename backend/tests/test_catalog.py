from fastapi.testclient import TestClient

from openvitae.models import User
from openvitae.security import hash_password

from .conftest import CSRF_HEADER
from .test_portability import export, fresh_client, upload  # noqa: F401 (fixture)


def add_type(client: TestClient, **body) -> dict:
    response = client.post("/api/v1/activity-types", json=body)
    assert response.status_code == 201, response.text
    return response.json()


def add_metric(client: TestClient, **body) -> dict:
    response = client.post("/api/v1/metrics", json=body)
    assert response.status_code == 201, response.text
    return response.json()


def test_your_own_activity_types(owner_client: TestClient):
    c = owner_client
    climbing = add_type(c, name="Rock climbing", category="other")
    assert (climbing["key"], climbing["custom"]) == ("my_rock_climbing", True)
    listed = c.get("/api/v1/activity-types").json()
    assert listed[-1]["key"] == "my_rock_climbing" and not listed[0]["custom"]

    # Usable wherever a type is: activities, plans, the schedule, gear defaults.
    logged = c.post("/api/v1/activities", json={"type": "my_rock_climbing", "date": "2026-10-01"})
    assert logged.status_code == 201, logged.text
    planned = c.post(
        "/api/v1/planned-workouts", json=[{"type": "my_rock_climbing", "date": "2026-10-08"}]
    )
    assert planned.status_code == 201, planned.text
    shoes = c.post(
        "/api/v1/gear", json={"name": "Approach shoes", "default_for": ["my_rock_climbing"]}
    )
    assert shoes.status_code == 201, shoes.text
    assert (
        c.post("/api/v1/activities", json={"type": "my_kayaking", "date": "2026-10-01"}).status_code
        == 422
    )

    assert c.post("/api/v1/activity-types", json={"name": "Rock Climbing"}).status_code == 409
    renamed = c.patch("/api/v1/activity-types/my_rock_climbing", json={"name": "Climbing"}).json()
    assert (renamed["key"], renamed["name"]) == ("my_rock_climbing", "Climbing")
    # In use: it can be archived, not deleted.
    assert c.delete("/api/v1/activity-types/my_rock_climbing").status_code == 409
    archived = c.patch("/api/v1/activity-types/my_rock_climbing", json={"archived": True}).json()
    assert archived["archived"] is True
    assert c.patch("/api/v1/activity-types/run", json={"name": "Jog"}).status_code == 404

    unused = add_type(c, name="Paddleboarding", category="endurance", has_distance=True)
    assert c.delete(f"/api/v1/activity-types/{unused['key']}").status_code == 204


def test_your_own_metrics(owner_client: TestClient):
    c = owner_client
    systolic = add_metric(
        c,
        name="Systolic pressure",
        unit="mmHg",
        category="heart",
        better="down",
        decimals=0,
        min_value=60,
        max_value=250,
    )
    assert systolic["key"] == "my_systolic_pressure"
    reading = {"metric": "my_systolic_pressure", "value": 121, "date": "2026-10-01"}
    assert c.post("/api/v1/measurements", json=[reading]).status_code == 201
    too_high = {**reading, "value": 400}
    response = c.post("/api/v1/measurements", json=[too_high])
    assert response.status_code == 422 and "60 and 250 mmHg" in response.text
    series = c.get("/api/v1/measurements/series", params={"metric": "my_systolic_pressure"}).json()
    assert series["metric"]["unit"] == "mmHg" and series["points"][0]["value"] == 121
    summary = [s["metric"] for s in c.get("/api/v1/measurements/summary").json()]
    assert summary == ["my_systolic_pressure"]
    goal = c.post(
        "/api/v1/goals",
        json={
            "title": "Lower pressure",
            "kind": "metric",
            "metric": "my_systolic_pressure",
            "direction": "at_most",
            "target_value": 115,
        },
    )
    assert goal.status_code == 201, goal.text

    bad_range = {"name": "Odd", "unit": "u", "min_value": 5, "max_value": 5}
    assert c.post("/api/v1/metrics", json=bad_range).status_code == 422
    assert c.patch(f"/api/v1/metrics/{systolic['key']}", json={"min_value": 300}).status_code == 422
    assert c.delete(f"/api/v1/metrics/{systolic['key']}").status_code == 409
    assert c.delete("/api/v1/metrics/body_weight").status_code == 404


def test_another_accounts_types_are_not_yours(owner_client: TestClient):
    add_type(owner_client, name="Rock climbing")
    with owner_client.app.state.session_factory() as db:
        db.add(
            User(
                username="second",
                display_name="Second",
                password_hash=hash_password("a long passphrase here"),
            )
        )
        db.commit()
    owner_client.post("/api/v1/auth/logout")
    signed_in = owner_client.post(
        "/api/v1/auth/login", json={"username": "second", "password": "a long passphrase here"}
    )
    assert signed_in.status_code == 200, signed_in.text
    keys = [t["key"] for t in owner_client.get("/api/v1/activity-types").json()]
    assert "my_rock_climbing" not in keys
    climb = {"type": "my_rock_climbing", "date": "2026-10-01"}
    assert (
        owner_client.post("/api/v1/activities", json=climb, headers=CSRF_HEADER).status_code == 422
    )


def test_your_own_types_and_metrics_move_with_an_export(
    owner_client: TestClient,
    fresh_client: TestClient,  # noqa: F811
):
    add_type(owner_client, name="Rock climbing", category="other")
    add_metric(owner_client, name="Ferritin", unit="ng/mL", min_value=1, max_value=1000)
    owner_client.post("/api/v1/activities", json={"type": "my_rock_climbing", "date": "2026-10-01"})
    owner_client.post(
        "/api/v1/measurements", json=[{"metric": "my_ferritin", "value": 85, "date": "2026-10-01"}]
    )
    archive = export(owner_client)
    result = upload(fresh_client, "export.zip", archive).json()
    assert result["applied"] and result["error_count"] == 0, result["errors"]
    assert fresh_client.get("/api/v1/activities").json()[0]["type"] == "my_rock_climbing"
    readings = fresh_client.get("/api/v1/measurements", params={"metric": "my_ferritin"}).json()
    assert readings[0]["value"] == 85
    again = upload(fresh_client, "export.zip", archive).json()
    assert all(t["added"] == t["updated"] == 0 for t in again["tables"].values()), again["tables"]


def test_a_metrics_range_cant_leave_out_its_readings(owner_client: TestClient):
    c = owner_client
    ferritin = add_metric(c, name="Ferritin", unit="ng/mL", min_value=0, max_value=1000)
    key = ferritin["key"]
    c.post("/api/v1/measurements", json=[{"metric": key, "value": 450, "date": "2026-10-01"}])

    narrowed = c.patch(f"/api/v1/metrics/{key}", json={"max_value": 300})
    assert narrowed.status_code == 422
    assert narrowed.json()["detail"].startswith("1 reading is outside 0 to 300 ng/mL")
    assert c.get("/api/v1/metrics").json()[-1]["max_value"] == 1000
    assert c.patch(f"/api/v1/metrics/{key}", json={"max_value": 500}).status_code == 200
