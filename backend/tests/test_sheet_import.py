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
