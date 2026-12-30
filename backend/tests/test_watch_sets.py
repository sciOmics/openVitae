"""Strength sets from a watch's recording: a workout only on the watch comes in with its sets;
one logged in the app keeps its own."""

import datetime as dt

from fastapi.testclient import TestClient

from .recordings import START, fit_activity
from .test_recordings import upload

SETS = [
    # Barbell bench press (name 1 in its category), shown in pounds.
    {"category": "bench_press", "subtype": 1, "reps": 8, "weight": 61.235, "unit": "pound"},
    {"category": "bench_press", "subtype": 1, "reps": 8, "weight": 61.235, "unit": "pound"},
    # Goblet squat is in the library under its own name.
    {"category": "squat", "subtype": 37, "reps": 10, "weight": 20},
    # Just a category: the library's exercise for it.
    {"category": "curl", "reps": 12, "weight": 10},
    {"category": "plank", "duration": 60.0},
    # Not in the library: a new exercise.
    {"category": "battle_rope", "duration": 30.0},
    {"category": "unknown", "reps": 15},
]


def strength_file(**kwargs) -> bytes:
    return fit_activity(
        seconds=1500, sport="training", sub_sport="strength_training", outdoors=False, **kwargs
    )


def workout(client: TestClient, activity_id: str) -> dict:
    return client.get(f"/api/v1/workouts/{activity_id}").json()


def test_a_workout_only_on_the_watch_comes_in_with_its_sets(owner_client: TestClient):
    (outcome,) = upload(owner_client, ("lift.fit", strength_file(sets=SETS)))
    assert outcome["status"] == "added"
    sets = workout(owner_client, outcome["activity_id"])["sets"]
    names = [s["exercise_name"] for s in sets]
    assert names == [
        "Bench press",
        "Bench press",
        "Goblet squat",
        "Biceps curl",
        "Plank",
        "Battle rope",
        "Exercise from your watch",
    ]
    bench = sets[0]
    assert (bench["reps"], bench["load_unit"]) == (8, "lb")
    assert abs(bench["load_kg"] - 135 * 0.45359237) < 1e-6  # 135 lb, not 61.25 kg
    assert sets[4]["duration_s"] == 60 and sets[4]["reps"] is None
    assert sets[6]["reps"] == 15
    # The new exercises stay in the library, so the next file finds them.
    library = {e["name"]: e for e in owner_client.get("/api/v1/exercises").json()}
    assert library["Battle rope"]["counts"] == "time"
    assert library["Battle rope"]["category"] == "other"
    (again,) = upload(
        owner_client,
        (
            "lift2.fit",
            strength_file(sets=SETS[5:6], serial=3_900_000_002, start=START + dt.timedelta(days=1)),
        ),
    )
    assert (
        workout(owner_client, again["activity_id"])["sets"][0]["exercise_id"]
        == (library["Battle rope"]["id"])
    )


def test_sets_logged_in_the_app_win(owner_client: TestClient):
    library = {e["name"]: e for e in owner_client.get("/api/v1/exercises").json()}
    body = {
        "id": "0190f1d6-7e2a-7c3e-9d1f-3a2b1c0d9e8f",
        "type": "strength",
        "title": "Upper",
        "date": START.date().isoformat(),
        "start_time": "09:00",
        "timezone": "Europe/Paris",
        "duration_s": 1500,
        "sets": [
            {
                "exercise_id": library["Bench press"]["id"],
                "reps": 5,
                "load_kg": 80,
                "per_side": False,
            }
        ],
    }
    logged = owner_client.post("/api/v1/workouts", json=body)
    assert logged.status_code == 201, logged.text
    activity_id = logged.json()["activity"]["id"]

    (outcome,) = upload(owner_client, ("lift.fit", strength_file(sets=SETS)))
    assert (outcome["status"], outcome["activity_id"]) == ("merged", activity_id)
    sets = workout(owner_client, activity_id)["sets"]
    assert [(s["exercise_name"], s["reps"]) for s in sets] == [("Bench press", 5)]
    # The watch adds its heart rate.
    assert owner_client.get(f"/api/v1/activities/{activity_id}").json()["avg_hr"] is not None
