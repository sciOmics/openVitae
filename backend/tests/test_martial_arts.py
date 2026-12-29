"""Martial arts: mat time per week, and the training since the latest rank."""

import datetime as dt

import pytest
from fastapi.testclient import TestClient

END = dt.date(2026, 9, 30)  # a Wednesday


@pytest.fixture
def client(owner_client: TestClient) -> TestClient:
    owner_client.patch("/api/v1/profile", json={"timezone": "UTC", "week_start": "monday"})
    return owner_client


def rank(client: TestClient, activity_type: str, title: str, day: dt.date) -> dict:
    body = {"date": day.isoformat(), "kind": "rank", "title": title, "activity_type": activity_type}
    response = client.post("/api/v1/milestones", json=body)
    assert response.status_code == 201, response.text
    return response.json()


def session(client: TestClient, activity_type: str, day: dt.date, minutes: float | None):
    body = {"type": activity_type, "date": day.isoformat(), "extra": {}}
    if minutes is not None:
        body["duration_s"] = minutes * 60
    assert client.post("/api/v1/activities", json=body).status_code == 201


def martial_arts(client: TestClient, start: str) -> dict:
    params = {"start": start, "end": END.isoformat()}
    response = client.get("/api/v1/insights/martial-arts", params=params)
    assert response.status_code == 200, response.text
    return response.json()


def test_mat_time_per_week_and_since_the_latest_rank(client: TestClient):
    rank(client, "bjj", "Yellow belt", dt.date(2025, 11, 8))
    current = rank(client, "bjj", "Yellow belt, 1 stripe", dt.date(2026, 9, 16))
    # Not a rank: doesn't change the current one.
    client.post(
        "/api/v1/milestones",
        json={
            "date": "2026-09-20",
            "kind": "membership",
            "title": "New gym",
            "activity_type": "bjj",
        },
    )
    session(client, "bjj", dt.date(2026, 6, 1), 60)  # before the period
    session(client, "bjj", dt.date(2026, 9, 16), 90)  # the day of the promotion
    session(client, "bjj", dt.date(2026, 9, 18), 60)
    session(client, "muay_thai", dt.date(2026, 9, 22), 60)
    session(client, "bjj", dt.date(2026, 9, 29), 75)
    session(client, "bjj", dt.date(2026, 9, 30), None)  # no time recorded
    session(client, "run", dt.date(2026, 9, 29), 30)  # not a martial art

    result = martial_arts(client, "2026-09-14")
    weeks = {w["week_start"]: w for w in result["weeks"]}
    assert list(weeks) == ["2026-09-14", "2026-09-21", "2026-09-28"]
    assert (weeks["2026-09-14"]["sessions"], weeks["2026-09-14"]["mat_s"]) == (2, 150 * 60)
    assert weeks["2026-09-21"]["by_discipline"] == {"muay_thai": 3600}
    assert (weeks["2026-09-28"]["sessions"], weeks["2026-09-28"]["mat_s"]) == (2, 75 * 60)

    bjj, muay_thai = result["disciplines"]  # the most recently trained first
    assert (bjj["discipline"], bjj["name"]) == ("bjj", "Brazilian jiu-jitsu")
    assert (bjj["sessions"], bjj["untimed_sessions"], bjj["mat_s"]) == (4, 1, 225 * 60)
    assert (bjj["total_mat_s"], bjj["last_session"]) == (285 * 60, "2026-09-30")
    assert (bjj["rank"], bjj["rank_milestone_id"]) == ("Yellow belt, 1 stripe", current["id"])
    assert (bjj["promoted_on"], bjj["days_since_promotion"]) == ("2026-09-16", 14)
    # Counted from the day it was awarded, as the milestone counts it.
    assert (bjj["sessions_since_promotion"], bjj["mat_s_since_promotion"]) == (4, 225 * 60)
    milestones = {m["id"]: m for m in client.get("/api/v1/milestones").json()}
    assert milestones[current["id"]]["sessions"] == 4
    assert muay_thai["rank"] is None and muay_thai["sessions_since_promotion"] is None


def test_a_rank_without_training_and_your_own_martial_arts(client: TestClient):
    judo = client.post(
        "/api/v1/activity-types", json={"name": "Judo", "category": "martial_arts"}
    ).json()
    climbing = client.post("/api/v1/activity-types", json={"name": "Climbing"}).json()
    session(client, judo["key"], dt.date(2026, 9, 2), 60)
    session(client, climbing["key"], dt.date(2026, 9, 3), 120)
    rank(client, "muay_thai", "Grade 2", dt.date(2026, 4, 11))
    rank(client, climbing["key"], "Grade 5", dt.date(2026, 4, 11))  # not a martial art

    result = martial_arts(client, "2026-08-31")
    assert [d["discipline"] for d in result["disciplines"]] == [judo["key"], "muay_thai"]
    own, muay_thai = result["disciplines"]
    assert (own["name"], own["mat_s"], own["rank"]) == ("Judo", 3600, None)
    assert (muay_thai["rank"], muay_thai["sessions"], muay_thai["last_session"]) == (
        "Grade 2",
        0,
        None,
    )
    assert muay_thai["days_since_promotion"] == (END - dt.date(2026, 4, 11)).days
    assert sum(w["mat_s"] for w in result["weeks"]) == 3600


def test_nothing_logged(client: TestClient):
    result = martial_arts(client, "2026-09-01")
    assert result["disciplines"] == []
    assert all(w["sessions"] == 0 for w in result["weeks"])
