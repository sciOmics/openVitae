"""Drafting planned workouts with the coach, with a scripted model."""

import json
from typing import Any

import pytest
from fastapi.testclient import TestClient

from openvitae.coach import CoachFailed

from .test_coach import OPENAI, FakeModel


@pytest.fixture
def client(owner_client: TestClient) -> TestClient:
    owner_client.patch("/api/v1/profile", json={"timezone": "UTC", "distance_unit": "km"})
    return owner_client


def proposes(form: dict[str, Any]) -> dict[str, Any]:
    function = {"name": "propose_plan", "arguments": json.dumps(form)}
    call = {"id": "p1", "type": "function", "function": function}
    return {"choices": [{"message": {"role": "assistant", "content": None, "tool_calls": [call]}}]}


def draft(client: TestClient, model: FakeModel, **body: Any):
    client.app.state.coach_post = model
    return client.post("/api/v1/coach/draft-plan", json=body)


ASK = {"request": "Next week: two easy runs, a long run and two strength", "start": "2026-10-12"}


def test_a_draft_built_on_recent_training_and_checked(client: TestClient):
    from .test_strength import UPPER_A, make_template

    c = client
    for day, metres in [("2026-09-29", 5300), ("2026-10-01", 6500), ("2026-10-04", 10_900)]:
        run = {"type": "run", "date": day, "distance_m": metres, "duration_s": metres * 0.36}
        c.post("/api/v1/activities", json={**run, "extra": {}})
    c.post(
        "/api/v1/planned-workouts", json=[{"date": "2026-10-14", "type": "bjj", "title": "Class"}]
    )
    race = {"name": "Autumn Half", "date": "2026-11-29", "distance_m": 21_097.5}
    c.post("/api/v1/races", json={**race, "status": "registered"})
    template = make_template(c, "Upper A", UPPER_A)
    c.put("/api/v1/coach/settings", json={**OPENAI, "shared": ["training", "plans"]})
    form = {
        "summary": "Two easy runs, a long run and two strength sessions.",
        "workouts": [
            {
                "date": "2026-10-18",
                "type": "run",
                "title": "Long run",
                "distance": 16,
                "notes": "Keep it conversational",
            },
            {
                "date": "2026-10-13",
                "type": "run",
                "title": "Easy run",
                "distance": 8,
                "time_of_day": "morning",
            },
            {"date": "2026-10-15", "type": "strength", "title": "Upper", "template": "Upper A"},
            {"date": "2026-10-17", "type": "strength", "template": "Legs Z"},
            {"date": "2026-10-25", "type": "run", "distance": 10},
            {"date": "2026-10-16", "type": "kitesurf"},
        ],
    }
    model = FakeModel(proposes(form))
    response = draft(c, model, **ASK, weeks=1)
    assert response.status_code == 200, response.text
    result = response.json()
    assert (result["first"], result["last"]) == ("2026-10-12", "2026-10-18")
    assert result["summary"].startswith("Two easy runs")
    workouts = result["workouts"]
    assert [(w["date"], w["type"]) for w in workouts] == [
        ("2026-10-13", "run"),
        ("2026-10-15", "strength"),
        ("2026-10-17", "strength"),
        ("2026-10-18", "run"),
    ]
    assert (workouts[0]["target_distance_m"], workouts[0]["time_of_day"]) == (8000, "morning")
    assert (workouts[1]["template_id"], workouts[1]["template"]) == (template["id"], "Upper A")
    assert workouts[2]["template_id"] is None  # no such template: planned without one
    assert workouts[3]["notes"] == "Keep it conversational"
    notes = " ".join(result["notes"])
    assert "No strength template is called Legs Z" in notes
    assert "2026-10-25: outside the days asked for" in notes
    assert "kitesurf" in notes

    _, _, body = model.requests[0]
    system = body["messages"][0]["content"]
    assert "from 2026-10-12 to 2026-10-18" in system
    assert "- Week of 2026-09-28: Run 3x 22.7 km (longest 10.9 km)" in system
    assert "- 2026-10-14: Brazilian jiu-jitsu, Class" in system
    assert "- 2026-11-29: Autumn Half (21.1 km)" in system
    assert "Strength templates: Upper A" in system
    assert body["tool_choice"] == {"type": "function", "function": {"name": "propose_plan"}}
    assert body["messages"][1]["content"] == ASK["request"]
    # Nothing was planned: only the class from before.
    assert [p["title"] for p in c.get("/api/v1/planned-workouts").json()] == ["Class"]


def test_drafting_needs_the_coach_and_what_it_draws_on(client: TestClient):
    c = client
    model = FakeModel(proposes({"workouts": []}))
    assert draft(c, model, **ASK).status_code == 409
    c.put("/api/v1/coach/settings", json={**OPENAI, "shared": ["training"]})
    refused = draft(c, model, **ASK)
    assert refused.status_code == 409 and "plans" in refused.json()["detail"]
    assert model.requests == []  # nothing went to the model
    c.put("/api/v1/coach/settings", json={**OPENAI, "shared": ["training", "plans"]})
    down = draft(c, FakeModel(CoachFailed("couldn't reach the model's server")), **ASK)
    assert down.status_code == 502 and down.json()["detail"].startswith("Not drafted:")
    assert draft(c, model, request="x", weeks=9).status_code == 422
