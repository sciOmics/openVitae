import uuid

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import delete

from openvitae.api.deps import get_db
from openvitae.models import Exercise, User
from openvitae.services.exercises import ensure_library


def exercises(client: TestClient) -> dict[str, dict]:
    return {e["name"]: e for e in client.get("/api/v1/exercises").json()}


def make_template(client: TestClient, name: str, lines: list[tuple[str, dict]], **fields):
    library = exercises(client)
    body = {
        "name": name,
        "items": [{"exercise_id": library[ex]["id"], **targets} for ex, targets in lines],
        **fields,
    }
    response = client.post("/api/v1/templates", json=body)
    assert response.status_code == 201, response.text
    return response.json()


def log_workout(client: TestClient, template: dict | None, sets: list[dict], date="2026-10-05"):
    body = {
        "id": str(uuid.uuid4()),
        "title": template["name"] if template else "Lifting",
        "template_id": template["id"] if template else None,
        "date": date,
        "start_time": "07:00",
        "duration_s": 3600,
        "sets": sets,
    }
    response = client.post("/api/v1/workouts", json=body)
    assert response.status_code == 201, response.text
    return response.json()


def sets_from(template: dict, **overrides) -> list[dict]:
    """One set per template line, using its targets (and any overrides by position)."""
    out = []
    for item in template["items"]:
        values = {
            k: item[k]
            for k in ("reps", "duration_s", "distance_m", "load_kg", "load_unit", "level")
            if item[k] is not None
        }
        out.append(
            {
                "exercise_id": item["exercise"]["id"],
                "template_item_id": item["id"],
                **values,
                **overrides.get(str(item["position"]), {}),
            }
        )
    return out


UPPER_A = [
    ("Dumbbell bench press", {"reps": 10, "load_kg": 20.41, "load_unit": "lb"}),
    ("Cable upright row", {"reps": 12, "level": "#7"}),
    ("Dead hang", {"duration_s": 30}),
]


def test_new_accounts_start_with_a_library(owner_client: TestClient):
    library = exercises(owner_client)
    assert len(library) > 50
    bench = library["Dumbbell bench press"]
    assert (bench["load"], bench["counts"], bench["implements"]) == ("weight", "reps", 2)
    assert bench["default_unit"] is None  # follows the profile's lifting unit
    assert library["Dead hang"]["counts"] == "time"
    assert library["Cable upright row"]["load"] == "level"
    assert library["Banded ankle eversion"]["per_side"] is True


def test_an_empty_library_is_seeded_once(owner_client: TestClient):
    app = owner_client.app
    db = next(get_db(type("R", (), {"app": app})()))
    user = db.query(User).one()
    db.execute(delete(Exercise).where(Exercise.user_id == user.id))
    db.commit()
    ensure_library(db, user)
    ensure_library(db, user)  # a second call doesn't duplicate anything
    count = db.query(Exercise).filter(Exercise.user_id == user.id).count()
    assert count == len(exercises(owner_client))
    db.close()


def test_exercise_rules(owner_client: TestClient):
    created = owner_client.post(
        "/api/v1/exercises",
        json={
            "name": "Spider curl",
            "category": "pull",
            "equipment": "dumbbell",
            "implements": 2,
            "default_unit": "lb",
        },
    )
    assert created.status_code == 201
    spider = created.json()
    duplicate = owner_client.post("/api/v1/exercises", json={"name": "Spider curl"})
    assert duplicate.status_code == 409

    renamed = owner_client.patch(
        f"/api/v1/exercises/{spider['id']}", json={"name": "Spider curls", "default_unit": None}
    ).json()
    assert renamed["name"] == "Spider curls" and renamed["default_unit"] is None

    in_use = make_template(owner_client, "Arms", [("Spider curls", {"reps": 10})])
    assert owner_client.delete(f"/api/v1/exercises/{spider['id']}").status_code == 409
    owner_client.delete(f"/api/v1/templates/{in_use['id']}")
    assert owner_client.delete(f"/api/v1/exercises/{spider['id']}").status_code == 204


def test_templates_keep_order_and_line_identity_when_edited(owner_client: TestClient):
    template = make_template(
        owner_client,
        "Lower A",
        [
            ("Back squat", {"reps": 10, "load_kg": 52.16, "load_unit": "lb"}),
            ("Sit-up", {"reps": 25}),
            ("Back squat", {"reps": 10, "load_kg": 70.31, "load_unit": "lb"}),
        ],
    )
    names = [item["exercise"]["name"] for item in template["items"]]
    assert names == ["Back squat", "Sit-up", "Back squat"]
    first, second, third = template["items"]

    # Move the first line to the end and drop the sit-ups.
    body = {
        "name": "Lower A",
        "items": [
            {"id": third["id"], "exercise_id": third["exercise"]["id"], "reps": 8},
            {"id": first["id"], "exercise_id": first["exercise"]["id"], "reps": 10},
        ],
    }
    edited = owner_client.put(f"/api/v1/templates/{template['id']}", json=body).json()
    assert [item["id"] for item in edited["items"]] == [third["id"], first["id"]]
    assert [item["position"] for item in edited["items"]] == [0, 1]
    assert edited["items"][0]["reps"] == 8
    assert second["id"] not in {item["id"] for item in edited["items"]}

    clash = owner_client.post("/api/v1/templates", json={"name": "Lower A"})
    assert clash.status_code == 409


def test_a_template_line_note_reaches_the_workout(owner_client: TestClient):
    note = "Feet shoulder-width, bar on the traps. https://www.youtube.com/watch?v=ultWZbUMPL8 " * 5
    template = make_template(owner_client, "Lower B", [("Back squat", {"reps": 5, "notes": note})])
    assert template["items"][0]["notes"] == note
    [line] = owner_client.get(f"/api/v1/templates/{template['id']}/prefill").json()["sets"]
    assert line["notes"] == note

    squat = template["items"][0]["exercise"]["id"]
    too_long = {"name": "Lower C", "items": [{"exercise_id": squat, "notes": "x" * 501}]}
    assert owner_client.post("/api/v1/templates", json=too_long).status_code == 422


def test_rotation_suggests_the_least_recent_template(owner_client: TestClient):
    group = {"rotation_group": "Upper"}
    one = make_template(owner_client, "Upper A", UPPER_A, **group)
    two = make_template(owner_client, "Upper B", [("Pull-up", {"reps": 8})], **group)
    solo = make_template(owner_client, "Mobility", [("Cat-cow", {"reps": 10})])

    def up_next():
        return {t["name"] for t in owner_client.get("/api/v1/templates").json() if t["up_next"]}

    assert up_next() == {"Upper A"}  # neither done yet: alphabetical
    log_workout(owner_client, one, sets_from(one), date="2026-10-05")
    assert up_next() == {"Upper B"}
    log_workout(owner_client, two, sets_from(two), date="2026-10-07")
    assert up_next() == {"Upper A"}
    assert solo["up_next"] is False


def test_suggesting_the_next_workout_is_off_until_turned_on(owner_client: TestClient):
    assert owner_client.get("/api/v1/profile").json()["suggest_next"] is False
    changed = owner_client.patch("/api/v1/profile", json={"suggest_next": True})
    assert changed.json()["suggest_next"] is True


def test_prefill_uses_last_time_then_targets_then_history(owner_client: TestClient):
    template = make_template(owner_client, "Upper A", UPPER_A)
    first = owner_client.get(f"/api/v1/templates/{template['id']}/prefill").json()["sets"]
    assert [s["source"] for s in first] == ["template"] * 3
    assert first[0]["implements"] == 2  # from the exercise
    assert first[1]["level"] == "#7"

    heavier = {"0": {"reps": 11, "load_kg": 22.68, "load_unit": "lb"}}
    log_workout(owner_client, template, sets_from(template, **heavier))
    again = owner_client.get(f"/api/v1/templates/{template['id']}/prefill").json()["sets"]
    assert again[0]["source"] == "last_time"
    assert (again[0]["reps"], again[0]["load_kg"]) == (11, 22.68)
    assert again[0]["last_done_on"] == "2026-10-05"

    # A new template line without targets falls back to the exercise's latest set anywhere.
    other = make_template(
        owner_client, "Presses", [("Dumbbell bench press", {}), ("Arnold press", {})]
    )
    fresh = owner_client.get(f"/api/v1/templates/{other['id']}/prefill").json()["sets"]
    assert [s["source"] for s in fresh] == ["history", "empty"]
    assert fresh[0]["load_kg"] == 22.68


def test_saving_a_workout_is_idempotent_and_validated(owner_client: TestClient):
    template = make_template(owner_client, "Upper A", UPPER_A)
    body = {
        "id": str(uuid.uuid4()),
        "template_id": template["id"],
        "date": "2026-10-05",
        "sets": sets_from(template),
    }
    assert owner_client.post("/api/v1/workouts", json=body).status_code == 201
    retry = owner_client.post("/api/v1/workouts", json=body)
    assert retry.status_code == 200
    assert len(owner_client.get("/api/v1/activities").json()) == 1
    # The reply to the first save was lost and a set was added since: the retry keeps it.
    longer = owner_client.post(
        "/api/v1/workouts", json={**body, "sets": [*body["sets"], body["sets"][0]], "rpe": 7}
    )
    assert longer.json()["activity"]["set_count"] == 4 and longer.json()["activity"]["rpe"] == 7
    retry = owner_client.post("/api/v1/workouts", json=body)

    activity = retry.json()["activity"]
    assert (activity["type"], activity["template_id"], activity["set_count"]) == (
        "strength",
        template["id"],
        3,
    )
    listed = owner_client.get("/api/v1/activities").json()[0]
    assert listed["set_count"] == 3

    bench_id = template["items"][0]["exercise"]["id"]
    empty_set = {**body, "id": str(uuid.uuid4()), "sets": [{"exercise_id": bench_id}]}
    assert owner_client.post("/api/v1/workouts", json=empty_set).status_code == 422
    stranger = {
        **body,
        "id": str(uuid.uuid4()),
        "sets": [{"exercise_id": str(uuid.uuid4()), "reps": 5}],
    }
    assert owner_client.post("/api/v1/workouts", json=stranger).status_code == 422


def test_sets_can_be_corrected_afterwards(owner_client: TestClient):
    template = make_template(owner_client, "Upper A", UPPER_A)
    workout = log_workout(owner_client, template, sets_from(template))
    activity_id = workout["activity"]["id"]
    corrected = sets_from(template, **{"0": {"reps": 9}})[:2]
    response = owner_client.put(f"/api/v1/workouts/{activity_id}/sets", json=corrected)
    sets = response.json()["sets"]
    assert [s["reps"] for s in sets] == [9, 12]
    assert sets[0]["exercise_name"] == "Dumbbell bench press"
    assert response.json()["activity"]["set_count"] == 2


def test_deleting_a_template_keeps_its_workouts(owner_client: TestClient):
    template = make_template(owner_client, "Upper A", UPPER_A)
    workout = log_workout(owner_client, template, sets_from(template))
    activity_id = workout["activity"]["id"]
    assert owner_client.delete(f"/api/v1/templates/{template['id']}").status_code == 204

    kept = owner_client.get(f"/api/v1/workouts/{activity_id}").json()
    assert kept["activity"]["template_id"] is None
    assert len(kept["sets"]) == 3
    assert all(s["template_item_id"] is None for s in kept["sets"])


def test_deleting_an_activity_deletes_its_sets(owner_client: TestClient):
    template = make_template(owner_client, "Upper A", UPPER_A)
    workout = log_workout(owner_client, template, sets_from(template))
    activity_id = workout["activity"]["id"]
    assert owner_client.delete(f"/api/v1/activities/{activity_id}").status_code == 204
    # The exercises are free to delete again: no sets reference them.
    bench_id = template["items"][0]["exercise"]["id"]
    owner_client.delete(f"/api/v1/templates/{template['id']}")
    assert owner_client.delete(f"/api/v1/exercises/{bench_id}").status_code == 204


@pytest.mark.parametrize(
    "field",
    [
        {"reps": -1},
        {"load_kg": 5000},
        {"level": ""},
        {"rir": -1},
        {"rir": 5},
        {"rpe": 11},
        {"rpe": 7.3},
        {"feel": "brutal"},
        {"rir": 1, "rpe": 9},
    ],
)
def test_implausible_set_values_are_rejected(owner_client: TestClient, field):
    bench_id = exercises(owner_client)["Bench press"]["id"]
    body = {
        "id": str(uuid.uuid4()),
        "date": "2026-10-05",
        "sets": [{"exercise_id": bench_id, "reps": 5, **field}],
    }
    assert owner_client.post("/api/v1/workouts", json=body).status_code == 422


def test_how_hard_each_set_was_is_kept_and_comes_back_next_time(owner_client: TestClient):
    template = make_template(owner_client, "Upper A", UPPER_A)
    # Bench felt easy, the row was a grind to failure, the hang wasn't rated.
    rated = sets_from(template, **{"0": {"rir": 4}, "1": {"rir": 0}})
    workout = log_workout(owner_client, template, rated)
    assert [s["rir"] for s in workout["sets"]] == [4, 0, None]

    prefill = owner_client.get(f"/api/v1/templates/{template['id']}/prefill").json()["sets"]
    assert [s["rir"] for s in prefill] == [4, 0, None]

    # The exercise's history gives each session's hardest rated set.
    row_id = template["items"][1]["exercise"]["id"]
    progress = owner_client.get(f"/api/v1/exercises/{row_id}/progress").json()
    assert progress["sessions"][-1]["hardest_rir"] == 0
    hang_id = template["items"][2]["exercise"]["id"]
    hang = owner_client.get(f"/api/v1/exercises/{hang_id}/progress").json()
    assert hang["sessions"][-1]["hardest_rir"] is None


def test_effort_by_rpe_or_feel_is_kept_and_the_hardest_found(owner_client: TestClient):
    template = make_template(owner_client, "Upper A", UPPER_A)
    rated = sets_from(template, **{"0": {"rpe": 8.5}, "1": {"feel": "hard"}, "2": {"rir": 3}})
    workout = log_workout(owner_client, template, rated)
    assert [(s["rir"], s["rpe"], s["feel"]) for s in workout["sets"]] == [
        (None, 8.5, None),
        (None, None, "hard"),
        (3, None, None),
    ]
    prefill = owner_client.get(f"/api/v1/templates/{template['id']}/prefill").json()["sets"]
    assert [(s["rpe"], s["feel"]) for s in prefill] == [(8.5, None), (None, "hard"), (None, None)]

    # Two sets of one exercise, rated differently: hard is harder than RPE 7.
    row_id = template["items"][1]["exercise"]["id"]
    log_workout(
        owner_client,
        None,
        [
            {"exercise_id": row_id, "reps": 8, "rpe": 7},
            {"exercise_id": row_id, "reps": 8, "feel": "hard"},
        ],
        date="2026-10-07",
    )
    last = owner_client.get(f"/api/v1/exercises/{row_id}/progress").json()["sessions"][-1]
    assert (last["hardest_rir"], last["hardest_rpe"], last["hardest_feel"]) == (None, None, "hard")


def test_an_exercise_chooses_its_effort_scale_and_rest(owner_client: TestClient):
    carry = owner_client.post(
        "/api/v1/exercises",
        json={"name": "Suitcase carry", "counts": "distance", "effort": "feel", "rest_s": 0},
    ).json()
    assert (carry["effort"], carry["rest_s"]) == ("feel", 0)
    # Cleared, it follows the profile again.
    cleared = owner_client.patch(
        f"/api/v1/exercises/{carry['id']}", json={"effort": None, "rest_s": None}
    ).json()
    assert (cleared["effort"], cleared["rest_s"]) == (None, None)
    bad = owner_client.patch(f"/api/v1/exercises/{carry['id']}", json={"effort": "vibes"})
    assert bad.status_code == 422

    profile = owner_client.get("/api/v1/profile").json()
    assert (profile["effort_scale"], profile["rest_s"]) == ("rir", 90)
    changed = owner_client.patch("/api/v1/profile", json={"effort_scale": "none", "rest_s": 0})
    assert (changed.json()["effort_scale"], changed.json()["rest_s"]) == ("none", 0)
    assert owner_client.patch("/api/v1/profile", json={"rest_s": 5000}).status_code == 422


def test_leg_sets_and_a_templates_last_effort_for_the_clash_check(owner_client: TestClient):
    lower = make_template(
        owner_client,
        "Lower",
        [("Back squat", {"reps": 5}), ("Romanian deadlift", {"reps": 8}), ("Pull-up", {"reps": 6})],
    )
    first = log_workout(owner_client, lower, sets_from(lower), date="2026-10-01")
    assert first["activity"]["set_count"] == 3 and first["activity"]["leg_sets"] == 2
    for date, rpe in (("2026-10-01", 6), ("2026-10-05", 8)):
        workout = (
            first
            if date == "2026-10-01"
            else log_workout(owner_client, lower, sets_from(lower), date=date)
        )
        owner_client.patch(f"/api/v1/activities/{workout['activity']['id']}", json={"rpe": rpe})
    listed = owner_client.get("/api/v1/activities", params={"start": "2026-10-05"}).json()
    assert listed[0]["leg_sets"] == 2
    (template,) = [t for t in owner_client.get("/api/v1/templates").json() if t["name"] == "Lower"]
    assert template["last_effort"] == 8
    # A later session without an effort doesn't hide the last one given.
    log_workout(owner_client, lower, sets_from(lower), date="2026-10-08")
    (template,) = [t for t in owner_client.get("/api/v1/templates").json() if t["name"] == "Lower"]
    assert template["last_effort"] == 8
