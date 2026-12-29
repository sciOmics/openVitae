"""Measurements from other apps' files, with the columns chosen by the person."""

import datetime as dt
import io
import json

import openpyxl
from fastapi.testclient import TestClient

SCALE = (
    b"Date,Time,Weight (lb),Body Fat %,Notes\n"
    b"03/14/2026,07:01,181.4,21.8,after a run\n"
    b"03/15/2026,07:03,180.6,,\n"
)


def send(client: TestClient, content: bytes, mapping=None, *, name="scale.csv", dry_run=True):
    files = {"file": (name, content, "application/octet-stream")}
    if mapping is None:
        return client.post("/api/v1/import/sheet", files=files)
    return client.post(
        "/api/v1/import/sheet/measurements",
        params={"dry_run": str(dry_run).lower()},
        files=files,
        data={"mapping": json.dumps(mapping)},
    )


def readings(client: TestClient, metric: str) -> list[tuple]:
    found = client.get("/api/v1/measurements", params={"metric": metric}).json()
    return sorted((m["date"], m["time"], round(m["value"], 2)) for m in found)


def test_columns_are_guessed_and_the_readings_go_in_once(owner_client: TestClient):
    c = owner_client
    c.patch("/api/v1/profile", json={"timezone": "UTC"})
    preview = send(c, SCALE).json()
    assert preview["columns"] == ["Date", "Time", "Weight (lb)", "Body Fat %", "Notes"]
    assert preview["sample"][1] == ["03/15/2026", "07:03", "180.6", "", ""]
    found = (preview["rows"], preview["date_column"], preview["time_column"], preview["date_order"])
    assert found == (2, 0, 1, "mdy")
    assert preview["metrics"] == [
        {"column": 2, "metric": "body_weight", "unit": "lb"},
        {"column": 3, "metric": "body_fat", "unit": None},
    ]
    mapping = {key: preview[key] for key in ("date_column", "time_column", "date_order", "metrics")}

    checked = send(c, SCALE, mapping).json()
    assert (checked["applied"], checked["added"], checked["error_count"]) == (False, 3, 0)
    assert readings(c, "body_weight") == []  # a check saves nothing

    done = send(c, SCALE, mapping, dry_run=False).json()
    assert (done["applied"], done["added"]) == (True, 3)
    assert readings(c, "body_weight") == [
        ("2026-03-14", "07:01:00", 82.28),
        ("2026-03-15", "07:03:00", 81.92),
    ]
    assert readings(c, "body_fat") == [("2026-03-14", "07:01:00", 21.8)]
    again = send(c, SCALE, mapping, dry_run=False).json()
    assert (again["added"], again["updated"], again["unchanged"]) == (0, 0, 3)


def test_problems_are_given_by_line_and_nothing_is_saved(owner_client: TestClient):
    c = owner_client
    content = (
        b"Date,Weight (kg),Body fat (%)\n"
        b"2026-03-14,82.28,21.8\n"
        b"yesterday,80,\n"
        b"2026-03-16,heavy,95\n"
    )
    mapping = {
        "date_column": 0,
        "date_order": "ymd",
        "metrics": [{"column": 1, "metric": "body_weight"}, {"column": 2, "metric": "body_fat"}],
    }
    result = send(c, content, mapping, dry_run=False).json()
    assert (result["applied"], result["error_count"]) == (False, 3)
    assert result["errors"][:2] == [
        "Line 3: couldn't read the date 'yesterday'",
        "Line 4, Weight (kg): not a number ('heavy')",
    ]
    assert result["errors"][2].startswith("Line 4, Body fat (%): ")
    assert readings(c, "body_weight") == []


def test_a_spreadsheet_with_dates_in_its_cells(owner_client: TestClient):
    c = owner_client
    c.patch("/api/v1/profile", json={"timezone": "UTC"})
    book = openpyxl.Workbook()
    sheet = book.active
    sheet.append(["When", "Waist (cm)", "Resting HR"])
    sheet.append([dt.datetime(2026, 3, 14, 7, 30), 88.4, 52])
    out = io.BytesIO()
    book.save(out)
    content = out.getvalue()
    preview = send(c, content, name="tracker.xlsx").json()
    assert (preview["date_column"], preview["time_column"]) == (0, None)
    assert preview["metrics"] == [
        {"column": 1, "metric": "waist", "unit": "cm"},
        {"column": 2, "metric": "resting_hr", "unit": None},
    ]
    mapping = {key: preview[key] for key in ("date_column", "time_column", "date_order", "metrics")}
    assert send(c, content, mapping, name="tracker.xlsx", dry_run=False).json()["applied"]
    assert readings(c, "waist") == [("2026-03-14", "07:30:00", 88.4)]


def test_two_readings_on_a_day_without_times_are_both_kept(owner_client: TestClient):
    c = owner_client
    two = b"Date,Weight (kg)\n2026-03-14,82.4\n2026-03-14,81.2\n2026-03-15,81.9\n"
    preview = send(c, two).json()
    mapping = {k: preview[k] for k in ("date_column", "time_column", "date_order", "metrics")}
    assert send(c, two, mapping, dry_run=False).json()["added"] == 3
    assert [r[2] for r in readings(c, "body_weight")] == [81.2, 82.4, 81.9]
    # Importing it again changes nothing.
    again = send(c, two, mapping, dry_run=False).json()
    assert (again["added"], again["unchanged"]) == (0, 3)


def test_mappings_and_files_are_checked(owner_client: TestClient):
    c = owner_client
    base = {"date_column": 0, "date_order": "mdy"}
    assert send(c, SCALE, {"date_column": 0}).status_code == 422
    unknown = send(c, SCALE, {**base, "metrics": [{"column": 2, "metric": "mood"}]})
    assert unknown.json()["detail"] == "Unknown column 2 or metric 'mood'"
    pounds = send(
        c, SCALE, {**base, "metrics": [{"column": 3, "metric": "body_fat", "unit": "lb"}]}
    )
    assert pounds.json()["detail"] == "Body fat can't be in lb"
    beyond = send(c, SCALE, {**base, "metrics": [{"column": 9, "metric": "body_fat"}]})
    assert beyond.status_code == 422
    empty = send(c, b"Date,Weight\n")
    assert empty.json()["detail"].startswith("The file needs a row of column names")


# An export from a running app: dates with times, durations in seconds, distances in km.
LOG = (
    b"Activity ID,Activity Date,Activity Name,Activity Type,Elapsed Time,Distance,Max Heart Rate,"
    b"Moving Time,Elevation Gain,Average Heart Rate,Calories,Relative Effort\n"
    b'7,"Oct 4, 2026, 7:12:05 AM",Lakeside loop,Run,2914,9.42,,2861,41.7,137,612,\n'
    b'8,"Oct 5, 2026, 6:30:00 PM",Commute,Ride,1530,11.8,,1488,52.6,,301,\n'
    b'9,"Oct 6, 2026, 12:05:00 PM",Lunch lift,Weight Training,2700,0,,,,,,\n'
)
# One from a watch maker's site: durations like clocks, "--" for nothing.
WATCH = (
    b"Activity Type,Date,Title,Distance,Calories,Time,Avg HR,Max HR,Total Ascent\n"
    b"Running,2026-10-07 06:45:10,Easy morning,8.15,540,00:47:21,129,,46.2\n"
    b"Strength Training,2026-10-08 17:30:00,Upper,0.00,250,00:42:10,96,,--\n"
)


def send_activities(client: TestClient, content: bytes, mapping: dict, *, dry_run=True):
    return client.post(
        "/api/v1/import/sheet/activities",
        params={"dry_run": str(dry_run).lower()},
        files={"file": ("log.csv", content, "application/octet-stream")},
        data={"mapping": json.dumps(mapping)},
    )


def activity_mapping(preview: dict, **types: str) -> dict:
    return {
        "date_column": preview["date_column"],
        "time_column": preview["activity_time_column"],
        "date_order": preview["date_order"],
        "fields": preview["activity_fields"],
        "types": types,
    }


def test_activities_from_another_app_go_in_once(owner_client: TestClient):
    c = owner_client
    c.patch("/api/v1/profile", json={"timezone": "UTC"})
    preview = send(c, LOG).json()
    assert (preview["date_column"], preview["activity_time_column"]) == (1, None)  # in the date
    assert {f["field"]: (f["column"], f["unit"]) for f in preview["activity_fields"]} == {
        "title": (2, None),
        "type": (3, None),
        "duration_s": (4, "s"),
        "distance_m": (5, "km"),
        "max_hr": (6, None),
        "moving_s": (7, "s"),
        "elevation_gain_m": (8, "m"),
        "avg_hr": (9, None),
        "calories": (10, None),
    }
    [kinds] = [v["values"] for v in preview["values"] if v["column"] == 3]
    assert [(k["value"], k["type"]) for k in kinds] == [
        ("Ride", "bike"),
        ("Run", "run"),
        ("Weight Training", "strength"),
    ]

    mapping = activity_mapping(preview)
    checked = send_activities(c, LOG, mapping).json()
    assert (checked["applied"], checked["added"], checked["error_count"]) == (False, 3, 0)
    assert c.get("/api/v1/activities").json() == []  # a check saves nothing
    done = send_activities(c, LOG, mapping, dry_run=False).json()
    assert (done["applied"], done["added"]) == (True, 3)
    run = next(a for a in c.get("/api/v1/activities").json() if a["type"] == "run")
    when = ("2026-10-04", "07:12:05")
    assert (run["date"], run["start_time"], run["title"]) == (*when, "Lakeside loop")
    found = (run["duration_s"], run["moving_s"], run["distance_m"], run["elevation_gain_m"])
    assert found == (2914, 2861, 9420, 41.7)
    assert (run["avg_hr"], run["calories"]) == (137, 612)
    again = send_activities(c, LOG, mapping, dry_run=False).json()
    assert (again["added"], again["updated"], again["unchanged"]) == (0, 0, 3)

    # A kind chosen otherwise: rides become walks (say), on importing again.
    walks = send_activities(c, LOG, activity_mapping(preview, Ride="walk"), dry_run=False).json()
    assert (walks["updated"], walks["unchanged"]) == (1, 2)


def test_activities_already_here_are_left_out(owner_client: TestClient):
    c = owner_client
    c.patch("/api/v1/profile", json={"timezone": "UTC"})
    by_hand = {"type": "run", "date": "2026-10-07", "distance_m": 8150, "rpe": 3, "extra": {}}
    c.post("/api/v1/activities", json=by_hand)
    preview = send(c, WATCH).json()
    fields = {f["field"]: f["unit"] for f in preview["activity_fields"]}
    assert (fields["duration_s"], fields["distance_m"]) == ("time", "km")
    done = send_activities(c, WATCH, activity_mapping(preview), dry_run=False).json()
    assert (done["applied"], done["added"], done["skipped"], done["error_count"]) == (True, 1, 1, 0)
    lift = next(a for a in c.get("/api/v1/activities").json() if a["type"] == "strength")
    assert (lift["duration_s"], lift["avg_hr"], lift["elevation_gain_m"]) == (2530, 96, None)
    assert len(c.get("/api/v1/activities").json()) == 2  # the run logged by hand stays as it was


def test_activity_problems_are_given_by_line(owner_client: TestClient):
    c = owner_client
    bad = WATCH.replace(b"00:47:21", b"about an hour").replace(b",96,", b",960,")
    preview = send(c, bad).json()
    checked = send_activities(c, bad, activity_mapping(preview)).json()
    assert checked["applied"] is False and checked["error_count"] == 2
    assert checked["errors"][0] == "Line 2, Time: not a duration ('about an hour')"
    assert checked["errors"][1].startswith("Line 3: avg_hr")
    unknown = {**activity_mapping(preview), "types": {"Running": "parkour"}}
    assert send_activities(c, bad, unknown).status_code == 422


def test_a_row_that_changed_updates_its_activity(owner_client: TestClient):
    c = owner_client
    c.patch("/api/v1/profile", json={"timezone": "UTC"})
    mapping = activity_mapping(send(c, LOG).json())
    assert send_activities(c, LOG, mapping, dry_run=False).json()["added"] == 3

    # The same export a week later: the run was renamed in the other app.
    later = LOG.replace(b"Lakeside loop", b"Lakeside loop (PB!)")
    again = send_activities(c, later, mapping, dry_run=False).json()
    assert (again["added"], again["updated"], again["unchanged"]) == (0, 1, 2)
    runs = [a for a in c.get("/api/v1/activities").json() if a["type"] == "run"]
    assert [r["title"] for r in runs] == ["Lakeside loop (PB!)"]
