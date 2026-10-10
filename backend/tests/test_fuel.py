import uuid

from fastapi.testclient import TestClient

GEL = {"category": "gel", "brand": "Trailfuel", "name": "Energy gel", "flavor": "Ginger"}


def add(client: TestClient, **body) -> dict:
    response = client.post("/api/v1/fuel", json=body)
    assert response.status_code == 201, response.text
    return response.json()


def test_the_fuel_library(owner_client: TestClient):
    c = owner_client
    gel = add(c, **GEL, serving="1 gel", carbs_g=25, sodium_mg=50, caffeine_mg=75, calories=100)
    add(c, category="drink_mix", name="Electrolyte mix", carbs_g=40, sodium_mg=600)
    add(c, category="gel", brand="Atlas", name="Caffeine gel")
    listed = c.get("/api/v1/fuel").json()
    # By category, then brand (none first) and name.
    assert [(p["category"], p["brand"]) for p in listed] == [
        ("drink_mix", None),
        ("gel", "Atlas"),
        ("gel", "Trailfuel"),
    ]
    assert gel["buy_again"] is None and gel["archived"] is False

    url = f"/api/v1/fuel/{gel['id']}"
    rated = c.patch(url, json={"rating": 4, "buy_again": True, "caffeine_mg": None}).json()
    assert (rated["rating"], rated["buy_again"], rated["caffeine_mg"]) == (4, True, None)
    assert c.patch(url, json={"rating": 6}).status_code == 422
    assert c.patch(url, json={"name": None}).status_code == 422
    # Grams typed as milligrams are refused.
    assert c.post("/api/v1/fuel", json={"name": "X", "carbs_g": 25_000}).status_code == 422
    assert c.delete(url).status_code == 204
    assert c.delete(f"/api/v1/fuel/{uuid.uuid4()}").status_code == 404
