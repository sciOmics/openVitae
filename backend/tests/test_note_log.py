"""Reading a note into records to log, with a scripted model."""

import json
from typing import Any

import pytest
from fastapi.testclient import TestClient

from openvitae.coach import CoachFailed

from .test_coach import OPENAI, FakeModel


@pytest.fixture
def client(owner_client: TestClient) -> TestClient:
    owner_client.patch(
        "/api/v1/profile", json={"timezone": "UTC", "weight_unit": "lb", "distance_unit": "km"}
    )
    return owner_client


def fills_in(form: dict[str, Any]) -> dict[str, Any]:
    """An OpenAI-style answer calling the form's tool."""
    call = {
        "id": "f1",
        "type": "function",
        "function": {"name": "propose_log", "arguments": json.dumps(form)},
    }
    return {"choices": [{"message": {"role": "assistant", "content": None, "tool_calls": [call]}}]}


def read(client: TestClient, model: FakeModel, text: str, **extra: Any):
    client.app.state.coach_post = model
    return client.post("/api/v1/coach/read-note", json={"text": text, **extra})


NOTE = "Upper today: bench 3x8 @ 135, pull-ups 3x10 … then 20 min easy bike. Weighed 162.4"


def test_a_note_becomes_a_proposal_checked_against_the_library(client: TestClient):
    c = client
    c.put("/api/v1/coach/settings", json={**OPENAI, "shared": ["training"]})
    library = {e["name"]: e for e in c.get("/api/v1/exercises").json()}
    form = {
        "date": "2026-10-09",
        "workout": {
            "title": "Upper",
            "sets": [
                {"exercise": "Bench press", "sets": 3, "reps": 8, "weight": 135, "unit": "lb"},
                {"exercise": "pull-ups", "sets": 3, "reps": 10},
                {"exercise": "Zercher squat", "sets": 2, "reps": 5, "weight": 60, "unit": "kg"},
                {"exercise": "Plank", "seconds": 60},
                {"exercise": "Dumbbel bench press", "reps": 10, "weight": 50, "unit": "lb"},
                {"exercise": "Dip", "sets": 2},
            ],
        },
        "activities": [
            {"type": "bike", "minutes": 20, "distance": 8, "distance_unit": "km", "rpe": 3},
            {"type": "skydiving", "minutes": 5},
        ],
        "measurements": [
            {"metric": "body_weight", "value": 162.4},
            {"metric": "resting_hr", "value": 900},
        ],
    }
    model = FakeModel(fills_in(form))
    response = read(c, model, NOTE, date="2026-10-09")
    assert response.status_code == 200, response.text
    proposal = response.json()
    assert proposal["date"] == "2026-10-09"

    sets = proposal["workout"]["sets"]
    assert [s["exercise"] for s in sets] == [
        *["Bench press"] * 3,
        *["Pull-up"] * 3,  # the plural matched
        *["Zercher squat"] * 2,  # not in the library
        "Plank",
        "Dumbbell bench press",  # spelled almost the same
    ]
    bench = sets[0]
    assert bench["exercise_id"] == library["Bench press"]["id"]
    assert (bench["reps"], bench["load_kg"], bench["load_unit"]) == (8, 61.235, "lb")
    assert sets[6]["exercise_id"] is None
    assert (sets[8]["duration_s"], sets[8]["reps"]) == (60, None)
    assert sets[9]["implements"] == 2  # a pair of dumbbells: the weight is per hand
    [bike] = proposal["activities"]
    assert (bike["type"], bike["duration_s"], bike["distance_m"], bike["rpe"]) == (
        "bike",
        1200,
        8000,
        3,
    )
    # Weight without a unit is in the one chosen in Settings (lb here).
    assert proposal["measurements"] == [
        {"metric": "body_weight", "name": "Body weight", "value": 73.663}
    ]
    notes = " ".join(proposal["notes"])
    assert "Zercher squat isn't in your exercise library" in notes
    assert "Dip: no reps, time or distance" in notes
    assert "skydiving" in notes and "resting heart rate" in notes

    # The model was asked to fill in one form, knowing the library's names.
    _, _, body = model.requests[0]
    assert body["tool_choice"] == {"type": "function", "function": {"name": "propose_log"}}
    assert "Use these exercise names when one fits:" in body["messages"][0]["content"]
    assert "Bench press" in body["messages"][0]["content"]
    assert body["messages"][1]["content"] == NOTE
    schema = body["tools"][0]["function"]["parameters"]
    assert "bjj" in schema["properties"]["activities"]["items"]["properties"]["type"]["enum"]
    assert c.get("/api/v1/activities").json() == []  # nothing saved


def test_without_sharing_the_library_its_names_stay_home(client: TestClient):
    c = client
    settings = {
        "provider": "anthropic",
        "model": "claude-opus-5-5",
        "api_key": "made-up",
        "shared": ["body"],
    }
    c.put("/api/v1/coach/settings", json=settings)
    form = {"workout": {"sets": [{"exercise": "Back squat", "sets": 5, "reps": 5, "weight": 100}]}}
    model = FakeModel(
        {"content": [{"type": "tool_use", "id": "t", "name": "propose_log", "input": form}]}
    )
    proposal = read(c, model, "squats 5x5 at 100 kg").json()
    assert [s["exercise"] for s in proposal["workout"]["sets"]] == ["Back squat"] * 5
    assert proposal["workout"]["sets"][0]["load_kg"] == 100
    _, _, body = model.requests[0]
    assert "Use these exercise names" not in body["system"]
    assert body["tool_choice"] == {"type": "tool", "name": "propose_log"}


def test_a_model_that_answers_in_text_and_dates_out_of_reach(client: TestClient):
    c = client
    c.put("/api/v1/coach/settings", json=OPENAI)
    form = {"date": "2019-01-01", "measurements": [{"metric": "body_fat", "value": 26.8}]}
    text = {
        "choices": [
            {"message": {"role": "assistant", "content": "```json\n" + json.dumps(form) + "\n```"}}
        ]
    }
    proposal = read(c, FakeModel(text), "body fat 26.8%", date="2026-10-09").json()
    assert proposal["date"] == "2026-10-09"
    assert "check the date" in proposal["notes"][0]
    assert proposal["measurements"][0]["value"] == 26.8


def test_failures(client: TestClient):
    c = client
    assert c.post("/api/v1/coach/read-note", json={"text": "run 5k"}).status_code == 409
    c.put("/api/v1/coach/settings", json=OPENAI)
    down = read(c, FakeModel(CoachFailed("couldn't reach the model's server")), "run 5k")
    assert down.status_code == 502 and down.json()["detail"].startswith("Not read:")
    nonsense = {"choices": [{"message": {"role": "assistant", "content": "I went for a run!"}}]}
    unread = read(c, FakeModel(nonsense), "run 5k")
    assert unread.status_code == 502 and "didn't fill it in" in unread.json()["detail"]
