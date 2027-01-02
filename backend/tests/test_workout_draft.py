"""Drafting one workout with the coach, with a scripted model."""

import datetime as dt
import json
from typing import Any

import pytest
from fastapi.testclient import TestClient

from openvitae.coach import CoachFailed

from .test_coach import OPENAI, FakeModel
from .test_strength import UPPER_A, log_workout, make_template, sets_from


@pytest.fixture
def client(owner_client: TestClient) -> TestClient:
    owner_client.patch("/api/v1/profile", json={"timezone": "UTC", "lifting_unit": "lb"})
    return owner_client


def proposes(form: dict[str, Any]) -> dict[str, Any]:
    function = {"name": "propose_workout", "arguments": json.dumps(form)}
    call = {"id": "w1", "type": "function", "function": function}
    return {"choices": [{"message": {"role": "assistant", "content": None, "tool_calls": [call]}}]}


def draft(client: TestClient, model: FakeModel, request: str = "Upper body, dumbbells"):
    client.app.state.coach_post = model
    return client.post("/api/v1/coach/draft-workout", json={"request": request})


def test_a_workout_drafted_from_the_library_and_recent_sets(client: TestClient):
    c = client
    template = make_template(c, "Upper A", UPPER_A)
    recently = (dt.datetime.now(dt.UTC).date() - dt.timedelta(days=3)).isoformat()
    log_workout(c, template, sets_from(template), date=recently)
    c.put("/api/v1/coach/settings", json={**OPENAI, "shared": ["training"]})
    form = {
        "name": "Upper, dumbbells",
        "summary": "Presses and rows, a little heavier than last time.",
        "exercises": [
            {
                "exercise": "Dumbbell bench press",
                "sets": 3,
                "reps": 10,
                "weight": 50,
                "note": "Pause at the bottom",
            },
            {"exercise": "Dead hang", "sets": 2, "seconds": 40, "reps": 5},
            {"exercise": "Moon press", "sets": 3, "reps": 8},
            {"exercise": "Push-up", "sets": 40, "reps": 15},
        ],
    }
    model = FakeModel(proposes(form))
    response = draft(c, model)
    assert response.status_code == 200, response.text
    result = response.json()
    assert (result["name"], result["activity_type"]) == ("Upper, dumbbells", "strength")
    assert result["summary"].startswith("Presses and rows")
    lines = [
        (i["exercise"]["name"], i["reps"], i["duration_s"], i["notes"]) for i in result["items"]
    ]
    assert lines[:5] == [
        ("Dumbbell bench press", 10, None, "Pause at the bottom"),  # the note once, on the first
        ("Dumbbell bench press", 10, None, None),
        ("Dumbbell bench press", 10, None, None),
        ("Dead hang", None, 40, None),  # counted in time: its reps are dropped
        ("Dead hang", None, 40, None),
    ]
    bench = result["items"][0]
    assert (bench["load_unit"], bench["implements"]) == ("lb", 2)
    assert bench["load_kg"] == pytest.approx(22.68, abs=0.01)  # 50 lb
    assert [i["exercise"]["name"] for i in result["items"][5:]] == ["Push-up"] * 10  # at most 10
    assert "Left out Moon press: it isn't in your exercise library." in result["notes"]

    _, _, body = model.requests[0]
    system = body["messages"][0]["content"]
    assert "- Dumbbell bench press: reps; weight, 2 at once" in system
    assert f"- Dumbbell bench press, {recently}: 10 reps at 45 lb" in system
    assert "Templates they already have: Upper A" in system
    assert body["tool_choice"] == {"type": "function", "function": {"name": "propose_workout"}}
    assert body["messages"][1]["content"] == "Upper body, dumbbells"
    # Nothing was saved: still the one template.
    assert [t["name"] for t in c.get("/api/v1/templates").json()] == ["Upper A"]


def test_drafting_a_workout_needs_the_coach_and_training(client: TestClient):
    c = client
    model = FakeModel(proposes({"name": "x", "exercises": []}))
    assert draft(c, model).status_code == 409
    c.put("/api/v1/coach/settings", json={**OPENAI, "shared": ["profile"]})
    refused = draft(c, model)
    assert refused.status_code == 409 and "training" in refused.json()["detail"]
    assert model.requests == []  # nothing went to the model
    c.put("/api/v1/coach/settings", json={**OPENAI, "shared": ["training"]})
    down = draft(c, FakeModel(CoachFailed("couldn't reach the model's server")))
    assert down.status_code == 502 and down.json()["detail"].startswith("Not drafted:")
    assert draft(c, model, request="").status_code == 422
