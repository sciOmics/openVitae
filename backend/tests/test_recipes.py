"""Recipes: their numbers add up from the ingredients and follow the foods in them."""

import pytest
from fastapi.testclient import TestClient


@pytest.fixture
def client(owner_client: TestClient) -> TestClient:
    owner_client.patch("/api/v1/profile", json={"timezone": "UTC"})
    return owner_client


def food(client: TestClient, **fields) -> dict:
    response = client.post("/api/v1/foods", json=fields)
    assert response.status_code == 201, response.text
    return response.json()


def recipe(client: TestClient, **fields) -> dict:
    response = client.post("/api/v1/recipes", json=fields)
    assert response.status_code == 201, response.text
    return response.json()


def numbers(item: dict) -> tuple:
    return tuple(item[n] for n in ("calories", "protein_g", "carbs_g", "fat_g", "fiber_g"))


@pytest.fixture
def soup(client: TestClient) -> dict:
    lentils = food(
        client,
        name="Red lentils",
        serving="1/4 cup",
        serving_g=48,
        calories=170,
        protein_g=12.9,
        carbs_g=29.6,
        fat_g=0.6,
        fiber_g=5.2,
    )
    tomatoes = food(
        client,
        name="Crushed tomatoes",
        serving="1 can",
        calories=90,
        protein_g=4.4,
        carbs_g=19.6,
        fat_g=0.8,
    )
    oil = food(client, name="Olive oil", serving="1 tbsp", calories=120, fat_g=13.6)
    return recipe(
        client,
        name="Lentil soup",
        serving="1 bowl",
        makes=5,
        ingredients=[
            {"food_id": lentils["id"], "servings": 4},
            {"food_id": tomatoes["id"]},
            {"food_id": oil["id"], "servings": 1.5},
            {"name": "Stock cube", "calories": 10, "protein_g": 0.6},
        ],
    )


def test_a_serving_adds_up_from_the_ingredients(client: TestClient, soup: dict):
    assert (soup["makes"], soup["serving"]) == (5, "1 bowl")
    lentils, tomatoes, oil, cube = soup["ingredients"]
    assert (lentils["name"], lentils["serving"], lentils["servings"]) == (
        "Red lentils",
        "1/4 cup",
        4,
    )
    assert numbers(lentils) == (680, 51.6, 118.4, 2.4, 20.8)
    assert numbers(tomatoes) == (90, 4.4, 19.6, 0.8, None)
    assert numbers(oil) == (180, None, None, 20.4, None)
    assert (cube["food_id"], cube["serving"], cube["calories"]) == (None, None, 10)
    # Unknown amounts count as none, unless no ingredient has them.
    assert numbers(soup) == (192, 11.3, 27.6, 4.7, 4.2)

    # It's a food like any other, logged by the serving.
    [listed] = [f for f in client.get("/api/v1/foods").json() if f["makes"]]
    assert (listed["id"], listed["calories"], listed["serving"]) == (soup["id"], 192, "1 bowl")
    eaten = client.post(
        "/api/v1/food-entries",
        json={"date": "2026-10-08", "meal": "dinner", "food_id": soup["id"], "servings": 2},
    ).json()
    assert (eaten["name"], eaten["calories"], eaten["protein_g"]) == ("Lentil soup", 384, 22.6)
    assert client.get(f"/api/v1/recipes/{lentils['food_id']}").status_code == 404


def test_recipes_follow_their_foods_however_deep(client: TestClient, soup: dict):
    c = client
    oil_id = soup["ingredients"][2]["food_id"]
    lunch = recipe(
        c,
        name="Lunch box",
        makes=2,
        ingredients=[
            {"food_id": soup["id"], "servings": 2},
            {"name": "Apple", "calories": 95},
        ],
    )
    feast = recipe(
        c,
        name="Feast",
        makes=1,
        ingredients=[{"food_id": soup["id"]}, {"food_id": lunch["id"]}],
    )
    eaten = c.post(
        "/api/v1/food-entries",
        json={"date": "2026-10-08", "meal": "lunch", "food_id": soup["id"], "servings": 2},
    ).json()

    assert c.patch(f"/api/v1/foods/{oil_id}", json={"calories": 124}).status_code == 200
    by_name = {r["name"]: r for r in c.get("/api/v1/recipes").json()}
    assert by_name["Lentil soup"]["calories"] == 193.2
    assert by_name["Lunch box"]["calories"] == 240.7
    assert by_name["Feast"]["calories"] == 433.9
    # What was eaten keeps its numbers.
    [kept] = c.get("/api/v1/food-entries", params={"start": "2026-10-08"}).json()
    assert (kept["id"], kept["calories"]) == (eaten["id"], 384)

    # The feast catches up after the lunch box, which has the soup in it too.
    c.patch(f"/api/v1/foods/{oil_id}", json={"calories": 132})
    assert c.get(f"/api/v1/recipes/{lunch['id']}").json()["calories"] == 243.1
    assert c.get(f"/api/v1/recipes/{feast['id']}").json()["calories"] == 438.7

    # Renamed foods are renamed in the recipes too.
    c.patch(f"/api/v1/foods/{soup['id']}", json={"name": "Red lentil soup"})
    assert c.get(f"/api/v1/recipes/{lunch['id']}").json()["ingredients"][0]["name"] == (
        "Red lentil soup"
    )
    # A recipe's numbers come from its ingredients, not by hand.
    by_hand = c.patch(f"/api/v1/foods/{soup['id']}", json={"calories": 100})
    assert by_hand.status_code == 422


def test_a_recipe_cant_go_in_itself_or_be_too_much(client: TestClient, soup: dict):
    c = client
    lunch = recipe(c, name="Lunch box", makes=2, ingredients=[{"food_id": soup["id"]}])
    body = {"name": "Lentil soup", "makes": 5, "ingredients": [{"food_id": lunch["id"]}]}
    looped = c.put(f"/api/v1/recipes/{soup['id']}", json=body)
    assert looped.status_code == 422
    assert looped.json()["detail"] == (
        "Lunch box has Lentil soup in it, so it can't go in Lentil soup"
    )
    body["ingredients"] = [{"food_id": soup["id"]}]
    itself = c.put(f"/api/v1/recipes/{soup['id']}", json=body)
    assert itself.json()["detail"] == "Lentil soup can't go in itself"
    # Nothing changed.
    assert len(c.get(f"/api/v1/recipes/{soup['id']}").json()["ingredients"]) == 4

    oil_id = soup["ingredients"][2]["food_id"]
    shot = {"name": "Oil shot", "makes": 1, "ingredients": [{"food_id": oil_id, "servings": 100}]}
    too_much = c.post("/api/v1/recipes", json=shot)
    assert too_much.status_code == 422
    assert too_much.json()["detail"] == (
        "A serving of Oil shot comes to over 10,000 kcal: make it more servings"
    )
    # Nor can a food change push a recipe over.
    c.put(f"/api/v1/recipes/{lunch['id']}", json={**shot, "makes": 2, "name": "Oil shots"})
    assert c.patch(f"/api/v1/foods/{oil_id}", json={"calories": 300}).status_code == 422
    assert c.get(f"/api/v1/recipes/{lunch['id']}").json()["calories"] == 6000
    assert c.post("/api/v1/recipes", json={**shot, "ingredients": []}).status_code == 422
    assert c.post("/api/v1/recipes", json={**shot, "ingredients": [{}]}).status_code == 422


def test_deleting_keeps_what_was_in_recipes(client: TestClient, soup: dict):
    c = client
    oil_id = soup["ingredients"][2]["food_id"]
    lunch = recipe(c, name="Lunch box", makes=2, ingredients=[{"food_id": soup["id"]}])
    assert c.delete(f"/api/v1/foods/{oil_id}").status_code == 204
    after = c.get(f"/api/v1/recipes/{soup['id']}").json()
    oil = after["ingredients"][2]
    assert (oil["food_id"], oil["name"], oil["calories"]) == (None, "Olive oil", 180)
    assert after["calories"] == 192

    # Saved again as it is, it stays the same.
    again = c.put(f"/api/v1/recipes/{soup['id']}", json=after).json()
    assert numbers(again) == numbers(after)

    assert c.delete(f"/api/v1/recipes/{soup['id']}").status_code == 204
    kept = c.get(f"/api/v1/recipes/{lunch['id']}").json()
    assert (kept["ingredients"][0]["food_id"], kept["calories"]) == (None, 96)
    assert [r["name"] for r in c.get("/api/v1/recipes").json()] == ["Lunch box"]
    assert c.get(f"/api/v1/recipes/{soup['id']}").status_code == 404
