import datetime as dt
import uuid
from zoneinfo import ZoneInfo

from fastapi.testclient import TestClient

from openvitae.models import Activity, TrainingPlan, User, WorkoutTemplate

from .test_strength import UPPER_A, log_workout, make_template, sets_from


def today(client: TestClient) -> dt.date:
    zone = client.get("/api/v1/profile").json()["timezone"]
    return dt.datetime.now(ZoneInfo(zone)).date()


def days(client: TestClient, offset: int) -> str:
    return str(today(client) + dt.timedelta(days=offset))


def plan(client: TestClient, *items: dict) -> list[dict]:
    response = client.post("/api/v1/planned-workouts", json=list(items))
    assert response.status_code == 201, response.text
    return response.json()


def log(client: TestClient, date: str, type: str = "run", start_time="07:00", **fields) -> dict:
    body = {"type": type, "date": date, "start_time": start_time, **fields}
    response = client.post("/api/v1/activities", json=body)
    assert response.status_code == 201, response.text
    return response.json()


def statuses(client: TestClient, **params) -> list[str]:
    return [p["status"] for p in client.get("/api/v1/planned-workouts", params=params).json()]


def one(client: TestClient, planned: dict) -> dict:
    """The planned workout as it is now."""
    listed = client.get("/api/v1/planned-workouts").json()
    return next(p for p in listed if p["id"] == planned["id"])


def test_status_comes_from_the_date_and_marks(owner_client: TestClient):
    c = owner_client
    plan(
        c,
        {"date": days(c, -1), "type": "run"},
        {"date": days(c, -1), "type": "bjj", "manual_status": "skipped"},
        {"date": days(c, -1), "type": "yoga", "manual_status": "done"},
        {"date": days(c, 0), "type": "run"},
        {"date": days(c, 1), "type": "run"},
    )
    assert statuses(c) == ["missed", "skipped", "completed", "planned", "planned"]
    assert statuses(c, start=days(c, 0), end=days(c, 0)) == ["planned"]


def test_a_logged_activity_completes_the_plan_for_its_day(owner_client: TestClient):
    c = owner_client
    long_run, ride_day = plan(
        c,
        {"date": days(c, 0), "type": "run", "target_distance_m": 16000},
        {"date": days(c, 1), "type": "run"},
    )
    # Any kind of run fulfils a planned run; a bike ride doesn't.
    trail = log(c, days(c, 0), type="trail_run", distance_m=16400, duration_s=6000)
    log(c, days(c, 1), type="bike")
    done = one(c, long_run)
    assert done["status"] == "completed"
    assert done["activity"] == {
        "id": trail["id"],
        "type": "trail_run",
        "title": None,
        "distance_m": 16400,
        "duration_s": 6000,
    }
    assert one(c, ride_day)["status"] == "planned"


def test_two_runs_in_a_day_match_by_time_of_day(owner_client: TestClient):
    c = owner_client
    evening, morning = plan(
        c,
        {"date": days(c, 0), "type": "run", "time_of_day": "evening", "title": "Shakeout"},
        {"date": days(c, 0), "type": "run", "time_of_day": "morning", "title": "Tempo"},
    )
    early = log(c, days(c, 0), start_time="06:15")
    late = log(c, days(c, 0), start_time="18:30")
    assert one(c, morning)["activity"]["id"] == early["id"]
    assert one(c, evening)["activity"]["id"] == late["id"]
    # Listed mornings first, whatever order they were planned in.
    titles = [p["title"] for p in c.get("/api/v1/planned-workouts").json()]
    assert titles == ["Tempo", "Shakeout"]


def test_planning_after_the_fact_finds_the_logged_activity(owner_client: TestClient):
    c = owner_client
    run = log(c, days(c, -2))
    (first,) = plan(c, {"date": days(c, -2), "type": "run"})
    assert first["status"] == "completed" and first["activity"]["id"] == run["id"]
    # One activity fulfils at most one planned workout.
    (second,) = plan(c, {"date": days(c, -2), "type": "run"})
    assert second["status"] == "missed" and second["activity"] is None


def test_editing_or_deleting_the_activity_moves_the_link(owner_client: TestClient):
    c = owner_client
    on_day, next_day = plan(
        c, {"date": days(c, 0), "type": "run"}, {"date": days(c, 1), "type": "run"}
    )
    run = log(c, days(c, 0))
    assert one(c, on_day)["status"] == "completed"

    c.patch(f"/api/v1/activities/{run['id']}", json={"date": days(c, 1)})
    assert (one(c, on_day)["status"], one(c, next_day)["status"]) == ("planned", "completed")

    c.patch(f"/api/v1/activities/{run['id']}", json={"type": "swim"})
    assert one(c, next_day)["status"] == "planned"

    c.patch(f"/api/v1/activities/{run['id']}", json={"type": "treadmill_run"})
    assert one(c, next_day)["status"] == "completed"

    # Editing something else leaves the link alone.
    c.patch(f"/api/v1/activities/{run['id']}", json={"notes": "Felt good"})
    assert one(c, next_day)["activity"]["id"] == run["id"]

    assert c.delete(f"/api/v1/activities/{run['id']}").status_code == 204
    after = one(c, next_day)
    assert (after["status"], after["activity"]) == ("planned", None)


def test_skipped_plans_are_not_filled_but_can_be_linked_by_hand(owner_client: TestClient):
    c = owner_client
    skipped, easy = plan(
        c,
        {"date": days(c, -1), "type": "run", "manual_status": "skipped"},
        {"date": days(c, -1), "type": "run"},
    )
    run = log(c, days(c, -1))
    assert one(c, skipped)["status"] == "skipped"
    assert one(c, easy)["activity"]["id"] == run["id"]

    # Linking by hand moves the activity over and replaces the skipped mark.
    moved = c.patch(f"/api/v1/planned-workouts/{skipped['id']}", json={"activity_id": run["id"]})
    assert moved.status_code == 200, moved.text
    assert moved.json()["status"] == "completed" and moved.json()["manual_status"] is None
    assert one(c, easy)["status"] == "missed"

    unlinked = c.patch(f"/api/v1/planned-workouts/{skipped['id']}", json={"activity_id": None})
    assert unlinked.json()["status"] == "missed" and unlinked.json()["activity"] is None


def test_a_link_made_by_hand_stays_with_the_activity(owner_client: TestClient):
    c = owner_client
    [planned] = plan(c, {"date": days(c, -1), "type": "run"})
    run = log(c, days(c, 0))  # done a day late
    linked = c.patch(f"/api/v1/planned-workouts/{planned['id']}", json={"activity_id": run["id"]})
    assert linked.json()["status"] == "completed"

    # Neither another kind nor another day undoes it.
    c.patch(f"/api/v1/activities/{run['id']}", json={"type": "bike"})
    c.patch(f"/api/v1/activities/{run['id']}", json={"date": days(c, 1)})
    c.patch(f"/api/v1/planned-workouts/{planned['id']}", json={"type": "trail_run"})
    assert one(c, planned)["activity"]["id"] == run["id"]

    # Once unlinked, links are made by the day and kind again.
    c.patch(f"/api/v1/planned-workouts/{planned['id']}", json={"activity_id": None})
    c.patch(f"/api/v1/activities/{run['id']}", json={"type": "run", "date": days(c, -1)})
    assert one(c, planned)["activity"]["id"] == run["id"]
    c.patch(f"/api/v1/activities/{run['id']}", json={"date": days(c, 0)})
    assert one(c, planned)["activity"] is None


def test_a_template_workout_fills_the_plan_for_that_template(owner_client: TestClient):
    c = owner_client
    upper = make_template(c, "Upper A", UPPER_A)
    legs = make_template(c, "Lower A", UPPER_A[:1])
    legs_day, upper_day = plan(
        c,
        {"date": days(c, 0), "type": "strength", "template_id": legs["id"]},
        {"date": days(c, 0), "type": "strength", "template_id": upper["id"]},
    )
    workout = log_workout(c, upper, sets_from(upper), date=days(c, 0))
    assert one(c, upper_day)["activity"]["id"] == workout["activity"]["id"]
    assert one(c, legs_day)["status"] == "planned"


def test_plans_summarise_their_workouts_and_take_them_when_deleted(owner_client: TestClient):
    c = owner_client
    race = c.post(
        "/api/v1/races",
        json={"name": "City Marathon", "date": days(c, 60), "distance_m": 42195},
    ).json()
    block = c.post("/api/v1/plans", json={"name": "Marathon block", "goal_race_id": race["id"]})
    assert block.status_code == 201, block.text
    block = block.json()
    plan(
        c,
        *({"plan_id": block["id"], "date": days(c, d), "type": "run"} for d in (1, 8, 15)),
        {"date": days(c, 2), "type": "bjj"},
    )
    (summary,) = c.get("/api/v1/plans").json()
    assert (summary["first_date"], summary["last_date"], summary["workout_count"]) == (
        days(c, 1),
        days(c, 15),
        3,
    )
    assert summary["goal_race"]["days_until"] == 60
    assert len(c.get("/api/v1/planned-workouts", params={"plan_id": block["id"]}).json()) == 3

    # Deleting the race leaves the plan without a goal.
    assert c.delete(f"/api/v1/races/{race['id']}").status_code == 204
    assert c.get("/api/v1/plans").json()[0]["goal_race"] is None

    assert c.delete(f"/api/v1/plans/{block['id']}").status_code == 204
    assert [p["type"] for p in c.get("/api/v1/planned-workouts").json()] == ["bjj"]


def test_races_are_listed_by_date_and_can_be_updated(owner_client: TestClient):
    c = owner_client
    later = c.post("/api/v1/races", json={"name": "Trail 50K", "date": days(c, 90)}).json()
    c.post(
        "/api/v1/races",
        json={"name": "Spring Half", "date": days(c, -3), "location": "Riverside"},
    )
    races = c.get("/api/v1/races").json()
    assert [(r["name"], r["days_until"]) for r in races] == [("Spring Half", -3), ("Trail 50K", 90)]
    assert races[1]["status"] == "interested" and races[1]["kind"] == "road"

    run = log(c, days(c, -3), distance_m=21100)
    updated = c.patch(
        f"/api/v1/races/{races[0]['id']}",
        json={
            "status": "completed",
            "result_time_s": 6300,
            "activity_id": run["id"],
            "location": None,
        },
    )
    assert updated.status_code == 200, updated.text
    assert updated.json()["result_time_s"] == 6300 and updated.json()["location"] is None

    assert c.patch(f"/api/v1/races/{later['id']}", json={"name": None}).status_code == 422
    assert c.patch(f"/api/v1/races/{later['id']}", json={"status": "won"}).status_code == 422
    bad = {"name": "X", "date": days(c, 1), "activity_id": str(uuid.uuid4())}
    assert c.post("/api/v1/races", json=bad).status_code == 422


def test_creating_is_idempotent_and_validated(owner_client: TestClient):
    c = owner_client
    item = {"id": str(uuid.uuid4()), "date": days(c, 3), "type": "run"}
    assert plan(c, item)[0]["id"] == plan(c, item)[0]["id"] == item["id"]
    assert len(c.get("/api/v1/planned-workouts").json()) == 1

    (tagged,) = plan(
        c, {"date": days(c, 4), "type": "run", "tags": [" Taper ", "Taper", "", "Hills"]}
    )
    assert tagged["tags"] == ["Taper", "Hills"]

    url = "/api/v1/planned-workouts"
    assert c.post(url, json=[]).status_code == 422
    assert c.post(url, json=[{"date": days(c, 1), "type": "sky_diving"}]).status_code == 422
    assert (
        c.post(url, json=[{"date": days(c, 1), "type": "run", "time_of_day": "noon"}]).status_code
        == 422
    )
    planned_id = tagged["id"]
    assert c.patch(f"{url}/{planned_id}", json={"date": None}).status_code == 422
    assert c.patch(f"{url}/{planned_id}", json={"manual_status": "maybe"}).status_code == 422


def test_references_must_belong_to_the_account(owner_client: TestClient):
    c = owner_client
    with c.app.state.session_factory() as db:
        stranger = User(username="stranger", display_name="S", password_hash="x")
        db.add(stranger)
        db.flush()
        their_plan = TrainingPlan(user_id=stranger.id, name="Theirs")
        their_template = WorkoutTemplate(
            user_id=stranger.id, name="Theirs", activity_type="strength"
        )
        their_run = Activity(user_id=stranger.id, type="run", local_date=today(c), extra={})
        db.add_all([their_plan, their_template, their_run])
        db.commit()
        refs = {"plan_id": their_plan.id, "template_id": their_template.id}
        their_run_id = str(their_run.id)

    url = "/api/v1/planned-workouts"
    for key, value in refs.items():
        body = [{"date": days(c, 0), "type": "strength", key: str(value)}]
        assert c.post(url, json=body).status_code == 422, key
    (mine,) = plan(c, {"date": days(c, 0), "type": "run"})
    # Their run on the same day isn't linked, and can't be linked by hand.
    assert mine["activity"] is None
    assert c.patch(f"{url}/{mine['id']}", json={"activity_id": their_run_id}).status_code == 422
    assert c.patch(f"/api/v1/plans/{refs['plan_id']}", json={"name": "Mine"}).status_code == 404
    slot = {"weekday": 0, "type": "strength", "template_id": str(refs["template_id"])}
    assert c.post("/api/v1/schedule", json=slot).status_code == 422


def test_the_weekly_schedule_is_ordered_and_validated(owner_client: TestClient):
    c = owner_client
    url = "/api/v1/schedule"
    upper = make_template(c, "Upper A", UPPER_A, rotation_group="Upper")
    yoga = c.post(url, json={"weekday": 3, "time_of_day": "evening", "type": "yoga"})
    assert yoga.status_code == 201, yoga.text
    morning_lift = {"weekday": 1, "time_of_day": "morning", "type": "strength"}
    lift = c.post(url, json={**morning_lift, "rotation_group": " Upper "}).json()
    assert lift["rotation_group"] == "Upper"
    c.post(url, json={"weekday": 1, "type": "run", "title": "Easy", "target_distance_m": 6000})
    listed = [(s["weekday"], s["type"]) for s in c.get(url).json()]
    assert listed == [(1, "strength"), (1, "run"), (3, "yoga")]

    # A template or a rotation group, never both; weekdays run from 0 to 6.
    both = {"weekday": 2, "type": "strength", "template_id": upper["id"], "rotation_group": "Upper"}
    assert c.post(url, json=both).status_code == 422
    assert c.post(url, json={"weekday": 7, "type": "run"}).status_code == 422
    assert c.patch(f"{url}/{lift['id']}", json={"template_id": upper["id"]}).status_code == 422
    switched = c.patch(
        f"{url}/{lift['id']}", json={"template_id": upper["id"], "rotation_group": None}
    )
    assert switched.status_code == 200 and switched.json()["template_id"] == upper["id"]
    assert c.patch(f"{url}/{lift['id']}", json={"weekday": None}).status_code == 422

    # Deleting the template keeps the slot, without a template.
    assert c.delete(f"/api/v1/templates/{upper['id']}").status_code == 204
    kept = next(s for s in c.get(url).json() if s["id"] == lift["id"])
    assert kept["template_id"] is None
    assert c.delete(f"{url}/{lift['id']}").status_code == 204
    assert len(c.get(url).json()) == 2


def test_a_race_keeps_its_fueling_plan(owner_client: TestClient):
    c = owner_client
    gel = c.post("/api/v1/fuel", json={"category": "gel", "name": "Gel", "carbs_g": 25}).json()
    race = {"name": "Spring Half", "date": "2026-11-21", "distance_m": 21_097.5}
    race = c.post("/api/v1/races", json=race).json()
    assert race["fuel_plan"] is None
    plan = {"products": [gel["id"]], "carbs_per_hour": 70, "caffeine_cap_mg": 200}
    saved = c.patch(f"/api/v1/races/{race['id']}", json={"fuel_plan": plan}).json()
    assert saved["fuel_plan"] == {**plan, "first_minute": 30, "expected_s": None}
    listed = {r["id"]: r for r in c.get("/api/v1/races").json()}
    assert listed[race["id"]]["fuel_plan"]["carbs_per_hour"] == 70
    too_hungry = {"products": [gel["id"]], "carbs_per_hour": 400}
    assert c.patch(f"/api/v1/races/{race['id']}", json={"fuel_plan": too_hungry}).status_code == 422
    assert (
        c.patch(f"/api/v1/races/{race['id']}", json={"fuel_plan": {"products": []}}).status_code
        == 422
    )
    cleared = c.patch(f"/api/v1/races/{race['id']}", json={"fuel_plan": None}).json()
    assert cleared["fuel_plan"] is None
