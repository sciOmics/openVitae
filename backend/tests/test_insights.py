import datetime as dt

import pytest
from fastapi.testclient import TestClient

TODAY = dt.date(2026, 9, 30)


@pytest.fixture
def client(owner_client: TestClient) -> TestClient:
    owner_client.patch("/api/v1/profile", json={"timezone": "UTC", "week_start": "monday"})
    return owner_client


def log(client: TestClient, day: dt.date, minutes: float, rpe: int | None, type: str = "run"):
    body = {"type": type, "date": day.isoformat(), "duration_s": minutes * 60, "extra": {}}
    if rpe is not None:
        body["rpe"] = rpe
    response = client.post("/api/v1/activities", json=body)
    assert response.status_code == 201, response.text


def test_load_counts_effort_times_minutes_across_sports(client: TestClient):
    start = TODAY - dt.timedelta(days=13)
    log(client, TODAY - dt.timedelta(days=40), 30, 5)  # history before the range
    log(client, TODAY, 50, 6)
    log(client, TODAY, 60, 8, type="bjj")
    log(client, TODAY - dt.timedelta(days=1), 45, None)  # no effort: can't count
    log(client, TODAY - dt.timedelta(days=8), 30, 4, type="strength")
    series = client.get(
        "/api/v1/insights/load", params={"start": start.isoformat(), "end": TODAY.isoformat()}
    ).json()
    days = {d["date"]: d for d in series["days"]}
    assert len(days) == 14
    assert days[TODAY.isoformat()]["load"] == 6 * 50 + 8 * 60
    assert days[(TODAY - dt.timedelta(days=1)).isoformat()]["load"] == 0
    today = days[TODAY.isoformat()]
    assert today["acute"] > today["chronic"] > 0
    assert today["ratio"] == pytest.approx(today["acute"] / today["chronic"], abs=0.01)

    this_week, last_week = series["weeks"][-1], series["weeks"][-2]
    assert this_week["week_start"] == "2026-09-28"  # a Monday
    assert this_week["load"] == 780 and this_week["sessions"] == 3 and this_week["unrated"] == 1
    assert this_week["by_category"] == {"endurance": 300, "martial_arts": 480}
    assert last_week["by_category"] == {"strength": 120}


def test_the_load_ratio_waits_for_four_weeks_of_history(client: TestClient):
    log(client, TODAY - dt.timedelta(days=10), 40, 6)
    series = client.get("/api/v1/insights/load", params={"end": TODAY.isoformat()}).json()
    assert all(day["ratio"] is None for day in series["days"])
    assert len(series["days"]) == 183  # 26 weeks by default


def test_recovery_has_a_normal_range_from_the_weeks_before(client: TestClient):
    readings = []
    for n in range(40):
        day = TODAY - dt.timedelta(days=39 - n)
        readings.append({"metric": "hrv", "value": 44 + (n % 3) * 4, "date": day.isoformat()})
        readings.append({"metric": "resting_hr", "value": 51 + n % 2, "date": day.isoformat()})
    for batch in (readings[:60], readings[60:]):
        assert client.post("/api/v1/measurements", json=batch).status_code == 201
    result = client.get(
        "/api/v1/insights/recovery",
        params={"start": (TODAY - dt.timedelta(days=39)).isoformat(), "end": TODAY.isoformat()},
    ).json()
    hrv = next(m for m in result if m["metric"] == "hrv")
    assert hrv["name"] == "Heart rate variability" and hrv["better"] == "up"
    first, last = hrv["points"][0], hrv["points"][-1]
    assert first["normal_low"] is None  # nothing to compare with yet
    assert last["normal_low"] < 48 < last["normal_high"]
    assert last["average_7d"] == pytest.approx(48, abs=1)
    resting = next(m for m in result if m["metric"] == "resting_hr")
    assert len(resting["points"]) == 40 and resting["better"] == "down"
