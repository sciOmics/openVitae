"""The chart builder's series, and the charts kept from it."""

import pytest
from fastapi.testclient import TestClient


@pytest.fixture
def client(owner_client: TestClient) -> TestClient:
    owner_client.patch("/api/v1/profile", json={"timezone": "UTC", "week_start": "monday"})
    return owner_client


def series(client: TestClient, key: str, **params) -> dict:
    response = client.get("/api/v1/charts/series", params={"series": key, **params})
    assert response.status_code == 200, response.text
    return response.json()


def log(client: TestClient, day: str, type: str = "run", **fields) -> None:
    body = {"type": type, "date": day, "extra": {}, **fields}
    assert client.post("/api/v1/activities", json=body).status_code == 201


def test_a_metric_is_each_days_average(client: TestClient):
    client.post(
        "/api/v1/measurements",
        json=[
            {"metric": "resting_hr", "value": 52, "date": "2026-09-02"},
            {"metric": "resting_hr", "value": 55, "date": "2026-09-02", "time": "21:00"},
            {"metric": "resting_hr", "value": 50, "date": "2026-09-05"},
            {"metric": "resting_hr", "value": 61, "date": "2026-08-01"},  # before the range
        ],
    )
    result = series(client, "measurement:resting_hr", start="2026-09-01", end="2026-09-30")
    assert (result["label"], result["unit"], result["kind"]) == (
        "Resting heart rate",
        "bpm",
        "measurement",
    )
    assert result["points"] == [
        {"date": "2026-09-02", "value": 53.5},
        {"date": "2026-09-05", "value": 50},
    ]


def test_training_totals_per_week_month_or_day(client: TestClient):
    log(client, "2026-09-01", distance_m=8000, duration_s=2700, rpe=4)  # a Tuesday
    log(client, "2026-09-03", distance_m=12_000, duration_s=4000, rpe=6, elevation_gain_m=150)
    log(client, "2026-09-16", "trail_run", distance_m=15_000, duration_s=6000, rpe=7)
    log(client, "2026-09-17", "bjj", duration_s=5400, rpe=8)
    range_ = {"start": "2026-08-31", "end": "2026-09-20"}

    runs = series(client, "training:distance:type:run", **range_)
    assert (runs["label"], runs["unit"], runs["bucket"]) == ("Distance: Run", "m", "week")
    # Every week of the range, empty ones included.
    assert runs["points"] == [
        {"date": "2026-08-31", "value": 20_000},
        {"date": "2026-09-07", "value": 0},
        {"date": "2026-09-14", "value": 0},
    ]
    endurance = series(client, "training:distance:category:endurance", **range_)
    assert [p["value"] for p in endurance["points"]] == [20_000, 0, 15_000]
    load = series(client, "training:load:all", bucket="month", **range_)
    assert load["label"] == "Load: all training"
    assert load["points"] == [{"date": "2026-09-01", "value": 180 + 400 + 700 + 720}]
    sessions = series(
        client, "training:sessions:all", bucket="day", start="2026-09-01", end="2026-09-03"
    )
    assert [p["value"] for p in sessions["points"]] == [1, 0, 1]
    climb = series(client, "training:elevation:type:run", **range_)
    assert climb["points"][0]["value"] == 150
    time = series(client, "training:duration:category:martial_arts", **range_)
    assert (time["label"], time["points"][-1]["value"]) == ("Time: Martial arts", 5400)


def test_all_of_history_starts_at_the_first_session(client: TestClient):
    log(client, "2026-09-09", distance_m=5000)
    result = series(client, "training:distance:all", start="1970-01-01", end="2026-09-20")
    assert [p["date"] for p in result["points"]] == ["2026-09-07", "2026-09-14"]


def test_unknown_series_are_refused(client: TestClient):
    for key in (
        "measurement:shoe_size",
        "training:distance:type:unicycling",
        "training:distance:category:hobbies",
        "training:speed:all",
        "running",
    ):
        response = client.get("/api/v1/charts/series", params={"series": key})
        assert response.status_code == 422, key


def test_charts_are_kept_by_name(client: TestClient):
    spec = {"series": ["measurement:hrv", "training:load:all"], "range": "365", "smoothing": 7}
    first = client.post("/api/v1/charts", json={"name": "Recovery and load", "spec": spec})
    assert first.status_code == 201
    chart = first.json()
    assert chart["spec"] == {**spec, "start": None, "end": None, "bucket": "week"}
    client.post(
        "/api/v1/charts",
        json={"name": "Body weight", "spec": {"series": ["measurement:body_weight"]}},
    )
    assert [c["name"] for c in client.get("/api/v1/charts").json()] == [
        "Body weight",
        "Recovery and load",
    ]

    too_many = {"series": ["measurement:hrv"] * 4}
    assert client.post("/api/v1/charts", json={"name": "Busy", "spec": too_many}).status_code == 422
    custom = {
        "series": ["training:sessions:all"],
        "range": "custom",
        "start": "2026-01-01",
        "end": "2026-06-30",
    }
    changed = client.patch(
        f"/api/v1/charts/{chart['id']}", json={"name": "Sessions", "spec": custom}
    )
    assert changed.status_code == 200
    assert changed.json()["spec"]["start"] == "2026-01-01" and changed.json()["name"] == "Sessions"
    assert client.patch(f"/api/v1/charts/{chart['id']}", json={"spec": None}).status_code == 422
    assert client.delete(f"/api/v1/charts/{chart['id']}").status_code == 204
    assert [c["name"] for c in client.get("/api/v1/charts").json()] == ["Body weight"]
