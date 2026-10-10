import datetime as dt
import uuid
from zoneinfo import ZoneInfo

from fastapi.testclient import TestClient

CREATINE = {"name": "Creatine", "dose": 5, "unit": "g"}
SHAKE = {
    "name": "Protein shake",
    "dose": 1,
    "unit": "scoop",
    "protein_g": 25,
    "calories": 120,
    "schedule": "training_days",
}


def add(client: TestClient, body: dict) -> dict:
    response = client.post("/api/v1/supplements", json=body)
    assert response.status_code == 201, response.text
    return response.json()


def take(client: TestClient, supplement: dict, **fields) -> dict:
    response = client.post(
        "/api/v1/supplements/intakes", json={"supplement_id": supplement["id"], **fields}
    )
    assert response.status_code in (200, 201), response.text
    return response.json()


def today(client: TestClient) -> dt.date:
    zone = client.get("/api/v1/profile").json()["timezone"]
    return dt.datetime.now(ZoneInfo(zone)).date()


def test_taking_defaults_to_the_usual_dose_today(owner_client: TestClient):
    creatine = add(owner_client, CREATINE)
    intake = take(owner_client, creatine)
    assert intake["amount"] == 5 and intake["unit"] == "g"
    assert intake["date"] == today(owner_client).isoformat()
    shake = add(owner_client, SHAKE)
    double = take(owner_client, shake, amount=2, date="2026-10-01", time="18:30")
    assert (double["amount"], double["date"], double["time"]) == (2, "2026-10-01", "18:30:00")


def test_day_view_and_undo(owner_client: TestClient):
    creatine = add(owner_client, CREATINE)
    add(owner_client, SHAKE)
    intake = take(owner_client, creatine)

    day = owner_client.get("/api/v1/supplements/day").json()
    items = {item["supplement"]["name"]: item for item in day["items"]}
    assert [i["id"] for i in items["Creatine"]["intakes"]] == [intake["id"]]
    assert items["Protein shake"]["intakes"] == []

    assert owner_client.delete(f"/api/v1/supplements/intakes/{intake['id']}").status_code == 204
    day = owner_client.get("/api/v1/supplements/day").json()
    assert all(item["intakes"] == [] for item in day["items"])


def test_streak_counts_consecutive_days(owner_client: TestClient):
    creatine = add(owner_client, CREATINE)
    now = today(owner_client)
    for back in (1, 2, 3, 5):  # yesterday and the two days before; a gap at 4
        take(owner_client, creatine, date=(now - dt.timedelta(days=back)).isoformat())
    listed = owner_client.get("/api/v1/supplements").json()[0]
    assert listed["streak_days"] == 3  # not taken yet today: the streak runs to yesterday
    take(owner_client, creatine)
    assert owner_client.get("/api/v1/supplements").json()[0]["streak_days"] == 4
    assert owner_client.get("/api/v1/supplements").json()[0]["last_taken_on"] == now.isoformat()


def test_only_daily_supplements_have_streaks(owner_client: TestClient):
    shake = add(owner_client, SHAKE)
    take(owner_client, shake)
    assert owner_client.get("/api/v1/supplements").json()[0]["streak_days"] is None


def test_retried_intake_is_not_counted_twice(owner_client: TestClient):
    creatine = add(owner_client, CREATINE)
    client_id = str(uuid.uuid4())
    take(owner_client, creatine, id=client_id)
    take(owner_client, creatine, id=client_id)
    assert len(owner_client.get("/api/v1/supplements/intakes").json()) == 1


def test_supplements_with_history_are_archived_not_deleted(owner_client: TestClient):
    creatine = add(owner_client, CREATINE)
    take(owner_client, creatine)
    assert owner_client.delete(f"/api/v1/supplements/{creatine['id']}").status_code == 409
    archived = owner_client.patch(
        f"/api/v1/supplements/{creatine['id']}", json={"archived": True}
    ).json()
    assert archived["archived"] is True
    assert owner_client.get("/api/v1/supplements/day").json()["items"] == []
    assert len(owner_client.get("/api/v1/supplements/intakes").json()) == 1  # history kept

    unused = add(owner_client, {"name": "Vitamin D", "dose": 1000, "unit": "IU"})
    assert owner_client.delete(f"/api/v1/supplements/{unused['id']}").status_code == 204


def test_names_are_unique_and_values_checked(owner_client: TestClient):
    add(owner_client, CREATINE)
    assert owner_client.post("/api/v1/supplements", json=CREATINE).status_code == 409
    bad_dose = {**CREATINE, "name": "Other", "dose": 0}
    assert owner_client.post("/api/v1/supplements", json=bad_dose).status_code == 422
    stranger = {"supplement_id": str(uuid.uuid4())}
    assert owner_client.post("/api/v1/supplements/intakes", json=stranger).status_code == 422


WHEY_BARCODE = "5012345678900"


def test_a_barcode_finds_your_supplement_or_fills_in_a_new_one(owner_client: TestClient):
    from openvitae.services.food_lookup import LookupFailed

    c = owner_client
    whey = {
        "product_name": "Whey protein",
        "brands": "Hillside, Other",
        "serving_size": "1 scoop (32 g)",
        "serving_quantity": "32",
        "nutriments": {"energy-kcal_100g": 380, "proteins_100g": 75},
    }
    creatine = {"product_name": "Creatine", "serving_size": "5 g", "serving_quantity": 5}
    capsules = {"product_name": "Vitamin D3", "serving_size": "2 capsules"}
    answers: list = [
        {"status": 1, "product": product} for product in (whey, creatine, capsules)
    ] + [{"status": 0}, LookupFailed("couldn't be reached")]
    asked: list[str] = []

    def lookup(url: str):
        asked.append(url)
        answer = answers.pop(0)
        if isinstance(answer, LookupFailed):
            raise answer
        return answer

    c.app.state.food_lookup_get = lookup
    found = c.get(f"/api/v1/supplements/barcode/{WHEY_BARCODE}").json()
    assert found["supplement"] is None
    draft = found["found"]
    assert (draft["name"], draft["dose"], draft["unit"]) == ("Whey protein (Hillside)", 1, "scoop")
    # A scoop's worth, from the numbers per 100 g.
    assert (draft["protein_g"], draft["calories"], draft["barcode"]) == (24, 121.6, WHEY_BARCODE)
    saved = add(c, draft)
    mine = c.get(f"/api/v1/supplements/barcode/{WHEY_BARCODE}").json()
    assert mine["supplement"]["id"] == saved["id"] and len(asked) == 1  # yours: not asked again

    plain = c.get("/api/v1/supplements/barcode/0012345678905").json()["found"]
    assert (plain["dose"], plain["unit"], plain["protein_g"], plain["calories"]) == (
        5,
        "g",
        None,
        None,
    )
    vitamins = c.get("/api/v1/supplements/barcode/0012345678912").json()["found"]
    assert (vitamins["name"], vitamins["dose"], vitamins["unit"]) == ("Vitamin D3", 2, "capsules")
    assert c.get("/api/v1/supplements/barcode/0012345678929").status_code == 404
    unreachable = c.get("/api/v1/supplements/barcode/0012345678936")
    assert unreachable.status_code == 502
    assert unreachable.json()["detail"] == "Open Food Facts couldn't be reached"
    assert c.post("/api/v1/supplements", json={**CREATINE, "barcode": "12-34"}).status_code == 422
