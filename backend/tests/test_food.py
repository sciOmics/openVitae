"""The food log: foods, what was eaten, and daily totals against targets."""

import datetime as dt
import uuid

import pytest
from fastapi.testclient import TestClient


@pytest.fixture
def client(owner_client: TestClient) -> TestClient:
    owner_client.patch("/api/v1/profile", json={"timezone": "UTC"})
    return owner_client


OATS = {
    "name": "Rolled oats",
    "serving": "1/2 cup",
    "serving_g": 40,
    "calories": 152,
    "protein_g": 5.4,
    "carbs_g": 27.3,
    "fat_g": 2.7,
    "fiber_g": 4.2,
}


def food(client: TestClient, **fields) -> dict:
    response = client.post("/api/v1/foods", json=fields)
    assert response.status_code == 201, response.text
    return response.json()


def eat(client: TestClient, **fields) -> dict:
    response = client.post("/api/v1/food-entries", json=fields)
    assert response.status_code == 201, response.text
    return response.json()


def test_foods_are_found_by_name_or_brand(client: TestClient):
    c = client
    oats = food(c, **OATS)
    food(
        c,
        name="Oat milk",
        brand="Riverside Dairy",
        serving="1 cup",
        calories=121,
        barcode="0123456789012",
    )
    food(c, name="Old jam", calories=48, archived=True)
    assert [f["name"] for f in c.get("/api/v1/foods").json()] == ["Oat milk", "Rolled oats"]
    assert [f["name"] for f in c.get("/api/v1/foods", params={"q": "riverside"}).json()] == [
        "Oat milk"
    ]
    assert len(c.get("/api/v1/foods", params={"archived": True}).json()) == 3
    assert (oats["source"], oats["serving_g"]) == ("manual", 40)
    bad = c.post("/api/v1/foods", json={"name": "Odd", "calories": 10, "barcode": "12-34"})
    assert bad.status_code == 422


def test_eating_copies_the_numbers_so_later_changes_dont_rewrite_history(client: TestClient):
    c = client
    oats = food(c, **OATS)
    breakfast = eat(c, date="2026-10-08", meal="breakfast", food_id=oats["id"], servings=1.5)
    assert breakfast["name"] == "Rolled oats"
    assert (breakfast["calories"], breakfast["protein_g"], breakfast["fiber_g"]) == (228, 8.1, 6.3)

    c.patch(f"/api/v1/foods/{oats['id']}", json={"calories": 999})
    [kept] = c.get("/api/v1/food-entries", params={"start": "2026-10-08"}).json()
    assert kept["calories"] == 228
    # Changing the servings scales the numbers.
    doubled = c.patch(f"/api/v1/food-entries/{kept['id']}", json={"servings": 3}).json()
    assert (doubled["calories"], doubled["protein_g"]) == (456, 16.2)
    # Deleting the food keeps what was eaten.
    assert c.delete(f"/api/v1/foods/{oats['id']}").status_code == 204
    [after] = c.get("/api/v1/food-entries", params={"start": "2026-10-08"}).json()
    assert (after["food_id"], after["calories"]) == (None, 456)


def test_quick_entries_and_retries(client: TestClient):
    c = client
    assert (
        c.post("/api/v1/food-entries", json={"date": "2026-10-08", "meal": "lunch"}).status_code
        == 422
    )
    entry_id = str(uuid.uuid4())
    quick = {
        "id": entry_id,
        "date": "2026-10-08",
        "meal": "lunch",
        "name": "Burrito",
        "calories": 830,
    }
    first = eat(c, **{**quick, "protein_g": 37})
    again = eat(c, **{**quick, "protein_g": 37})  # a retried request
    assert first["id"] == again["id"] == entry_id
    eat(c, date="2026-10-08", meal="breakfast", name="Coffee", calories=4)
    entries = c.get("/api/v1/food-entries", params={"start": "2026-10-08"}).json()
    assert [(e["meal"], e["name"]) for e in entries] == [
        ("breakfast", "Coffee"),
        ("lunch", "Burrito"),
    ]
    assert c.delete(f"/api/v1/food-entries/{entry_id}").status_code == 204


def test_recent_foods_most_often_first(client: TestClient):
    c = client
    oats = food(c, **OATS)
    banana = food(c, name="Banana", serving="1 medium", calories=105, carbs_g=27)
    # "Recent" means the last 60 days, so the entries are dated from today.
    days = [(dt.date.today() - dt.timedelta(days=n)).isoformat() for n in (3, 2, 1)]
    for day in days:
        eat(c, date=day, meal="breakfast", food_id=oats["id"], servings=1)
    eat(c, date=days[-1], meal="snack", food_id=banana["id"], servings=2)
    recent = c.get("/api/v1/foods/recent").json()
    assert [(r["food"]["name"], r["times"], r["servings"], r["meal"]) for r in recent] == [
        ("Rolled oats", 3, 1, "breakfast"),
        ("Banana", 1, 2, "snack"),
    ]


def test_daily_totals_count_shakes_and_show_targets(client: TestClient):
    c = client
    c.patch(
        "/api/v1/profile",
        json={"calorie_target": 2600, "protein_target_g": 140, "carbs_target_g": 320},
    )
    oats = food(c, **OATS)
    eat(c, date="2026-10-08", meal="breakfast", food_id=oats["id"], servings=2)
    eat(c, date="2026-10-08", meal="dinner", name="Stir fry", calories=640, protein_g=33, fat_g=21)
    shake = c.post(
        "/api/v1/supplements",
        json={"name": "Whey", "dose": 1, "unit": "scoop", "protein_g": 24, "calories": 117},
    ).json()
    creatine = c.post(
        "/api/v1/supplements", json={"name": "Creatine", "dose": 5, "unit": "g"}
    ).json()
    c.post(
        "/api/v1/supplements/intakes",
        json={"supplement_id": shake["id"], "date": "2026-10-08", "amount": 1.5},
    )
    c.post(
        "/api/v1/supplements/intakes", json={"supplement_id": creatine["id"], "date": "2026-10-08"}
    )

    result = c.get("/api/v1/nutrition", params={"start": "2026-10-07", "end": "2026-10-08"}).json()
    assert result["targets"] == {"calories": 2600, "protein_g": 140, "carbs_g": 320, "fat_g": None}
    empty, day = result["days"]
    assert (empty["date"], empty["entries"], empty["total"]["calories"]) == ("2026-10-07", 0, 0)
    assert day["entries"] == 2
    assert day["food"] == {
        "calories": 944,
        "protein_g": 43.8,
        "carbs_g": 54.6,
        "fat_g": 26.4,
        "fiber_g": 8.4,
    }
    # One and a half scoops of whey; creatine has no nutrition to count.
    assert day["supplements"] == [
        {"name": "Whey", "amount": 1.5, "unit": "scoop", "calories": 175.5, "protein_g": 36}
    ]
    assert (day["total"]["calories"], day["total"]["protein_g"]) == (1119.5, 79.8)

    cleared = c.patch("/api/v1/profile", json={"calorie_target": None}).json()
    assert cleared["calorie_target"] is None
    assert c.patch("/api/v1/profile", json={"calorie_target": 50}).status_code == 422


BAR = "4006381333931"
OFF_BAR = {
    "status": 1,
    "product": {
        "code": BAR,
        "product_name": "Granola bar",
        "brands": "Hillside, Other Brand",
        "serving_size": "1 bar (40 g)",
        "serving_quantity": "40",
        "nutriments": {
            "energy-kcal_serving": 180,
            "proteins_serving": 3.2,
            "carbohydrates_serving": 27,
            "fat_serving": 6.4,
            "fiber_serving": 2.1,
            "energy-kcal_100g": 450,
        },
    },
}


class FakeLookup:
    def __init__(self, *answers):
        self.answers = list(answers)
        self.urls: list[str] = []

    def __call__(self, url: str):
        from openvitae.services.food_lookup import LookupFailed

        self.urls.append(url)
        answer = self.answers.pop(0)
        if isinstance(answer, LookupFailed):
            raise answer
        return answer


def test_a_barcode_is_looked_up_then_kept_as_your_food(client: TestClient):
    c = client
    lookup = FakeLookup(OFF_BAR)
    c.app.state.food_lookup_get = lookup
    result = c.get(f"/api/v1/foods/barcode/{BAR}").json()
    assert result["food"] is None
    found = result["found"]
    assert (found["name"], found["brand"], found["serving"], found["serving_g"]) == (
        "Granola bar",
        "Hillside",
        "1 bar (40 g)",
        40,
    )
    assert (found["calories"], found["protein_g"], found["fat_g"]) == (180, 3.2, 6.4)
    assert (found["barcode"], found["source"]) == (BAR, "openfoodfacts")
    assert lookup.urls[0].startswith(f"https://world.openfoodfacts.org/api/v2/product/{BAR}.json")

    saved = food(c, **found)
    assert saved["source"] == "openfoodfacts"
    again = c.get(f"/api/v1/foods/barcode/{BAR}").json()
    assert again["food"]["id"] == saved["id"] and len(lookup.urls) == 1  # yours: not asked again


def test_barcodes_known_per_100_g_unknown_or_unreachable(client: TestClient):
    from openvitae.services.food_lookup import LookupFailed

    c = client
    per_100 = {
        "status": 1,
        "product": {
            "product_name": "Rice",
            "nutriments": {"energy-kcal_100g": 360, "carbohydrates_100g": 79},
        },
    }
    c.app.state.food_lookup_get = FakeLookup(
        per_100, {"status": 0}, None, LookupFailed("couldn't be reached")
    )
    rice = c.get("/api/v1/foods/barcode/0012345678905").json()["found"]
    assert (rice["serving"], rice["serving_g"], rice["calories"], rice["carbs_g"]) == (
        "100 g",
        100,
        360,
        79,
    )
    assert c.get("/api/v1/foods/barcode/0012345678912").status_code == 404
    assert c.get("/api/v1/foods/barcode/0012345678929").status_code == 404
    unreachable = c.get("/api/v1/foods/barcode/0012345678936")
    assert unreachable.status_code == 502 and "couldn't be reached" in unreachable.json()["detail"]
    assert c.get("/api/v1/foods/barcode/12ab").status_code == 422


USDA_RESULTS = {
    "foods": [
        {
            "fdcId": 1,
            "description": "RICE, WHITE, LONG-GRAIN, COOKED",
            "dataType": "SR Legacy",
            "foodNutrients": [
                {"nutrientId": 1008, "value": 130},
                {"nutrientId": 1003, "value": 2.7},
                {"nutrientId": 1005, "value": 28.2},
                {"nutrientId": 1004, "value": 0.3},
            ],
        },
        {
            "fdcId": 2,
            "description": "Rice cake, plain",
            "foodNutrients": [
                {"nutrientId": 1062, "value": 1623},
                {"nutrientId": 1003, "value": 8.2},
            ],
        },
        {"fdcId": 3, "description": "Rice, no numbers", "foodNutrients": []},
    ]
}


def test_generic_foods_are_found_in_usda_per_100_g(client: TestClient):
    from openvitae.services.food_lookup import LookupFailed

    c = client
    lookup = FakeLookup(USDA_RESULTS, LookupFailed("couldn't be reached"))
    c.app.state.food_lookup_get = lookup
    found = c.get("/api/v1/foods/search-usda", params={"q": "rice"}).json()
    assert [(f["name"], f["calories"], f["serving"], f["source"]) for f in found] == [
        ("Rice, white, long-grain, cooked", 130, "100 g", "usda"),
        ("Rice cake, plain", 387.9, "100 g", "usda"),  # from kilojoules
    ]
    assert found[0]["carbs_g"] == 28.2 and found[0]["fiber_g"] is None
    assert "query=rice" in lookup.urls[0] and "api_key=DEMO_KEY" in lookup.urls[0]
    down = c.get("/api/v1/foods/search-usda", params={"q": "rice"})
    assert down.status_code == 502 and down.json()["detail"].startswith("USDA FoodData Central")
    assert c.get("/api/v1/foods/search-usda", params={"q": "r"}).status_code == 422
