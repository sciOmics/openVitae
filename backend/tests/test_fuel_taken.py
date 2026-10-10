"""Fuel taken during activities, and how it adds up."""

import uuid

import pytest
from fastapi.testclient import TestClient


@pytest.fixture
def client(owner_client: TestClient) -> TestClient:
    owner_client.patch("/api/v1/profile", json={"timezone": "UTC"})
    return owner_client


def setup(client: TestClient) -> tuple[dict, dict, dict]:
    run = {"type": "run", "date": "2026-10-03", "duration_s": 7200, "distance_m": 21_000}
    run = client.post("/api/v1/activities", json={**run, "extra": {}}).json()
    gel = {
        "category": "gel",
        "brand": "Trailfuel",
        "name": "Gel",
        "flavor": "Lemon",
        "carbs_g": 25,
        "sodium_mg": 50,
        "caffeine_mg": 40,
        "calories": 100,
    }
    gel = client.post("/api/v1/fuel", json=gel).json()
    mix = {
        "category": "drink_mix",
        "name": "Drink mix",
        "carbs_g": 30,
        "sodium_mg": 300,
        "calories": 120,
    }
    mix = client.post("/api/v1/fuel", json=mix).json()
    return run, gel, mix


def take(client: TestClient, activity: dict, **body) -> dict:
    response = client.post(f"/api/v1/activities/{activity['id']}/fuel", json=body)
    assert response.status_code == 201, response.text
    return response.json()


def test_fuel_taken_adds_up_with_rates_an_hour(client: TestClient):
    c = client
    run, gel, mix = setup(c)
    take(c, run, fuel_id=gel["id"], minute=80)
    take(c, run, fuel_id=gel["id"], minute=40)
    taken_id = str(uuid.uuid4())
    take(c, run, id=taken_id, fuel_id=mix["id"], servings=1.5, minute=60)
    fuel = take(c, run, id=taken_id, fuel_id=mix["id"], servings=1.5, minute=60)  # a retry
    assert [(i["minute"], i["name"]) for i in fuel["items"]] == [
        (40, "Trailfuel Gel · Lemon"),
        (60, "Drink mix"),
        (80, "Trailfuel Gel · Lemon"),
    ]
    assert fuel["items"][1]["carbs_g"] == 45 and fuel["items"][1]["sodium_mg"] == 450
    assert fuel["totals"] == {"carbs_g": 95, "sodium_mg": 550, "caffeine_mg": 80, "calories": 380}
    # Over two hours.
    assert (fuel["carbs_g_per_hour"], fuel["sodium_mg_per_hour"]) == (48, 275)

    # Without a product: a name and what's known.
    banana = take(c, run, name="Banana", carbs_g=27, minute=95)
    assert banana["items"][-1]["name"] == "Banana"
    assert c.post(f"/api/v1/activities/{run['id']}/fuel", json={"minute": 5}).status_code == 422

    # Deleting the product keeps what was taken.
    c.delete(f"/api/v1/fuel/{gel['id']}")
    kept = c.get(f"/api/v1/activities/{run['id']}/fuel").json()
    assert kept["totals"]["carbs_g"] == 122 and kept["items"][0]["fuel_id"] is None
    removed = c.delete(f"/api/v1/activities/{run['id']}/fuel/{kept['items'][0]['id']}").json()
    assert len(removed["items"]) == 3


def test_fuel_counts_toward_the_days_food(client: TestClient):
    c = client
    run, gel, _ = setup(c)
    take(c, run, fuel_id=gel["id"], servings=2)
    c.post(
        "/api/v1/food-entries",
        json={"date": "2026-10-03", "meal": "dinner", "name": "Pasta", "calories": 760},
    )
    [day] = c.get("/api/v1/nutrition", params={"start": "2026-10-03"}).json()["days"]
    assert day["fuel"] == [
        {"name": "Trailfuel Gel · Lemon", "servings": 2, "calories": 200, "carbs_g": 50}
    ]
    assert (day["total"]["calories"], day["total"]["carbs_g"]) == (960, 50)


def test_an_unknown_activity(client: TestClient):
    missing = client.get(f"/api/v1/activities/{uuid.uuid4()}/fuel")
    assert missing.status_code == 404
