"""Saved meals: foods often eaten together, logged in one go."""

import uuid

from fastapi.testclient import TestClient


def food(client: TestClient, **fields) -> dict:
    response = client.post("/api/v1/foods", json=fields)
    assert response.status_code == 201, response.text
    return response.json()


def test_a_saved_meal_follows_its_foods_and_keeps_its_own_numbers(owner_client: TestClient):
    oats = food(owner_client, name="Rolled oats", serving="1/2 cup", calories=150, protein_g=5)
    body = {
        "name": "Usual breakfast",
        "items": [
            {"food_id": oats["id"], "servings": 2},
            {"name": "Coffee with milk", "calories": 40, "protein_g": 2},
        ],
    }
    created = owner_client.post("/api/v1/saved-meals", json=body)
    assert created.status_code == 201, created.text
    meal = created.json()
    assert [(i["name"], i["servings"], i["calories"]) for i in meal["items"]] == [
        ("Rolled oats", 2, 300),
        ("Coffee with milk", 1, 40),
    ]
    assert (meal["calories"], meal["protein_g"]) == (340, 12)

    # A corrected food changes the meal; a deleted one leaves its numbers behind.
    owner_client.patch(f"/api/v1/foods/{oats['id']}", json={"calories": 160})
    (listed,) = owner_client.get("/api/v1/saved-meals").json()
    assert listed["items"][0]["calories"] == 320
    owner_client.delete(f"/api/v1/foods/{oats['id']}")
    (listed,) = owner_client.get("/api/v1/saved-meals").json()
    assert (listed["items"][0]["food_id"], listed["items"][0]["calories"]) == (None, 300)

    renamed = {"name": "Weekday breakfast", "items": body["items"][1:]}
    updated = owner_client.put(f"/api/v1/saved-meals/{meal['id']}", json=renamed).json()
    assert (updated["name"], len(updated["items"])) == ("Weekday breakfast", 1)
    assert owner_client.delete(f"/api/v1/saved-meals/{meal['id']}").status_code == 204
    assert owner_client.get("/api/v1/saved-meals").json() == []


def test_a_saved_meal_needs_foods_it_can_use(owner_client: TestClient):
    def save(items):
        return owner_client.post("/api/v1/saved-meals", json={"name": "Lunch", "items": items})

    assert save([]).status_code == 422
    assert save([{"name": "No calories"}]).status_code == 422
    assert save([{"food_id": str(uuid.uuid4())}]).status_code == 404
