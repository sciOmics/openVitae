import datetime as dt

import pytest
from fastapi.testclient import TestClient

from .recordings import fit_activity
from .test_recordings import upload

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


def test_the_week_against_the_four_before(client: TestClient):
    monday = dt.date(2026, 9, 28)
    log(client, monday, 50, 6)  # a run, 10 km below
    client.patch(
        f"/api/v1/activities/{client.get('/api/v1/activities').json()[0]['id']}",
        json={"distance_m": 10_000},
    )
    log(client, monday + dt.timedelta(days=2), 60, 7, type="bjj")
    log(client, monday + dt.timedelta(days=3), 30, None, type="yoga")
    for week in range(1, 5):  # four weeks before: one 5 km run each
        response = client.post(
            "/api/v1/activities",
            json={
                "type": "run",
                "date": (monday - dt.timedelta(weeks=week)).isoformat(),
                "duration_s": 1800,
                "distance_m": 5000,
                "rpe": 5,
                "extra": {},
            },
        )
        assert response.status_code == 201
    client.post(
        "/api/v1/planned-workouts",
        json=[
            {"date": monday.isoformat(), "type": "run"},
            {"date": (monday + dt.timedelta(days=5)).isoformat(), "type": "run"},
        ],
    )
    client.post(
        "/api/v1/measurements",
        json=[
            {"metric": "hrv", "value": 50, "date": (monday - dt.timedelta(days=3)).isoformat()},
            {"metric": "hrv", "value": 44, "date": (monday + dt.timedelta(days=1)).isoformat()},
            {"metric": "hrv", "value": 46, "date": (monday + dt.timedelta(days=2)).isoformat()},
        ],
    )
    client.post(
        "/api/v1/symptoms",
        json={
            "kind": "pain",
            "body_area": "Left calf",
            "severity": 3,
            "started_on": (monday - dt.timedelta(days=10)).isoformat(),
        },
    )

    # Any day of the week gives that week.
    report = client.get(
        "/api/v1/insights/week", params={"start": (monday + dt.timedelta(days=4)).isoformat()}
    ).json()
    assert (report["start"], report["end"]) == ("2026-09-28", "2026-10-04")
    assert report["sessions"] == 3 and report["unrated"] == 1
    assert report["duration_s"] == 140 * 60
    assert [c["category"] for c in report["by_category"]] == [
        "martial_arts",
        "endurance",
        "mobility",
    ]
    assert report["run_distance_m"] == 10_000 and report["run_distance_before_m"] == 5000
    assert report["longest_run_m"] == 10_000
    assert report["load"] == 6 * 50 + 7 * 60 and report["load_before"] == 5 * 30
    assert (report["planned"], report["planned_done"]) == (2, 1)
    hrv = next(n for n in report["numbers"] if n["metric"] == "hrv")
    assert (hrv["this_week"], hrv["before"]) == (45, 50)
    [calf] = report["symptoms"]
    assert calf["body_area"] == "Left calf" and calf["resolved_on"] is None


def test_what_came_before_a_symptom(client: TestClient):
    onset = dt.date(2026, 9, 21)
    shoes = client.post(
        "/api/v1/gear",
        json={"name": "Old trainers", "initial_distance_m": 600_000, "retire_at_m": 700_000},
    ).json()

    def run(day: dt.date, metres: int, terrain: str):
        body = {
            "type": "run",
            "date": day.isoformat(),
            "distance_m": metres,
            "duration_s": metres * 0.33,
            "rpe": 5,
            "terrain": terrain,
            "gear_id": shoes["id"],
            "extra": {},
        }
        assert client.post("/api/v1/activities", json=body).status_code == 201

    for week in range(3, 11):  # the eight weeks before the last two: 8 km a week on roads
        run(onset - dt.timedelta(weeks=week), 8000, "road")
    for day in (1, 4, 8, 11):  # the two weeks before: 40 km, on trails
        run(onset - dt.timedelta(days=day), 10_000, "trail")
    symptom = client.post(
        "/api/v1/symptoms",
        json={
            "kind": "pain",
            "body_area": "Right shin",
            "severity": 4,
            "started_on": onset.isoformat(),
            "resolved_on": "2026-09-28",
        },
    ).json()

    context = client.get(f"/api/v1/insights/symptoms/{symptom['id']}").json()
    assert context["symptom"]["body_area"] == "Right shin"
    before, usual = context["before"], context["usual"]
    assert before["run_distance_m"] == 20_000 and usual["run_distance_m"] == 8000
    assert before["terrain"] == {"trail": 20_000} and usual["terrain"] == {"road": 8000}
    assert before["longest_run_m"] == 10_000
    assert context["load_ratio"] > 1.3  # a sharp rise
    [gear] = context["gear"]
    assert (gear["name"], gear["runs"], gear["distance_m"]) == ("Old trainers", 4, 40_000)
    assert gear["total_distance_m"] == 600_000 + 8 * 8000 + 40_000
    weeks = context["weeks"]
    assert weeks[-1]["week_start"] <= "2026-09-28" and len(weeks) >= 13
    assert sum(w["run_distance_m"] for w in weeks) == 104_000


def test_strength_trends_count_sets_and_spot_new_bests(client: TestClient):
    from .test_strength import UPPER_A, log_workout, make_template, sets_from

    template = make_template(client, "Upper A", UPPER_A)
    # Three weeks in a row, the dumbbells getting heavier and the hang longer each week.
    for week, (load, hold) in enumerate([(18, 30), (19, 35), (20, 40)]):
        day = dt.date(2026, 9, 14) + dt.timedelta(weeks=week)
        log_workout(
            client,
            template,
            sets_from(template, **{"0": {"load_kg": load}, "2": {"duration_s": hold}}),
            date=day.isoformat(),
        )
    trends = client.get(
        "/api/v1/insights/strength", params={"end": "2026-10-01"}
    ).json()  # a Thursday: this week has had its workout
    weeks = {w["week_start"]: w for w in trends["weeks"]}
    assert weeks["2026-09-28"] == {
        "week_start": "2026-09-28",
        "sessions": 1,
        "sets": 3,
        "by_category": {"push": 1, "pull": 2},
        # Bench press, upright row and dead hang: their main muscles count 1, the others half.
        "by_muscle": {
            "chest": 1,
            "front_delts": 0.5,
            "triceps": 0.5,
            "side_delts": 1,
            "traps": 0.5,
            "forearms": 1,
            "lats": 0.5,
        },
    }
    assert trends["unmapped_sets"] == 0
    assert len(trends["weeks"]) == 12 and trends["weeks_in_a_row"] == 3
    kinds = {(r["exercise"], r["kind"], r["date"]) for r in trends["records"]}
    assert ("Dumbbell bench press", "heaviest", "2026-09-28") in kinds
    assert ("Dumbbell bench press", "e1rm", "2026-09-21") in kinds
    assert ("Dead hang", "longest_hold", "2026-09-28") in kinds
    latest = trends["records"][0]
    assert latest["date"] == "2026-09-28" and latest["value"] > latest["previous"]


def test_sets_per_muscle_follow_the_library(client: TestClient):
    from .test_strength import exercises, log_workout, make_template, sets_from

    library = exercises(client)
    pigeon = library["Pigeon pose"]  # a stretch: nothing to count, and not missing either
    sled = {"name": "Sled push", "category": "legs", "load": "none", "counts": "distance"}
    own = client.post("/api/v1/exercises", json=sled).json()
    assert own["muscles"] == [] and own["secondary_muscles"] == []
    refused = client.patch(f"/api/v1/exercises/{own['id']}", json={"muscles": ["wings"]})
    assert refused.status_code == 422
    template = make_template(
        client,
        "Legs",
        [
            ("Sled push", {"distance_m": 20}),
            ("Sled push", {"distance_m": 20}),
            (pigeon["name"], {"duration_s": 60}),
        ],
    )
    log_workout(client, template, sets_from(template), date="2026-09-29")
    params = {"end": "2026-10-01"}
    trends = client.get("/api/v1/insights/strength", params=params).json()
    assert trends["unmapped_sets"] == 2 and trends["weeks"][-1]["by_muscle"] == {}

    # Saying what it trains (repeats are dropped) counts its sets from then on.
    body = {"muscles": ["quads", "glutes", "quads"], "secondary_muscles": ["calves"]}
    updated = client.patch(f"/api/v1/exercises/{own['id']}", json=body).json()
    assert updated["muscles"] == ["quads", "glutes"]
    trends = client.get("/api/v1/insights/strength", params=params).json()
    assert trends["unmapped_sets"] == 0
    assert trends["weeks"][-1]["by_muscle"] == {"quads": 2, "glutes": 2, "calves": 1}


def test_running_predictions_volume_and_efficiency(client: TestClient):
    def run(days_ago: int, metres: int, seconds: int, hr: int):
        body = {
            "type": "run",
            "date": (TODAY - dt.timedelta(days=days_ago)).isoformat(),
            "distance_m": metres,
            "duration_s": seconds,
            "avg_hr": hr,
            "extra": {},
        }
        assert client.post("/api/v1/activities", json=body).status_code == 201

    run(21, 10_000, 3000, 150)  # 10 km in 50:00
    run(14, 18_000, 6300, 140)  # a long run
    run(7, 5000, 1380, 165)  # 5 km in 23:00
    result = client.get("/api/v1/insights/running", params={"end": TODAY.isoformat()}).json()
    predictions = {p["label"]: p for p in result["predictions"]}
    assert predictions["5 km"]["seconds"] == 1380  # the 5 km itself
    assert predictions["10 km"]["seconds"] == pytest.approx(1380 * 2**1.06, abs=1)
    assert predictions["Marathon"]["from_distance_m"] == 10_000  # the 5 km is too short for it
    assert len(result["weeks"]) == 27  # 26 weeks back, partly
    assert sum(w["distance_m"] for w in result["weeks"]) == 33_000
    assert max(w["longest_m"] or 0 for w in result["weeks"]) == 18_000
    points = result["efficiency"]
    assert [p["date"] for p in points] == sorted(p["date"] for p in points) and len(points) == 3
    assert points[0]["efficiency"] == pytest.approx((10_000 / 50) / 150, abs=0.001)


def test_a_session_without_an_effort_is_estimated_from_its_heart_rate(client: TestClient):
    c = client
    c.patch("/api/v1/profile", json={"max_hr": 196})
    # Recorded, without an effort: 130 to 149 bpm over 30 minutes, 630 s below 137 (zone 2,
    # counted as effort 3) and the rest in zone 3 (effort 5).
    start = dt.datetime(2026, 10, 6, 7, tzinfo=dt.UTC)
    upload(c, ("easy.fit", fit_activity(seconds=1800, start=start)))
    # Logged by hand with only its average heart rate (zone 3), and one with nothing to go on.
    ride = {"type": "bike", "date": "2026-10-07", "duration_s": 3600, "avg_hr": 149}
    c.post("/api/v1/activities", json={**ride, "extra": {}})
    yoga = {"type": "yoga", "date": "2026-10-08", "duration_s": 1800}
    c.post("/api/v1/activities", json={**yoga, "extra": {}})

    def week():
        return c.get("/api/v1/insights/week", params={"start": "2026-10-06"}).json()

    recorded = 630 / 60 * 3 + 1170 / 60 * 5
    assert (week()["load"], week()["estimated"], week()["unrated"]) == (recorded + 5 * 60, 2, 1)
    span = {"start": "2026-10-05", "end": "2026-10-11"}
    [this] = [w for w in c.get("/api/v1/insights/load", params=span).json()["weeks"]]
    assert (this["load"], this["estimated"], this["unrated"]) == (recorded + 5 * 60, 2, 1)
    series = "training:load:all"
    chart = c.get("/api/v1/charts/series", params={"series": series, **span, "bucket": "week"})
    assert chart.json()["points"][-1]["value"] == recorded + 5 * 60

    # Without a maximum heart rate, or a birth date to estimate it from, nothing is estimated.
    c.patch("/api/v1/profile", json={"max_hr": None})
    assert (week()["load"], week()["estimated"], week()["unrated"]) == (0, 0, 3)
