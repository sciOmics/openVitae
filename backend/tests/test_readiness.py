import datetime as dt

import pytest
from fastapi.testclient import TestClient

from openvitae.models import PlannedWorkout
from openvitae.services.planning import is_hard

TODAY = dt.date(2026, 9, 30)
URL = "/api/v1/insights/readiness"


@pytest.fixture
def client(owner_client: TestClient) -> TestClient:
    owner_client.patch("/api/v1/profile", json={"timezone": "UTC"})
    return owner_client


def days_ago(n: int) -> str:
    return (TODAY - dt.timedelta(days=n)).isoformat()


def history(client: TestClient, hrv: float, resting: float, sleep: float):
    """Five weeks of steady nights (HRV 48 to 56, resting 50 to 52, 7.5 h), then today's."""
    readings = []
    for n in range(35, 0, -1):
        readings += [
            {"metric": "hrv", "value": 48 + (n % 3) * 4, "date": days_ago(n)},
            {"metric": "resting_hr", "value": 50 + n % 3, "date": days_ago(n)},
            {"metric": "sleep_duration", "value": 7.5, "date": days_ago(n)},
        ]
    readings += [
        {"metric": "hrv", "value": hrv, "date": days_ago(0)},
        {"metric": "resting_hr", "value": resting, "date": days_ago(0)},
        {"metric": "sleep_duration", "value": sleep, "date": days_ago(0)},
    ]
    for start in range(0, len(readings), 100):
        batch = readings[start : start + 100]
        assert client.post("/api/v1/measurements", json=batch).status_code == 201


def plan(client: TestClient, *items: dict) -> list[str]:
    response = client.post("/api/v1/planned-workouts", json=list(items))
    assert response.status_code == 201, response.text
    return [p["id"] for p in response.json()]


def check(client: TestClient) -> dict:
    response = client.get(URL, params={"day": TODAY.isoformat()})
    assert response.status_code == 200, response.text
    return response.json()


def test_nothing_to_judge_by(client: TestClient):
    assert check(client) == {
        "date": TODAY.isoformat(),
        "verdict": None,
        "reasons": [],
        "suggestion": None,
    }


def test_good_nights_mean_go(client: TestClient):
    history(client, hrv=53, resting=51, sleep=7.8)
    result = check(client)
    assert result["verdict"] == "go"
    kinds = {r["kind"]: r for r in result["reasons"]}
    assert set(kinds) == {"hrv", "resting_hr", "sleep"}
    assert all(r["signal"] == "good" for r in result["reasons"])
    assert kinds["hrv"]["low"] < 53 < kinds["hrv"]["high"]
    assert kinds["sleep"]["usual"] == 7.5


def test_a_low_hrv_means_easy_and_moves_the_hard_session(client: TestClient):
    history(client, hrv=38, resting=51, sleep=7.4)
    intervals, easy = plan(
        client,
        {"date": days_ago(0), "type": "run", "title": "Intervals 6x800"},
        {"date": days_ago(-2), "type": "run", "tags": ["Easy"]},
    )
    result = check(client)
    assert result["verdict"] == "easy"
    hrv = next(r for r in result["reasons"] if r["kind"] == "hrv")
    assert hrv["signal"] == "caution" and hrv["value"] == 38
    assert result["suggestion"] == {
        "planned_id": intervals,
        "title": "Intervals 6x800",
        "kind": "swap",
        "to_date": days_ago(-2),
        "other_id": easy,
        "other_title": "Run",
    }


def test_three_cautions_or_an_illness_mean_rest(client: TestClient):
    history(client, hrv=38, resting=60, sleep=5.2)
    (long_run,) = plan(client, {"date": days_ago(0), "type": "run", "tags": ["Long run"]})
    plan(client, {"date": days_ago(-1), "type": "run", "tags": ["Intervals"]})
    result = check(client)
    assert result["verdict"] == "rest"
    assert sum(r["signal"] == "caution" for r in result["reasons"]) == 3
    # A rest day moves the hard session, past tomorrow's intervals.
    assert result["suggestion"] == {
        "planned_id": long_run,
        "title": "Run",
        "kind": "move",
        "to_date": days_ago(-2),
        "other_id": None,
        "other_title": None,
    }

    body = {"kind": "illness", "started_on": days_ago(2), "notes": "A cold"}
    assert client.post("/api/v1/symptoms", json=body).status_code == 201
    over = {
        "kind": "pain",
        "body_area": "knee",
        "started_on": days_ago(9),
        "resolved_on": days_ago(3),
    }
    assert client.post("/api/v1/symptoms", json=over).status_code == 201
    result = check(client)
    illness = [r for r in result["reasons"] if r["kind"] in ("illness", "pain")]
    assert illness == [
        {
            "kind": "illness",
            "signal": "stop",
            "value": None,
            "low": None,
            "high": None,
            "usual": None,
            "since": days_ago(2),
            "body_area": None,
            "severity": None,
        }
    ]


def test_an_ache_alone_means_easy_and_done_sessions_stay(client: TestClient):
    body = {"kind": "pain", "body_area": "knee", "severity": 4, "started_on": days_ago(1)}
    assert client.post("/api/v1/symptoms", json=body).status_code == 201
    (tempo,) = plan(client, {"date": days_ago(0), "type": "run", "tags": ["Tempo"]})
    result = check(client)
    assert result["verdict"] == "easy"
    assert result["reasons"][0]["body_area"] == "knee"
    # Nothing easier in the next days: move it to tomorrow.
    assert result["suggestion"]["kind"] == "move"
    assert result["suggestion"]["to_date"] == days_ago(-1)

    client.patch(f"/api/v1/planned-workouts/{tempo}", json={"manual_status": "done"})
    assert check(client)["suggestion"] is None


def test_a_sharp_rise_in_load_and_a_low_garmin_score(client: TestClient):
    for n in range(40, 7, -1):
        body = {"type": "run", "date": days_ago(n), "duration_s": 30 * 60, "rpe": 4, "extra": {}}
        assert client.post("/api/v1/activities", json=body).status_code == 201
    for n in range(7, 0, -1):
        body = {"type": "run", "date": days_ago(n), "duration_s": 75 * 60, "rpe": 7, "extra": {}}
        assert client.post("/api/v1/activities", json=body).status_code == 201
    reading = [{"metric": "training_readiness", "value": 31, "date": days_ago(0)}]
    assert client.post("/api/v1/measurements", json=reading).status_code == 201
    reasons = {r["kind"]: r for r in check(client)["reasons"]}
    assert reasons["load"]["signal"] == "caution" and reasons["load"]["value"] > 1.5
    assert reasons["garmin"] == {**reasons["garmin"], "signal": "caution", "value": 31}


@pytest.mark.parametrize(
    ("title", "tags", "hard"),
    [
        ("Long run", [], True),
        ("Hill repeats", [], True),
        ("Easy run", [], False),
        ("Shakeout", ["Race"], True),
        ("Long easy run", [], False),
        (None, ["Long run", "Recovery week"], True),
        ("Intervals", ["Easy"], False),
        ("Upper body", [], False),
        ("Open mat sparring", [], True),
    ],
)
def test_what_counts_as_a_hard_session(title, tags, hard):
    planned = PlannedWorkout(date=TODAY, type="run", title=title, tags=tags)
    assert is_hard(planned) is hard
