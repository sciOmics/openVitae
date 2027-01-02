import csv
import datetime as dt
import io
import json
import uuid
import zipfile

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select

from openvitae.main import create_app
from openvitae.models import Activity, Exercise, StrengthSet, User

from .conftest import CSRF_HEADER, OWNER, make_settings, migrated
from .test_strength import UPPER_A, log_workout, make_template, sets_from


def seed_everything(client: TestClient) -> None:
    client.patch("/api/v1/profile", json={"weight_unit": "lb", "height_m": 1.75, "theme": "ember"})
    shoes = {"name": "Daily Trainer 3", "default_for": ["run"], "aliases": ["Daily"]}
    shoes = client.post("/api/v1/gear", json=shoes).json()
    run = client.post(
        "/api/v1/activities",
        json={
            "type": "run",
            "date": "2026-09-13",
            "start_time": "08:30",
            "timezone": "America/Chicago",
            "duration_s": 14730,
            "distance_m": 42380,
            "gear_id": shoes["id"],
            "notes": 'City Marathon, a comma, and "quotes"',
        },
    ).json()
    race = {
        "name": "City Marathon",
        "date": "2026-09-13",
        "distance_m": 42195,
        "status": "completed",
        "result_time_s": 14730,
        "activity_id": run["id"],
    }
    race = client.post("/api/v1/races", json=race).json()
    gel = client.post("/api/v1/fuel", json={"category": "gel", "name": "Race gel", "carbs_g": 22})
    plan = {"products": [gel.json()["id"]], "carbs_per_hour": 65}
    client.patch(f"/api/v1/races/{race['id']}", json={"fuel_plan": plan})
    block = {"name": "Marathon block", "goal_race_id": race["id"]}
    block = client.post("/api/v1/plans", json=block).json()
    in_block = {"plan_id": block["id"], "type": "run"}
    client.post(
        "/api/v1/planned-workouts",
        json=[
            {**in_block, "date": "2026-09-13", "tags": ["Race"]},
            {**in_block, "date": "2026-09-15", "manual_status": "skipped"},
        ],
    )
    template = make_template(client, "Upper A", UPPER_A, rotation_group="Upper")
    log_workout(client, template, sets_from(template, **{"0": {"rir": 2}, "1": {"feel": "easy"}}))
    slot = {"weekday": 1, "time_of_day": "morning", "type": "strength", "rotation_group": "Upper"}
    client.post("/api/v1/schedule", json=slot)
    goal = {"title": "Under 70 kg", "kind": "metric", "metric": "body_weight"}
    client.post(
        "/api/v1/goals",
        json={**goal, "direction": "at_most", "target_value": 70, "start_date": "2026-09-01"},
    )
    bench = template["items"][0]["exercise"]["id"]
    lift = {"title": "Bench 30 kg", "kind": "lift", "exercise_id": bench, "target_value": 30}
    client.post("/api/v1/goals", json={**lift, "start_date": "2026-09-01"})
    client.post(
        "/api/v1/symptoms",
        json={"kind": "pain", "body_area": "Left knee", "severity": 3, "started_on": "2026-09-14"},
    )
    client.post("/api/v1/journal", json={"date": "2026-09-14", "text": "Knee stiff on the stairs"})
    gel = client.post(
        "/api/v1/fuel",
        json={"category": "gel", "brand": "Trailfuel", "name": "Energy gel", "carbs_g": 25},
    ).json()
    client.post(f"/api/v1/activities/{run['id']}/fuel", json={"fuel_id": gel["id"], "minute": 45})
    client.post(
        "/api/v1/milestones",
        json={"date": "2026-03-01", "kind": "rank", "title": "Blue belt", "activity_type": "bjj"},
    )
    mount = client.post("/api/v1/techniques", json={"name": "Mount top"}).json()
    armbar = client.post(
        "/api/v1/techniques",
        json={
            "name": "Armbar",
            "parent_id": mount["id"],
            "level": "basic",
            "links": ["https://example.com/armbar"],
        },
    ).json()
    plan = client.post(
        "/api/v1/session-plans",
        json={"name": "Mount", "items": [{"technique_id": armbar["id"], "minutes": 20}]},
    ).json()
    bjj = client.post(
        "/api/v1/activities", json={"type": "bjj", "date": "2026-09-15", "extra": {}}
    ).json()
    system = client.post(
        "/api/v1/technique-systems",
        json={
            "name": "Mount attacks",
            "start_id": mount["id"],
            "steps": [
                {"technique_id": armbar["id"]},
                {"title": "Triangle", "reaction": "They pull the arm out"},
            ],
        },
    ).json()
    client.post(
        "/api/v1/bag-workouts",
        json={
            "name": "Three rounds",
            "round_s": 120,
            "rest_s": 30,
            "pace": "fast",
            "rounds": [["jab", "cross, hook"], ["teep"], []],
        },
    )
    client.put(
        f"/api/v1/activities/{bjj['id']}/techniques",
        json=[
            {"technique_id": armbar["id"], "plan_item_id": plan["items"][0]["id"]},
            {"title": "Triangle", "block": "drill", "system_step_id": system["steps"][1]["id"]},
        ],
    )
    client.post(
        "/api/v1/measurements",
        json=[
            {"metric": "body_weight", "value": 72.34, "date": "2026-10-09", "time": "06:30"},
            {"metric": "body_fat", "value": 21.3, "date": "2026-10-09"},
        ],
    )
    creatine = client.post(
        "/api/v1/supplements", json={"name": "Creatine", "dose": 5, "unit": "g"}
    ).json()
    client.post(
        "/api/v1/supplements/intakes", json={"supplement_id": creatine["id"], "date": "2026-10-09"}
    )
    chart = {"series": ["measurement:body_weight", "training:distance:type:run"], "smoothing": 7}
    client.post("/api/v1/charts", json={"name": "Weight and running", "spec": chart})
    oats = {"name": "Rolled oats", "serving": "1/2 cup", "calories": 152, "protein_g": 5.4}
    oats = client.post("/api/v1/foods", json=oats).json()
    client.post(
        "/api/v1/food-entries",
        json={"date": "2026-10-09", "meal": "breakfast", "food_id": oats["id"], "servings": 2},
    )
    overnight = [{"food_id": oats["id"], "servings": 2}, {"name": "Milk", "calories": 122}]
    client.post(
        "/api/v1/recipes", json={"name": "Overnight oats", "makes": 2, "ingredients": overnight}
    )
    breakfast = [{"food_id": oats["id"], "servings": 2}, {"name": "Coffee", "calories": 5}]
    client.post("/api/v1/saved-meals", json={"name": "Usual breakfast", "items": breakfast})


def export(client: TestClient) -> bytes:
    response = client.get("/api/v1/export")
    assert response.status_code == 200
    assert response.headers["content-type"] == "application/zip"
    return response.content


def upload(client: TestClient, name: str, content: bytes, *, dry_run: bool = False):
    return client.post(
        "/api/v1/import",
        params={"dry_run": str(dry_run).lower()},
        files={"file": (name, content, "application/octet-stream")},
    )


def read_csv(archive: bytes, name: str) -> list[dict[str, str]]:
    with zipfile.ZipFile(io.BytesIO(archive)) as z:
        return list(csv.DictReader(io.StringIO(z.read(name).decode("utf-8-sig"))))


def write_csv(rows: list[dict[str, str]]) -> bytes:
    out = io.StringIO()
    writer = csv.DictWriter(out, fieldnames=list(rows[0]))
    writer.writeheader()
    writer.writerows(rows)
    return out.getvalue().encode()


@pytest.fixture
def fresh_client(tmp_path):
    """A second, newly set-up server (with its own starter exercises)."""
    settings = migrated(make_settings(tmp_path / "fresh"))
    with TestClient(create_app(settings), base_url="https://testserver", headers=CSRF_HEADER) as c:
        assert c.post("/api/v1/auth/setup", json=OWNER).status_code == 201
        yield c


def test_export_has_every_file_and_a_manifest(owner_client: TestClient):
    seed_everything(owner_client)
    archive = export(owner_client)
    with zipfile.ZipFile(io.BytesIO(archive)) as z:
        names = set(z.namelist())
        manifest = json.loads(z.read("manifest.json"))
        assert z.read("activities.csv").startswith(b"\xef\xbb\xbf")  # BOM, so Excel reads UTF-8
    assert {"manifest.json", "README.txt", "activities.csv", "strength_sets.csv"} <= names
    assert manifest["format"] == "openvitae-export"
    assert manifest["files"]["strength_sets.csv"] == 3
    run = read_csv(archive, "activities.csv")[0]
    assert (run["date"], run["start_time"], run["timezone"]) == (
        "2026-09-13",
        "08:30:00",
        "America/Chicago",
    )
    assert run["notes"] == 'City Marathon, a comma, and "quotes"'
    assert json.loads(read_csv(archive, "gear.csv")[0]["default_for"]) == ["run"]
    race_day = read_csv(archive, "planned_workouts.csv")[0]
    assert json.loads(race_day["tags"]) == ["Race"] and race_day["activity_id"] == run["id"]


def test_reimporting_an_export_changes_nothing(owner_client: TestClient):
    seed_everything(owner_client)
    archive = export(owner_client)
    for dry_run in (True, False):
        result = upload(owner_client, "export.zip", archive, dry_run=dry_run).json()
        assert result["error_count"] == 0, result["errors"]
        assert result["applied"] is (not dry_run)
        for name, counts in result["tables"].items():
            assert counts["added"] == counts["updated"] == 0, (name, counts)


def test_moving_to_a_fresh_server(owner_client: TestClient, fresh_client: TestClient):
    seed_everything(owner_client)
    archive = export(owner_client)

    preview = upload(fresh_client, "export.zip", archive, dry_run=True).json()
    assert preview["error_count"] == 0, preview["errors"]
    assert fresh_client.get("/api/v1/activities").json() == []  # a preview writes nothing

    result = upload(fresh_client, "export.zip", archive).json()
    assert result["applied"] and result["error_count"] == 0
    # The fresh server's own starter exercises are matched by name, not duplicated.
    exercises = result["tables"]["exercises.csv"]
    assert exercises["added"] == 0

    workout = next(
        a for a in fresh_client.get("/api/v1/activities").json() if a["type"] == "strength"
    )
    sets = fresh_client.get(f"/api/v1/workouts/{workout['id']}").json()["sets"]
    assert [s["exercise_name"] for s in sets] == [
        "Dumbbell bench press",
        "Cable upright row",
        "Dead hang",
    ]
    assert [s["rir"] for s in sets] == [2, None, None]  # how hard each set was
    assert [s["feel"] for s in sets] == [None, "easy", None]
    (breakfast,) = fresh_client.get("/api/v1/saved-meals").json()
    assert [(i["name"], i["servings"]) for i in breakfast["items"]] == [
        ("Rolled oats", 2),
        ("Coffee", 1),
    ]
    assert breakfast["items"][0]["food_id"] is not None  # the fresh server's own oats
    # Sets point at the fresh server's exercises, and keep their template lines.
    fresh_names = {e["id"]: e["name"] for e in fresh_client.get("/api/v1/exercises").json()}
    assert all(s["exercise_id"] in fresh_names for s in sets)
    assert all(s["template_item_id"] for s in sets)
    profile = fresh_client.get("/api/v1/profile").json()
    assert profile["weight_unit"] == "lb" and profile["theme"] == "ember"
    run = next(a for a in fresh_client.get("/api/v1/activities").json() if a["type"] == "run")
    assert run["start_at"].startswith("2026-09-13T13:30:00")
    gear = fresh_client.get("/api/v1/gear").json()[0]
    assert gear["distance_m"] == pytest.approx(42380)
    # Plans keep their goal race, and the race-day plan stays fulfilled by the run.
    (restored_race,) = fresh_client.get("/api/v1/races").json()
    assert restored_race["fuel_plan"]["carbs_per_hour"] == 65
    (block,) = fresh_client.get("/api/v1/plans").json()
    assert (block["goal_race"]["name"], block["workout_count"]) == ("City Marathon", 2)
    planned = fresh_client.get("/api/v1/planned-workouts").json()
    assert [p["status"] for p in planned] == ["completed", "skipped"]
    assert planned[0]["activity"]["id"] == run["id"]
    (slot,) = fresh_client.get("/api/v1/schedule").json()
    assert (slot["weekday"], slot["rotation_group"]) == (1, "Upper")
    goals = {g["title"]: g for g in fresh_client.get("/api/v1/goals").json()}
    assert goals["Under 70 kg"]["current"] == pytest.approx(72.34)
    # The lift goal points at the fresh server's own copy of the exercise.
    assert goals["Bench 30 kg"]["exercise_id"] in fresh_names
    assert goals["Bench 30 kg"]["current"] is not None
    assert fresh_client.get("/api/v1/milestones").json()[0]["title"] == "Blue belt"
    library = {t["name"]: t for t in fresh_client.get("/api/v1/techniques").json()}
    assert library["Armbar"]["parent_id"] == library["Mount top"]["id"]
    assert library["Armbar"]["links"] == ["https://example.com/armbar"]
    assert library["Armbar"]["practiced"] == 1
    (restored_plan,) = fresh_client.get("/api/v1/session-plans").json()
    assert restored_plan["times_used"] == 1
    (restored_system,) = fresh_client.get("/api/v1/technique-systems").json()
    assert restored_system["start_id"] == library["Mount top"]["id"]
    assert [(s["title"], s["reaction"]) for s in restored_system["steps"]] == [
        (None, None),
        ("Triangle", "They pull the arm out"),
    ]
    assert restored_system["times_drilled"] == 1
    (bag,) = fresh_client.get("/api/v1/bag-workouts").json()
    assert (bag["round_s"], bag["rest_s"], bag["pace"]) == (120, 30, "fast")
    assert bag["rounds"] == [["jab", "cross, hook"], ["teep"], []]
    fuel = {f["name"]: f for f in fresh_client.get("/api/v1/fuel").json()}
    assert fuel["Energy gel"]["carbs_g"] == 25
    assert fresh_client.get("/api/v1/symptoms").json()[0]["body_area"] == "Left knee"
    assert fresh_client.get("/api/v1/journal").json()[0]["text"] == "Knee stiff on the stairs"
    (chart,) = fresh_client.get("/api/v1/charts").json()
    assert chart["spec"]["series"][1] == "training:distance:type:run"
    fuel = fresh_client.get(f"/api/v1/activities/{run['id']}/fuel").json()
    assert (fuel["items"][0]["minute"], fuel["totals"]["carbs_g"]) == (45, 25)
    recipe, food = fresh_client.get("/api/v1/foods").json()  # by name
    (eaten,) = fresh_client.get("/api/v1/food-entries", params={"start": "2026-10-09"}).json()
    assert (eaten["food_id"], eaten["calories"]) == (food["id"], 304)
    (restored,) = fresh_client.get("/api/v1/recipes").json()
    assert (restored["id"], restored["makes"], restored["calories"]) == (recipe["id"], 2, 213)
    assert [(i["food_id"], i["name"], i["calories"]) for i in restored["ingredients"]] == [
        (food["id"], "Rolled oats", 304),
        (None, "Milk", 122),
    ]

    again = upload(fresh_client, "export.zip", archive).json()
    assert all(c["added"] == c["updated"] == 0 for c in again["tables"].values())


def test_one_bad_row_blocks_the_whole_import(owner_client: TestClient, fresh_client: TestClient):
    seed_everything(owner_client)
    rows = read_csv(export(owner_client), "measurements.csv")
    rows[0]["value"] = "7234"  # a misplaced decimal point
    rows.append({**rows[1], "id": str(uuid.uuid4()), "metric": "blood_sugar"})
    result = upload(fresh_client, "measurements.csv", write_csv(rows)).json()
    assert result["applied"] is False
    assert result["error_count"] == 2
    assert {(e["file"], e["line"]) for e in result["errors"]} == {
        ("measurements.csv", 2),
        ("measurements.csv", 4),
    }
    assert fresh_client.get("/api/v1/measurements").json() == []  # the good row wasn't saved


def test_a_hand_made_csv_without_ids_adds_rows(owner_client: TestClient):
    rows = [
        {"metric": "body_weight", "value": "73.0", "date": "2026-05-04"},
        {"metric": "body_weight", "value": "71.9", "date": "2026-05-05"},
    ]
    result = upload(owner_client, "measurements.csv", write_csv(rows)).json()
    assert result["tables"]["measurements.csv"]["added"] == 2
    assert len(owner_client.get("/api/v1/measurements").json()) == 2


def test_an_edited_value_updates_that_record(owner_client: TestClient):
    seed_everything(owner_client)
    rows = read_csv(export(owner_client), "measurements.csv")
    weight = next(r for r in rows if r["metric"] == "body_weight")
    weight["value"] = "72.0"
    result = upload(owner_client, "measurements.csv", write_csv(rows)).json()
    assert result["tables"]["measurements.csv"] == {
        "added": 0,
        "updated": 1,
        "unchanged": 1,
        "rejected": 0,
    }


def test_an_import_cannot_link_one_activity_twice(owner_client: TestClient):
    seed_everything(owner_client)
    rows = read_csv(export(owner_client), "planned_workouts.csv")
    rows[1]["activity_id"] = rows[0]["activity_id"]
    result = upload(owner_client, "planned_workouts.csv", write_csv(rows)).json()
    assert result["applied"] is False
    assert "already fulfils another planned workout" in result["errors"][0]["message"]


def test_unknown_files_are_refused(owner_client: TestClient):
    response = upload(owner_client, "notes.csv", b"a,b\n1,2\n")
    assert response.status_code == 422
    assert "Unknown file" in response.json()["detail"]
    assert upload(owner_client, "broken.zip", b"not a zip").status_code == 422


def owner_id(db) -> uuid.UUID:
    return db.scalar(select(User.id).where(User.username == "owner"))


def test_an_import_cannot_touch_another_accounts_records(owner_client: TestClient):
    seed_everything(owner_client)
    with owner_client.app.state.session_factory() as db:
        stranger = User(username="stranger", display_name="S", password_hash="x")
        db.add(stranger)
        db.flush()
        exercise = Exercise(
            user_id=stranger.id,
            name="Theirs",
            category="other",
            equipment="other",
            load="none",
            counts="reps",
        )
        activity = Activity(
            user_id=stranger.id, type="strength", local_date=dt.date(2026, 10, 1), extra={}
        )
        db.add_all([exercise, activity])
        db.flush()
        theirs = StrengthSet(activity_id=activity.id, position=0, exercise_id=exercise.id, reps=5)
        db.add(theirs)
        db.commit()
        their_set = str(theirs.id)

    rows = read_csv(export(owner_client), "strength_sets.csv")
    rows[0]["id"] = their_set
    rows[0]["reps"] = "99"
    result = upload(owner_client, "strength_sets.csv", write_csv(rows)).json()
    # The row becomes one of this account's own, under an id of its own, and nothing says
    # the other account's record exists.
    assert result["applied"] is True, result
    assert not any("another account" in e["message"] for e in result["errors"])
    with owner_client.app.state.session_factory() as db:
        kept = db.get(StrengthSet, uuid.UUID(their_set))
        assert (kept.activity_id, kept.reps) == (activity.id, 5)
        mine = db.get(StrengthSet, uuid.uuid5(owner_id(db), their_set))
        assert mine is not None and mine.reps == 99


def test_a_zip_that_unpacks_too_far_is_refused(owner_client: TestClient, monkeypatch):
    from openvitae.services import portability

    seed_everything(owner_client)
    archive = export(owner_client)
    monkeypatch.setattr(portability, "MAX_UNPACKED_BYTES", 1000)
    for name in ("export.zip", "training.xlsx"):
        refused = upload(owner_client, name, archive)
        assert refused.status_code == 422
        assert refused.json()["detail"].startswith("That file unpacks to more than")


def test_a_damaged_zip_gets_a_reason_not_an_error(owner_client: TestClient):
    def zipped(files: dict[str, bytes], method: int = zipfile.ZIP_STORED) -> bytes:
        buffer = io.BytesIO()
        with zipfile.ZipFile(buffer, "w", method) as archive:
            for name, content in files.items():
                archive.writestr(name, content)
        return buffer.getvalue()

    unreadable = zipped({"manifest.json": b"{not json", "activities.csv": b"id\n"})
    refused = upload(owner_client, "export.zip", unreadable)
    assert refused.status_code == 422
    assert refused.json()["detail"] == "The .zip's manifest.json couldn't be read"
    odd = zipped({"manifest.json": b'{"format": "openvitae-export", "version": "two"}'})
    assert upload(owner_client, "export.zip", odd).status_code == 422

    # A file in it that doesn't match its checksum, as after a broken download.
    content = b"id,date,type\n" + b"0" * 2000
    damaged = bytearray(zipped({"activities.csv": content}))
    start = damaged.index(content)
    damaged[start + 500 : start + 510] = b"x" * 10
    refused = upload(owner_client, "export.zip", bytes(damaged))
    assert refused.status_code == 422
    assert refused.json()["detail"] == "That .zip file is damaged: download or export it again"


def test_text_a_spreadsheet_would_run_is_exported_as_text(owner_client: TestClient):
    c = owner_client
    titles = ["=HYPERLINK(1)", "+1 rep", "-easy jog", "@home", "'=quoted", "''=twice", "plain"]
    for title in titles:
        body = {"type": "run", "date": "2026-10-05", "title": title, "extra": {}}
        assert c.post("/api/v1/activities", json=body).status_code == 201

    archive = export(c)
    cells = {row["title"] for row in read_csv(archive, "activities.csv")}
    assert cells == {
        "'=HYPERLINK(1)",
        "'+1 rep",
        "'-easy jog",
        "'@home",
        "''=quoted",
        "'''=twice",
        "plain",
    }
    # Imported back, nothing changes.
    report = upload(c, "export.zip", archive).json()
    assert report["applied"] and report["tables"]["activities.csv"]["updated"] == 0
    stored = {a["title"] for a in c.get("/api/v1/activities").json()}
    assert stored == set(titles)


def test_imported_activities_complete_the_plan(owner_client: TestClient):
    c = owner_client
    [planned] = c.post(
        "/api/v1/planned-workouts", json=[{"date": "2026-05-04", "type": "run"}]
    ).json()
    rows = [{"date": "2026-05-04", "type": "trail_run", "distance_m": "8000"}]
    assert upload(c, "activities.csv", write_csv(rows)).json()["applied"]
    [after] = c.get("/api/v1/planned-workouts").json()
    assert after["status"] == "completed" and after["activity"]["distance_m"] == 8000
    assert planned["id"] == after["id"]


def test_a_link_made_by_hand_moves_with_an_export(
    owner_client: TestClient, fresh_client: TestClient
):
    c = owner_client
    [planned] = c.post(
        "/api/v1/planned-workouts", json=[{"date": "2026-05-04", "type": "run"}]
    ).json()
    run = c.post(
        "/api/v1/activities", json={"type": "run", "date": "2026-05-05", "distance_m": 5000}
    ).json()
    c.patch(f"/api/v1/planned-workouts/{planned['id']}", json={"activity_id": run["id"]})
    archive = export(c)
    assert read_csv(archive, "planned_workouts.csv")[0]["linked_by_hand"] == "true"

    assert upload(fresh_client, "export.zip", archive).json()["applied"]
    fresh_client.patch(f"/api/v1/activities/{run['id']}", json={"date": "2026-05-06"})
    [after] = fresh_client.get("/api/v1/planned-workouts").json()
    assert after["activity"]["id"] == run["id"]


def test_the_repeated_hour_when_clocks_go_back_survives_a_round_trip(
    owner_client: TestClient,
):
    from sqlalchemy import select

    from openvitae.ids import uuid7

    c = owner_client
    c.patch("/api/v1/profile", json={"timezone": "America/New_York"})
    first, second = (dt.datetime(2026, 11, 1, h, 30, tzinfo=dt.UTC) for h in (5, 6))
    with c.app.state.session_factory() as db:
        user = db.scalar(select(User))
        for n, start in enumerate((first, second)):
            db.add(
                Activity(
                    id=uuid7(),
                    user_id=user.id,
                    type="run",
                    local_date=dt.date(2026, 11, 1),
                    start_at=start,
                    timezone="America/New_York",
                    duration_s=1800,
                    extra={},
                    source="file",
                    external_id=f"fit:{n}",
                )
            )
        db.commit()
    archive = export(c)
    # Both are 01:30 there: the second says which.
    assert sorted(r["start_time"] for r in read_csv(archive, "activities.csv")) == [
        "01:30:00",
        "01:30:00-05:00",
    ]

    result = upload(c, "export.zip", archive).json()
    assert result["tables"]["activities.csv"]["unchanged"] == 2
    starts = sorted(a["start_at"] for a in c.get("/api/v1/activities").json())
    assert [dt.datetime.fromisoformat(s.replace("Z", "+00:00")) for s in starts] == [
        first,
        second,
    ]
