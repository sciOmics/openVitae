"""The spreadsheet importer, on a workbook made up here: same layout, invented values."""

import datetime as dt
import io

import openpyxl
import pytest
from fastapi.testclient import TestClient

from openvitae.services.workbook import activity_type_for, arithmetic, convert, pounds_in

from .test_portability import upload

D = dt.date


def make_workbook() -> bytes:
    book = openpyxl.Workbook()
    plan = book.active
    plan.title = "Plan"
    plan.append(
        [
            "Week",
            "Date",
            "Day of Week",
            "Distance (km)",
            "Rolling Weekly Total",
            "Completed",
            "Notes",
        ]
    )
    plan.append([1, D(2026, 5, 3), "Sunday", 6, "=SUM(D2:D2)", True, "Easy"])
    plan.append([1, D(2026, 5, 5), "Tuesday", 8, "=SUM(D2:D3)", True, "Hills; Strides"])
    plan.append([1, D(2026, 5, 8), "Friday", 5, "=SUM(D2:D4)", "MISSED", "Recovery Week; MISSED"])

    runs = book.create_sheet("Runs")
    runs.append(
        [
            "Date",
            "Time (minutes)",
            "Distance (km)",
            "Average Pace (km/hr)",
            "7-Day Distance",
            "Average Cadence",
            "Average HR",
            "Max HR",
            "Recovery HR",
            "Shoes",
            "Temp (C)",
            "Humidity (%)",
            "Base Altitude (Meters)",
            "Elevation Gain (Meters)",
            "Terrain",
            "Location",
            "Notes",
        ]
    )
    runs.append(
        [
            D(2026, 5, 3),
            "=36+30/60",
            6.1,
            "=C2/(B2/60)",
            "=SUM(C2:C2)",
            168,
            141,
            160,
            "Not Measured",
            "Daily Trainer 3",
            18,
            60,
            12,
            40,
            "Road",
            "Riverside",
            "Felt easy",
        ]
    )
    runs.append(
        [
            D(2026, 5, 5),
            50.25,
            8.2,
            "=C3/(B3/60)",
            "=SUM(C2:C3)",
            170,
            150,
            171,
            120,
            "Ridge Trail 2",
            21,
            72,
            30,
            210,
            "Trail",
            "Hill park",
            None,
        ]
    )
    runs.append(
        [
            D(2026, 5, 6),
            "=29+(15/60)",
            5,
            "=C4/(B4/60)",
            "=SUM(C2:C4)",
            171,
            148,
            165,
            118,
            "daily trainer 3",
            16,
            55,
            12,
            25,
            "Road and gravel mix",
            "Riverside",
            None,
        ]
    )

    exercise = book.create_sheet("Exercise")
    exercise.append(["Date", "Activity"])
    for date, name in [
        (D(2026, 5, 4), "Upper A Strength Training"),
        (D(2026, 5, 4), "BJJ class"),
        (D(2026, 5, 7), "StairMaster - 15 Minutes"),
        (D(2026, 5, 9), "Banded Hip Exercises"),
        (D(2026, 5, 10), "Kayaking"),
    ]:
        exercise.append([date, name])

    body = book.create_sheet("Body")
    body.append(
        ["Date", "Mass (kg)", " Mass Rolling Average", "Body Fat %", "Fat Rolling Average", "BMI"]
    )
    body.append([D(2026, 5, 1), "=160.5/2.2", "NA", 22.4, "NA", "=(B2*2.2*703)/((70/1)^2)"])
    body.append([D(2026, 5, 8), "=159.4/2.2", "=AVERAGE(B2:B3)", 21.9, "=AVERAGE(D2:D3)", "=1"])
    body.append([D(2026, 5, 9), 72.0, "=AVERAGE(B2:B4)", None, None, None])

    heart = book.create_sheet("Heart")
    heart.append(["Date", "Resting Heart Rate", "HRV"])
    heart.append([D(2026, 5, 1), 56, 61])
    heart.append([D(2026, 5, 2), 55, None])

    fuel = book.create_sheet("Nutrition")
    fuel.append(
        [
            "Category",
            "Product",
            "Flavor",
            "Rating",
            "Carbs (g)",
            "Sodium (mg)",
            "Buy Again",
            "Notes",
        ]
    )
    fuel.append(["Gel", "Energy gel", "Ginger", "Good", 25, 50, "Yes", "40mg Caffeine"])
    fuel.append(["Gummies", "Fruit chews", "Berry", "Okay", 24, 80, "No", "Sticky"])
    fuel.append(["Solid Food", "Rice cake", "Plain", "Bad", 30, 120, "No", None])

    notes = book.create_sheet("Notes")
    notes.append(["https://example.com/weather"])
    notes.append(["175cm height"])
    notes.append(["Goal: 19.6% fat, 64.5kg"])

    buffer = io.BytesIO()
    book.save(buffer)
    return buffer.getvalue()


def test_cell_helpers():
    assert arithmetic("=36+30/60") == 36.5
    assert arithmetic("=29+(15/60)") == 29.25
    assert arithmetic("=SUM(C2:C3)") is None  # references aren't evaluated
    assert arithmetic("=__import__('os')") is None
    assert pounds_in("=160.5/2.2") == 160.5
    assert pounds_in("=(160.5)/2.2046") == 160.5
    assert pounds_in("=C2/2.2") is None
    assert [
        activity_type_for(name)
        for name in ["BJJ class", "Upper A Strength Training", "Yoga flow", "Kayaking"]
    ] == ["bjj", "strength", "yoga", "other"]


def test_converting_a_workbook():
    converted = convert(make_workbook())
    rows = converted.rows
    runs = [r for r in rows["activities.csv"] if r["type"] in ("run", "trail_run")]
    assert [(r["date"], r["type"], r["duration_s"], r["distance_m"]) for r in runs] == [
        ("2026-05-03", "run", 2190, 6100),
        ("2026-05-05", "trail_run", 3015, 8200),
        ("2026-05-06", "run", 1755, 5000),
    ]
    first = runs[0]
    assert (first["recovery_hr"], first["terrain"], first["location"]) == (
        None,
        "road",
        "Riverside",
    )
    assert runs[2]["terrain"] == "mixed"
    # Shoes are matched regardless of case; the first spelling names them.
    assert [g["name"] for g in rows["gear.csv"]] == ["Daily Trainer 3", "Ridge Trail 2"]
    assert runs[0]["gear_id"] == runs[2]["gear_id"]

    others = {r["title"]: r for r in rows["activities.csv"] if r.get("title")}
    assert others["StairMaster - 15 Minutes"]["type"] == "stair_climber"
    assert others["StairMaster - 15 Minutes"]["duration_s"] == 900
    assert others["Banded Hip Exercises"]["type"] == "strength"
    assert others["Kayaking"]["type"] == "other"

    weights = [r for r in rows["measurements.csv"] if r["metric"] == "body_weight"]
    assert [w["value"] for w in weights] == pytest.approx([72.802, 72.303, 72.0], abs=0.001)
    assert rows["profile.csv"] == [{"weight_unit": "lb", "height_m": 1.75}]

    planned = rows["planned_workouts.csv"]
    assert planned[0]["activity_id"] == runs[0]["id"]  # done, and a run that day
    assert planned[1]["activity_id"] == runs[1]["id"]
    assert "activity_id" not in planned[2] and "manual_status" not in planned[2]  # missed
    assert planned[1]["tags"] == ["Hills", "Strides"]
    assert planned[2]["tags"] == ["Recovery Week"]

    gel, chews, cake = rows["fuel.csv"]
    assert (gel["category"], gel["rating"], gel["buy_again"], gel["caffeine_mg"]) == (
        "gel",
        4,
        True,
        40,
    )
    assert (chews["category"], chews["rating"]) == ("chew", 3)
    assert (cake["category"], cake["rating"], cake["buy_again"]) == ("real_food", 1, False)

    goals = {g["metric"]: g for g in rows["goals.csv"]}
    assert (goals["body_fat"]["direction"], goals["body_fat"]["target_value"]) == ("at_most", 19.6)
    assert goals["body_weight"]["direction"] == "at_most"
    assert goals["body_weight"]["start_date"] == "2026-05-01"
    assert any("Kayaking → Other" in note for note in converted.notes)


def test_importing_a_workbook_previews_then_saves_once(owner_client: TestClient):
    c = owner_client
    content = make_workbook()
    preview = upload(c, "Training.xlsx", content, dry_run=True).json()
    assert preview["error_count"] == 0, preview["errors"]
    assert preview["tables"]["activities.csv"]["added"] == 8
    assert any("pounds" in note for note in preview["notes"])
    assert c.get("/api/v1/activities").json() == []

    saved = upload(c, "Training.xlsx", content).json()
    assert saved["applied"] and saved["error_count"] == 0, saved["errors"]
    assert c.get("/api/v1/profile").json()["weight_unit"] == "lb"
    plan = c.get("/api/v1/planned-workouts").json()
    assert [p["status"] for p in plan] == ["completed", "completed", "missed"]
    gear = {g["name"]: g for g in c.get("/api/v1/gear").json()}
    assert gear["Daily Trainer 3"]["distance_m"] == pytest.approx(11_100)
    goals = {g["metric"]: g for g in c.get("/api/v1/goals").json()}
    assert goals["body_fat"]["current"] is not None

    # The same workbook again changes nothing.
    again = upload(c, "Training.xlsx", content).json()
    assert all(t["added"] == t["updated"] == 0 for t in again["tables"].values()), again["tables"]


def test_unreadable_or_unrelated_spreadsheets_are_refused(owner_client: TestClient):
    response = upload(owner_client, "broken.xlsx", b"not a spreadsheet")
    assert response.status_code == 422 and "couldn't be opened" in response.json()["detail"]
    book = openpyxl.Workbook()
    book.active.append(["Something", "Else"])
    buffer = io.BytesIO()
    book.save(buffer)
    response = upload(owner_client, "other.xlsx", buffer.getvalue())
    assert response.status_code == 422 and "No sheets" in response.json()["detail"]


def test_the_command_line_writes_an_import_zip(tmp_path, capsys):
    import json
    import zipfile

    from openvitae.cli import main

    workbook = tmp_path / "Training.xlsx"
    workbook.write_bytes(make_workbook())
    assert main(["convert-workbook", str(workbook)]) == 0
    written = tmp_path / "Training.openvitae.zip"
    with zipfile.ZipFile(written) as archive:
        manifest = json.loads(archive.read("manifest.json"))
        assert manifest["files"]["activities.csv"] == 8
        assert archive.read("activities.csv").startswith(b"\xef\xbb\xbf")
    assert "Wrote" in capsys.readouterr().out
    assert main(["convert-workbook", str(tmp_path / "missing.xlsx")]) == 1


def test_a_side_table_beside_the_runs_is_left_out():
    """Shoe mileage kept to the right of the runs, after a blank column, has its own "Notes".
    A journal sheet goes to the journal; a sheet the importer doesn't know is named."""
    book = openpyxl.Workbook()
    runs = book.active
    runs.title = "Runs"
    runs.append(["Date", "Time (minutes)", "Distance (km)", "Notes", None, "Shoe", "Notes"])
    runs.append([D(2026, 5, 3), 30, 5, "Speed intervals", None, "Old pair", "Too tight"])
    runs.append([D(2026, 5, 5), 40, 7, None, None, "New pair", None])
    runs.append([D(2026, 5, 7), 35, 6, "Hills", None, None, None])
    journal = book.create_sheet("Journal")
    journal.append(["Date", "Entry"])
    journal.append([D(2026, 5, 4), "Slept badly"])
    journal.append([D(2026, 5, 5), None])
    book.create_sheet("Scratch").append(["Anything"])
    content = io.BytesIO()
    book.save(content)

    converted = convert(content.getvalue())
    notes = [r["notes"] for r in converted.rows["activities.csv"]]
    assert notes == ["Speed intervals", None, "Hills"]
    assert "gear.csv" not in converted.rows
    assert converted.rows["journal.csv"] == [
        {"id": converted.rows["journal.csv"][0]["id"], "date": "2026-05-04", "text": "Slept badly"}
    ]
    assert "Scratch: not a sheet this importer reads, so it was skipped." in converted.notes


def _edited(content: bytes, edit) -> bytes:
    book = openpyxl.load_workbook(io.BytesIO(content))
    edit(book)
    buffer = io.BytesIO()
    book.save(buffer)
    return buffer.getvalue()


def test_an_edited_workbook_updates_what_changed(owner_client: TestClient):
    c = owner_client
    content = make_workbook()
    assert upload(c, "Training.xlsx", content).json()["applied"]
    before = c.get("/api/v1/activities").json()

    def edit(book):
        runs = book["Runs"]
        runs.insert_rows(2)  # a run added at the top shifts every row below it
        runs["A2"], runs["B2"], runs["C2"] = D(2026, 5, 1), 30, 5.0
        runs["C4"] = 8.4  # and the trail run's distance corrected
        book["Body"].delete_rows(2)  # a weigh-in removed
        book["Exercise"]["B3"] = "BJJ open mat"  # a class renamed

    again = upload(c, "Training.xlsx", _edited(content, edit)).json()
    assert again["applied"], again["errors"]
    assert again["tables"]["activities.csv"] == {
        "added": 1,
        "updated": 2,
        "unchanged": 6,
        "rejected": 0,
    }
    assert again["tables"]["measurements.csv"]["added"] == 0
    after = c.get("/api/v1/activities").json()
    assert len(after) == len(before) + 1
    assert {a["title"] for a in after} >= {"BJJ open mat"}
    assert next(a for a in after if a["type"] == "trail_run")["distance_m"] == 8400
    # The plan still points at the runs.
    plan = c.get("/api/v1/planned-workouts").json()
    assert [p["status"] for p in plan] == ["completed", "completed", "missed"]


def test_rows_an_import_by_row_number_made_are_kept(owner_client: TestClient):
    """Workbooks were once imported with ids from each row's number; importing one now updates
    those rows rather than adding them again."""
    import uuid

    from openvitae.services.portability import TABLES, write_zip
    from openvitae.services.workbook import NAMESPACE, to_csv_files

    c = owner_client
    content = make_workbook()
    converted = convert(content)
    old: dict[str, str] = {}
    for file, rows in converted.rows.items():
        for number, row in enumerate(rows):
            if "id" in row and file != "gear.csv" and file != "goals.csv":
                old[row["id"]] = row["id"] = str(uuid.uuid5(NAMESPACE, f"{file}|{number}"))
    for row in converted.rows["planned_workouts.csv"]:
        if "activity_id" in row:
            row["activity_id"] = old[row["activity_id"]]
    columns = {table.file: table.columns for table in TABLES}
    files = to_csv_files(converted, columns)
    assert upload(c, "earlier.zip", write_zip(files)).json()["applied"]
    count = len(c.get("/api/v1/activities").json())

    again = upload(c, "Training.xlsx", content).json()
    assert again["applied"], again["errors"]
    assert all(t["added"] == 0 for t in again["tables"].values()), again["tables"]
    assert len(c.get("/api/v1/activities").json()) == count
    assert {a["id"] for a in c.get("/api/v1/activities").json()} <= set(old.values())
