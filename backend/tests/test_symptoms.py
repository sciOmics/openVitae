import datetime as dt
import uuid

from fastapi.testclient import TestClient

from openvitae.models import Activity, User


def test_symptoms_ongoing_first_and_tied_to_activities(owner_client: TestClient):
    c = owner_client
    url = "/api/v1/symptoms"
    run = c.post(
        "/api/v1/activities", json={"type": "run", "date": "2026-09-20", "distance_m": 9000}
    ).json()
    cold = {"kind": "illness", "started_on": "2026-08-01", "resolved_on": "2026-08-05"}
    assert c.post(url, json=cold).status_code == 201
    knee = c.post(
        url,
        json={
            "kind": "pain",
            "body_area": "Left knee",
            "severity": 4,
            "started_on": "2026-09-20",
            "activity_id": run["id"],
        },
    ).json()
    assert knee["ongoing"] is True and knee["days"] >= 1
    listed = c.get(url).json()
    assert [s["kind"] for s in listed] == ["pain", "illness"]  # ongoing first
    assert listed[1]["days"] == 5  # both ends counted
    assert [s["id"] for s in c.get(url, params={"activity_id": run["id"]}).json()] == [knee["id"]]

    resolved = c.patch(f"{url}/{knee['id']}", json={"resolved_on": "2026-09-23", "severity": None})
    assert resolved.json()["ongoing"] is False and resolved.json()["days"] == 4
    assert c.patch(f"{url}/{knee['id']}", json={"resolved_on": "2026-09-01"}).status_code == 422
    assert c.patch(f"{url}/{knee['id']}", json={"severity": 11}).status_code == 422
    assert c.patch(f"{url}/{knee['id']}", json={"started_on": None}).status_code == 422
    backwards = {"started_on": "2026-09-10", "resolved_on": "2026-09-01"}
    assert c.post(url, json=backwards).status_code == 422

    # Deleting the activity keeps the symptom.
    c.delete(f"/api/v1/activities/{run['id']}")
    assert c.get(url).json()[0]["activity_id"] is None
    assert c.delete(f"{url}/{knee['id']}").status_code == 204
    assert c.delete(f"{url}/{uuid.uuid4()}").status_code == 404


def test_a_symptom_ties_only_to_your_own_activities(owner_client: TestClient):
    with owner_client.app.state.session_factory() as db:
        stranger = User(username="stranger", display_name="S", password_hash="x")
        db.add(stranger)
        db.flush()
        day = dt.date(2026, 9, 1)
        theirs = Activity(user_id=stranger.id, type="run", local_date=day, extra={})
        db.add(theirs)
        db.commit()
        their_id = str(theirs.id)
    body = {"started_on": "2026-09-01", "activity_id": their_id}
    assert owner_client.post("/api/v1/symptoms", json=body).status_code == 422
