"""Photos read by the coach's model: labels into new foods and supplements, meals into estimates
to log. Nothing is saved, and only the photo and the instructions are sent."""

import base64
import json
from typing import Any

import pytest
from fastapi.testclient import TestClient

from openvitae.coach import CoachFailed

from .test_coach import OPENAI, FakeModel, says

ANTHROPIC = {"provider": "anthropic", "model": "vision-model", "api_key": "sk-ant-made-up"}
PHOTO = b"\xff\xd8\xff\xe0 a made-up JPEG"


def fills(tool: str, form: dict[str, Any]) -> dict[str, Any]:
    """An OpenAI-style answer filling in the tool's form."""
    function = {"name": tool, "arguments": json.dumps(form)}
    return says(None, {"id": "f1", "type": "function", "function": function})


@pytest.fixture
def client(owner_client: TestClient) -> TestClient:
    owner_client.patch("/api/v1/profile", json={"timezone": "UTC"})
    return owner_client


def send(
    client: TestClient,
    path: str,
    model: FakeModel,
    *,
    photo: bytes = PHOTO,
    media: str = "image/jpeg",
    note: str | None = None,
):
    client.app.state.coach_post = model
    return client.post(
        f"/api/v1/coach/{path}",
        files={"photo": ("photo.jpg", photo, media)},
        data={"note": note} if note else {},
    )


def test_a_nutrition_label_becomes_a_new_food_to_check(client: TestClient):
    c = client
    c.put("/api/v1/coach/settings", json=OPENAI)
    label = {
        "name": "Oat bar",
        "brand": "Hillside",
        "serving": "1 bar (40 g)",
        "serving_g": 40,
        "calories": 172,
        "protein_g": 4.2,
        "carbs_g": 26.5,
        "fat_g": "6.1",
        "fiber_g": -2,
    }
    model = FakeModel(fills("fill_in_food", label))
    response = send(c, "read-label", model, note="the small bars")
    assert response.status_code == 200, response.text
    food = response.json()
    assert (food["name"], food["brand"], food["serving"], food["serving_g"]) == (
        "Oat bar",
        "Hillside",
        "1 bar (40 g)",
        40,
    )
    # Numbers as numbers, and nothing for what can't be.
    assert (food["calories"], food["carbs_g"], food["fat_g"], food["fiber_g"]) == (
        172,
        26.5,
        6.1,
        None,
    )
    url, _, body = model.requests[0]
    assert url == "http://models.example:11434/v1/chat/completions"
    text, image = body["messages"][1]["content"]
    assert text["text"] == "Read this nutrition label.\nThe person adds: the small bars"
    encoded = base64.b64encode(PHOTO).decode()
    assert image["image_url"]["url"] == f"data:image/jpeg;base64,{encoded}"
    assert body["tool_choice"]["function"]["name"] == "fill_in_food"
    assert c.get("/api/v1/foods").json() == []  # nothing saved


def test_a_supplement_label_read_by_anthropic(client: TestClient):
    c = client
    c.put("/api/v1/coach/settings", json=ANTHROPIC)
    read = {"name": "Magnesium glycinate", "brand": "Hillside", "dose": 2, "unit": "capsules"}
    model = FakeModel(
        {"content": [{"type": "tool_use", "id": "t1", "name": "fill_in_supplement", "input": read}]}
    )
    response = send(c, "read-supplement-label", model, media="image/png")
    assert response.status_code == 200, response.text
    supplement = response.json()
    assert (supplement["name"], supplement["dose"], supplement["unit"]) == (
        "Magnesium glycinate (Hillside)",
        2,
        "capsules",
    )
    assert (supplement["protein_g"], supplement["calories"]) == (None, None)
    url, headers, body = model.requests[0]
    assert (url, headers["x-api-key"]) == (
        "https://api.anthropic.com/v1/messages",
        "sk-ant-made-up",
    )
    image, text = body["messages"][0]["content"]
    assert image["source"] == {
        "type": "base64",
        "media_type": "image/png",
        "data": base64.b64encode(PHOTO).decode(),
    }
    assert text == {"type": "text", "text": "Read this supplement label."}
    assert body["tool_choice"] == {"type": "tool", "name": "fill_in_supplement"}


def test_a_meal_is_estimated_and_photos_are_checked(client: TestClient):
    c = client
    meal: dict[str, Any] = {
        "name": "Chicken, rice and broccoli",
        "calories": 640,
        "protein_g": 48,
        "carbs_g": 71.5,
        "fat_g": 14.2,
        "fiber_g": 6,
    }
    model = FakeModel(fills("estimate_meal", meal))
    assert send(c, "estimate-meal", model).status_code == 409  # no coach yet
    assert model.requests == []
    c.put("/api/v1/coach/settings", json=OPENAI)
    estimate = send(c, "estimate-meal", model).json()
    assert estimate == meal
    assert c.get("/api/v1/food-entries", params={"start": "2026-10-09"}).json() == []

    assert send(c, "estimate-meal", model, media="text/plain").status_code == 415
    too_big = send(c, "estimate-meal", model, photo=b"x" * (8 * 1024 * 1024 + 1))
    assert too_big.status_code == 413
    assert len(model.requests) == 1  # neither was sent

    down = send(c, "estimate-meal", FakeModel(CoachFailed("couldn't reach the model's server")))
    assert down.status_code == 502
    assert down.json()["detail"] == "Not read: couldn't reach the model's server"
    nameless = FakeModel(fills("estimate_meal", {"name": "Soup"}))
    unusable = send(c, "estimate-meal", nameless)
    assert unusable.json()["detail"] == "Not read: the model's answer couldn't be used"
