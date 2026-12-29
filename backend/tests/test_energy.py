"""Energy balance: intake, the watch's estimate of energy burned, and the weight trend."""

import datetime as dt

import pytest
from fastapi.testclient import TestClient

from openvitae.analysis import adaptive_expenditure, slope_per_day

D = dt.date


def test_the_slope_and_what_was_burned():
    assert slope_per_day([1, 2, 3], [10, 12, 14]) == pytest.approx(2)
    assert slope_per_day([5, 5], [1, 2]) is None
    # Eating 2,400 a day while losing 0.2 kg a week means burning about 220 more.
    assert adaptive_expenditure(2400, -0.2 / 7) == pytest.approx(2620)


@pytest.fixture
def client(owner_client: TestClient) -> TestClient:
    owner_client.patch("/api/v1/profile", json={"timezone": "UTC"})
    return owner_client


RANGE = {"start": "2026-09-03", "end": "2026-09-30"}


def log_days(client: TestClient, days: int, skip: set[int] = frozenset()) -> None:
    for n in range(days):
        if n in skip:
            continue
        day = (D(2026, 9, 3) + dt.timedelta(days=n)).isoformat()
        entry = {"date": day, "meal": "dinner", "name": "Dinner", "calories": 2400}
        assert client.post("/api/v1/food-entries", json=entry).status_code == 201


def test_burned_is_worked_out_from_intake_and_the_weight_trend(client: TestClient):
    c = client
    log_days(c, 28, skip={4, 11, 18, 25})  # 24 of 28 days logged
    weights = [
        ("2026-09-03", 91.5),
        ("2026-09-10", 91.3),
        ("2026-09-17", 91.1),
        ("2026-09-24", 90.9),
    ]
    c.post(
        "/api/v1/measurements",
        json=[{"metric": "body_weight", "value": v, "date": d} for d, v in weights]
        + [
            {"metric": "energy_out", "value": 2700, "date": f"2026-09-{n:02d}"}
            for n in range(3, 31)
        ],
    )
    balance = c.get("/api/v1/nutrition/energy", params=RANGE).json()
    days = {d["date"]: d for d in balance["days"]}
    assert len(days) == 28
    assert (days["2026-09-03"]["intake"], days["2026-09-07"]["intake"]) == (2400, None)
    assert days["2026-09-12"]["burned"] == 2700
    assert days["2026-09-03"]["weight_trend"] == 91.5 and days["2026-09-04"]["weight_trend"] is None
    assert days["2026-09-24"]["weight_trend"] < days["2026-09-17"]["weight_trend"] < 91.5

    estimate = balance["estimate"]
    assert balance["missing"] is None
    assert (estimate["first"], estimate["last"]) == ("2026-09-03", "2026-09-30")
    assert (estimate["logged_days"], estimate["intake"], estimate["watch"]) == (24, 2400, 2700)
    assert estimate["weight_change_kg"] == pytest.approx(-0.8)
    assert estimate["burned"] == 2620


def test_an_estimate_needs_most_days_logged_and_some_weigh_ins(client: TestClient):
    c = client
    log_days(c, 28, skip=set(range(0, 28, 3)))  # 18 of 28
    balance = c.get("/api/v1/nutrition/energy", params=RANGE).json()
    assert (
        balance["estimate"] is None
        and "at least 21 of the last 28 days (18 so far)" in balance["missing"]
    )

    log_days(c, 28, skip=set(range(1, 28, 3)) | set(range(2, 28, 3)))  # fills the gaps
    c.post(
        "/api/v1/measurements",
        json=[{"metric": "body_weight", "value": 91.3, "date": "2026-09-10"}],
    )
    balance = c.get("/api/v1/nutrition/energy", params=RANGE).json()
    assert "Weigh in on at least 4 days" in balance["missing"]


def test_today_isnt_over(client: TestClient):
    yesterday = dt.datetime.now(dt.UTC).date() - dt.timedelta(days=1)  # the profile's zone
    # A start relative to today: a fixed one would pass the 400-day limit one day.
    start = (yesterday - dt.timedelta(days=30)).isoformat()
    balance = client.get(
        "/api/v1/nutrition/energy", params={"start": start, "end": "2099-01-01"}
    ).json()
    assert balance["days"][-1]["date"] <= yesterday.isoformat()
