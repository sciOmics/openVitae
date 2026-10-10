import uuid

import pytest
from fastapi.testclient import TestClient

from openvitae.analysis import exponential_trend


def weigh_in(client: TestClient, *items):
    response = client.post("/api/v1/measurements", json=list(items))
    assert response.status_code == 201, response.text
    return response.json()


def test_trend_smooths_noise_and_follows_shifts():
    days = [0, 1, 2, 3, 4, 5]
    noisy = [21.0, 26.7, 20.8, 21.4, 20.9, 21.1]  # one bioimpedance outlier
    trend = exponential_trend(days, noisy, half_life_days=7)
    assert trend[0] == 21.0
    assert max(trend) < 21.6  # the 26.7 spike barely moves it
    # After a long gap, a new reading counts for most of the trend.
    late = exponential_trend([0, 60], [80.0, 75.0], half_life_days=7)
    assert late[1] == pytest.approx(75.0, abs=0.05)


def test_same_day_readings_still_move_the_trend():
    trend = exponential_trend([0.3, 0.3], [80.0, 82.0], half_life_days=7)
    assert 80.0 < trend[1] < 82.0


def test_weigh_in_saves_weight_and_body_fat_together(owner_client: TestClient):
    saved = weigh_in(
        owner_client,
        {"metric": "body_weight", "value": 72.34, "date": "2026-10-09", "time": "06:30"},
        {"metric": "body_fat", "value": 21.3, "date": "2026-10-09", "time": "06:30"},
    )
    assert [m["metric"] for m in saved] == ["body_weight", "body_fat"]
    assert saved[0]["time"] == "06:30:00"
    listed = owner_client.get("/api/v1/measurements", params={"metric": "body_fat"}).json()
    assert [m["value"] for m in listed] == [21.3]


@pytest.mark.parametrize(
    "item",
    [
        {"metric": "body_fat", "value": 95},
        {"metric": "resting_hr", "value": 5},
        {"metric": "body_weight", "value": 7234},  # a misplaced decimal point
        {"metric": "blood_sugar", "value": 5},  # not a known metric
    ],
)
def test_implausible_or_unknown_values_are_rejected(owner_client: TestClient, item):
    response = owner_client.post("/api/v1/measurements", json=[{**item, "date": "2026-10-09"}])
    assert response.status_code == 422


def test_series_includes_trend_and_respects_the_window(owner_client: TestClient):
    values = [73.0, 71.9, 72.1, 71.4, 71.2, 71.5]
    weigh_in(
        owner_client,
        *[
            {"metric": "body_weight", "value": v, "date": f"2026-05-{4 + i:02d}"}
            for i, v in enumerate(values)
        ],
    )
    full = owner_client.get("/api/v1/measurements/series", params={"metric": "body_weight"}).json()
    assert [p["value"] for p in full["points"]] == values
    assert full["points"][-1]["trend"] == pytest.approx(
        exponential_trend(list(range(6)), values)[-1]
    )

    window = owner_client.get(
        "/api/v1/measurements/series", params={"metric": "body_weight", "start": "2026-05-07"}
    ).json()
    assert len(window["points"]) == 3
    # Earlier readings still shape the trend inside the window.
    assert window["points"][-1]["trend"] == full["points"][-1]["trend"]


def test_update_and_delete(owner_client: TestClient):
    [reading] = weigh_in(owner_client, {"metric": "resting_hr", "value": 58, "date": "2026-10-05"})
    url = f"/api/v1/measurements/{reading['id']}"
    assert owner_client.patch(url, json={"value": 60}).json()["value"] == 60
    assert owner_client.patch(url, json={"value": 500}).status_code == 422
    moved = owner_client.patch(url, json={"date": "2026-09-12", "time": "07:00"}).json()
    assert (moved["date"], moved["time"]) == ("2026-09-12", "07:00:00")
    assert owner_client.delete(url).status_code == 204
    assert owner_client.get("/api/v1/measurements").json() == []


def test_create_with_client_ids_is_idempotent(owner_client: TestClient):
    item = {"id": str(uuid.uuid4()), "metric": "hrv", "value": 47, "date": "2026-10-05"}
    weigh_in(owner_client, item)
    weigh_in(owner_client, item)
    assert len(owner_client.get("/api/v1/measurements").json()) == 1


def test_metrics_are_listed(owner_client: TestClient):
    metrics = {m["key"]: m for m in owner_client.get("/api/v1/metrics").json()}
    assert metrics["body_weight"]["unit"] == "kg"
    assert metrics["hrv"]["better"] == "up"


def test_readings_without_a_time_zone_use_the_profiles(owner_client: TestClient):
    owner_client.patch("/api/v1/profile", json={"timezone": "America/New_York"})
    first, second = weigh_in(
        owner_client,
        {"metric": "hrv", "value": 47, "date": "2026-10-05", "timezone": "Europe/Paris"},
        {"metric": "hrv", "value": 45, "date": "2026-10-06"},
    )
    assert first["timezone"] == "Europe/Paris"
    assert second["timezone"] == "America/New_York"


def test_summary_has_each_metric_latest_and_trend(owner_client: TestClient):
    import datetime as dt
    from zoneinfo import ZoneInfo

    zone = owner_client.get("/api/v1/profile").json()["timezone"]
    today = dt.datetime.now(ZoneInfo(zone)).date()
    days = lambda n: str(today - dt.timedelta(days=n))  # noqa: E731
    weigh_in(
        owner_client,
        {"metric": "resting_hr", "value": 58, "date": days(2)},
        {"metric": "body_weight", "value": 74.0, "date": days(90)},
        {"metric": "body_weight", "value": 73.0, "date": days(45)},
        {"metric": "body_weight", "value": 72.0, "date": days(1)},
    )
    summary = {s["metric"]: s for s in owner_client.get("/api/v1/measurements/summary").json()}
    assert list(summary) == ["body_weight", "resting_hr"]  # catalog order, only with readings
    weight = summary["body_weight"]
    assert (weight["latest_value"], weight["latest_date"]) == (72.0, days(1))
    assert 72.0 < weight["trend"] < 73.0
    assert weight["change_30d"] < 0  # going down
    assert summary["resting_hr"]["change_30d"] is None  # nothing from a month ago
