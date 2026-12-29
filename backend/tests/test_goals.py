import datetime as dt

import pytest
from fastapi.testclient import TestClient

from openvitae.models import Exercise, User
from openvitae.services.goals import (
    MilestoneSpan,
    milestone_windows,
    projected_date,
    projected_time,
    toward,
)

from .test_strength import UPPER_A, log_workout, make_template, sets_from


def add_goal(client: TestClient, **body) -> dict:
    response = client.post("/api/v1/goals", json=body)
    assert response.status_code == 201, response.text
    return response.json()


def test_progress_maths():
    assert toward(22, 20, 18, lower_is_better=True) == 0.5
    assert toward(22, 17, 18, lower_is_better=True) == 1.0
    assert toward(27, 28.5, 30, lower_is_better=False) == 0.5
    assert toward(22, 23, 18, lower_is_better=True) == 0.0  # going the wrong way
    # A run counts toward a shorter distance at its pace, but not toward a longer one.
    assert projected_time(12_000, 3540, 10_000) == pytest.approx(2950)
    assert projected_time(9_800, 2940, 10_000) == pytest.approx(3000)  # GPS slack
    assert projected_time(5_000, 1320, 10_000) is None


def test_a_metric_goal_follows_the_smoothed_trend(owner_client: TestClient):
    c = owner_client
    # Readings 60 days apart, so the trend all but reaches each one.
    readings = [("2026-01-05", 28.4), ("2026-03-06", 26.1), ("2026-05-05", 22.8)]
    c.post(
        "/api/v1/measurements",
        json=[{"metric": "body_fat", "value": v, "date": d} for d, v in readings],
    )
    common = {"kind": "metric", "metric": "body_fat", "direction": "at_most"}
    reached = add_goal(
        c, title="Body fat 24.7%", target_value=24.7, start_date="2026-01-01", **common
    )
    assert reached["start_value"] == 28.4
    assert reached["current"] == pytest.approx(22.8, abs=0.05)
    assert (reached["achieved_on"], reached["fraction"]) == ("2026-05-05", 1.0)

    lower = add_goal(
        c, title="Body fat 22.6%", target_value=22.6, start_date="2026-01-01", **common
    )
    assert lower["achieved_on"] is None
    assert lower["fraction"] == pytest.approx((28.4 - 22.8) / (28.4 - 22.6), abs=0.01)
    # Readings before the start date don't count.
    later = add_goal(c, title="Later", target_value=22.6, start_date="2026-04-01", **common)
    assert later["start_value"] == pytest.approx(22.8, abs=0.05)


def test_projections_follow_the_rate_of_the_last_four_weeks():
    start = dt.date(2026, 3, 1)
    # Down 0.05 a day for 40 days: from 81 to 79.
    points = [(start + dt.timedelta(days=n), 81 - n * 0.05) for n in range(41)]
    last = points[-1][0]
    assert projected_date(points, 77, lower_is_better=True) == last + dt.timedelta(days=40)
    assert projected_date(points, 83, lower_is_better=False) is None  # heading the other way
    assert projected_date(points, 80, lower_is_better=True) is None  # already there
    assert projected_date(points[:10], 77, lower_is_better=True) is None  # too little to tell
    assert projected_date(points, 1, lower_is_better=True) is None  # years away


def test_a_metric_goal_projects_when_it_will_be_reached(owner_client: TestClient):
    c = owner_client
    start = dt.date(2026, 3, 1)
    readings = [
        {
            "metric": "waist",
            "value": 90 - n * 0.1,
            "date": (start + dt.timedelta(days=n)).isoformat(),
        }
        for n in range(0, 42, 2)
    ]
    c.post("/api/v1/measurements", json=readings)
    common = {
        "kind": "metric",
        "metric": "waist",
        "direction": "at_most",
        "start_date": "2026-03-01",
    }
    goal = add_goal(c, title="Waist", target_value=85, **common)
    projected = dt.date.fromisoformat(goal["projected_on"])
    # About 0.05 a day from about 86, so roughly three weeks after the last reading.
    assert dt.date(2026, 4, 25) <= projected <= dt.date(2026, 5, 15)
    done = add_goal(c, title="Done", target_value=88, **common)
    assert done["achieved_on"] and done["projected_on"] is None


def test_a_run_goal_takes_the_best_effort_at_that_distance(owner_client: TestClient):
    c = owner_client
    for date, metres, minutes in [("2026-09-01", 10_200, 52), ("2026-09-08", 5_000, 22)]:
        c.post(
            "/api/v1/activities",
            json={"type": "run", "date": date, "distance_m": metres, "duration_s": minutes * 60},
        )
    goal = add_goal(
        c,
        title="10K under 50",
        kind="run",
        distance_m=10_000,
        target_value=3000,
        start_date="2026-09-01",
    )
    assert goal["current"] == pytest.approx(3120 * 10_000 / 10_200)  # the 5K is too short
    assert goal["achieved_on"] is None

    # A longer run at a faster pace, then a race result, both count.
    c.post(
        "/api/v1/activities",
        json={"type": "trail_run", "date": "2026-09-15", "distance_m": 12_000, "duration_s": 3540},
    )
    c.post(
        "/api/v1/races",
        json={
            "name": "Harbor 10K",
            "date": "2026-09-20",
            "distance_m": 10_000,
            "status": "completed",
            "result_time_s": 2940,
        },
    )
    goal = c.get("/api/v1/goals").json()[0]
    assert goal["current"] == 2940
    assert goal["achieved_on"] == "2026-09-15"  # projected 2950, already under 3000


def test_an_old_best_doesnt_reach_a_goal_set_since(owner_client: TestClient):
    c = owner_client
    for date, minutes in [("2024-10-01", 45), ("2026-09-08", 60)]:
        c.post(
            "/api/v1/activities",
            json={"type": "run", "date": date, "distance_m": 10_000, "duration_s": minutes * 60},
        )
    goal = add_goal(
        c,
        title="10K under 55",
        kind="run",
        distance_m=10_000,
        target_value=55 * 60,
        start_date="2026-09-01",
    )
    assert (goal["current"], goal["achieved_on"]) == (3600, None)

    c.post(
        "/api/v1/activities",
        json={"type": "run", "date": "2026-09-20", "distance_m": 10_000, "duration_s": 54 * 60},
    )
    goal = c.get("/api/v1/goals").json()[0]
    assert (goal["current"], goal["achieved_on"]) == (54 * 60, "2026-09-20")


def test_a_lift_goal_uses_the_best_estimated_max(owner_client: TestClient):
    c = owner_client
    template = make_template(c, "Upper A", UPPER_A)
    bench = template["items"][0]["exercise"]["id"]
    log_workout(c, template, sets_from(template), date="2026-09-28")
    heavier = {"0": {"reps": 8, "load_kg": 22.68}}
    log_workout(c, template, sets_from(template, **heavier), date="2026-10-05")
    goal = add_goal(
        c,
        title="Bench 30 kg",
        kind="lift",
        exercise_id=bench,
        target_value=30,
        start_date="2026-09-01",
    )
    first, best = 20.41 * (1 + 10 / 30), 22.68 * (1 + 8 / 30)
    assert goal["start_value"] == pytest.approx(first)
    assert goal["current"] == pytest.approx(best)
    assert goal["fraction"] == pytest.approx((best - first) / (30 - first))


def test_a_completion_goal_is_done_with_its_race_or_by_hand(owner_client: TestClient):
    c = owner_client
    race = c.post(
        "/api/v1/races", json={"name": "Trail 50K", "date": "2026-11-14", "status": "registered"}
    ).json()
    goal = add_goal(c, title="Finish an ultra", kind="completion", race_id=race["id"])
    assert (goal["fraction"], goal["achieved_on"]) == (0.0, None)
    c.patch(f"/api/v1/races/{race['id']}", json={"status": "completed"})
    assert c.get("/api/v1/goals").json()[0]["achieved_on"] == "2026-11-14"

    by_hand = add_goal(c, title="Learn to swim", kind="completion", done_on="2026-08-01")
    assert by_hand["achieved_on"] == "2026-08-01"


def test_goals_are_checked_for_their_kind(owner_client: TestClient):
    c = owner_client
    url = "/api/v1/goals"
    no_direction = {"title": "X", "kind": "metric", "metric": "body_fat", "target_value": 24.7}
    response = c.post(url, json=no_direction)
    assert response.status_code == 422 and "direction" in response.text
    too_low = {**no_direction, "direction": "at_most", "target_value": 95}
    assert c.post(url, json=too_low).status_code == 422
    assert c.post(url, json={"title": "X", "kind": "lift", "target_value": 50}).status_code == 422

    # Switching kind clears the old kind's fields, and the new kind must be complete.
    goal = add_goal(c, title="5K", kind="run", distance_m=5000, target_value=1500)
    switched = c.patch(f"{url}/{goal['id']}", json={"kind": "completion"}).json()
    assert (switched["distance_m"], switched["target_value"]) == (None, None)
    assert c.patch(f"{url}/{goal['id']}", json={"kind": "lift"}).status_code == 422
    assert c.patch(f"{url}/{goal['id']}", json={"title": None}).status_code == 422

    with c.app.state.session_factory() as db:
        stranger = User(username="stranger", display_name="S", password_hash="x")
        db.add(stranger)
        db.flush()
        theirs = Exercise(
            user_id=stranger.id,
            name="Theirs",
            category="push",
            equipment="barbell",
            load="weight",
            counts="reps",
        )
        db.add(theirs)
        db.commit()
        their_id = str(theirs.id)
    lift = {"title": "X", "kind": "lift", "exercise_id": their_id, "target_value": 50}
    assert c.post(url, json=lift).status_code == 422
    assert c.delete(f"{url}/{goal['id']}").status_code == 204


def test_milestone_windows():
    today = dt.date(2026, 10, 9)
    spans = [
        MilestoneSpan("blue", "rank", "bjj", dt.date(2026, 3, 1), None),
        MilestoneSpan("purple", "rank", "bjj", dt.date(2026, 6, 1), None),
        MilestoneSpan("gym", "membership", "bjj", dt.date(2026, 2, 1), dt.date(2026, 4, 30)),
    ]
    windows = milestone_windows(spans, today)
    assert windows["blue"] == (dt.date(2026, 3, 1), dt.date(2026, 5, 31))
    assert windows["purple"] == (dt.date(2026, 6, 1), today)
    assert windows["gym"] == (dt.date(2026, 2, 1), dt.date(2026, 4, 30))


def test_milestones_count_the_training_during_them(owner_client: TestClient):
    c = owner_client
    for date, minutes in [("2026-04-02", 90), ("2026-05-05", 60), ("2026-06-10", 90)]:
        c.post("/api/v1/activities", json={"type": "bjj", "date": date, "duration_s": minutes * 60})
    url = "/api/v1/milestones"
    for body in [
        {"date": "2026-03-01", "kind": "rank", "title": "Blue belt", "activity_type": "bjj"},
        {"date": "2026-06-01", "kind": "rank", "title": "Purple belt", "activity_type": "bjj"},
        {
            "date": "2026-02-01",
            "end_date": "2026-04-30",
            "kind": "membership",
            "title": "Riverside gym",
            "activity_type": "bjj",
        },
        {"date": "2026-07-04", "title": "First 10K"},
    ]:
        response = c.post(url, json=body)
        assert response.status_code == 201, response.text
    listed = {m["title"]: m for m in c.get(url).json()}
    assert c.get(url).json()[0]["title"] == "First 10K"  # newest first
    assert (listed["Blue belt"]["sessions"], listed["Blue belt"]["hours"]) == (2, 2.5)
    assert listed["Blue belt"]["until"] == "2026-05-31"
    assert (listed["Purple belt"]["sessions"], listed["Purple belt"]["hours"]) == (1, 1.5)
    assert (listed["Riverside gym"]["sessions"], listed["Riverside gym"]["hours"]) == (1, 1.5)
    assert listed["First 10K"]["sessions"] is None

    backwards = {"date": "2026-05-01", "end_date": "2026-04-01", "title": "X"}
    assert c.post(url, json=backwards).status_code == 422
    blue = listed["Blue belt"]["id"]
    assert c.patch(f"{url}/{blue}", json={"end_date": "2026-01-01"}).status_code == 422
    assert c.delete(f"{url}/{blue}").status_code == 204
