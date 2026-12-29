import datetime as dt
import gzip
import io
import os
import time
import zipfile
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from garmin_fit_sdk import Encoder

from openvitae.config import Settings
from openvitae.services import recordings
from openvitae.services.import_folder import scan_import_folder
from openvitae.services.parsing import FileProblem, NotAnActivity, parse

from .recordings import MESG, START, fit_activity, gpx_activity, semicircles, tcx_activity
from .test_tokens import as_script, make_token, without_session

UPLOAD = "/api/v1/activity-files"


@pytest.fixture
def client(owner_client: TestClient) -> TestClient:
    # The watch in these files is set to UTC+2 in May: the same as Zurich.
    owner_client.patch("/api/v1/profile", json={"timezone": "Europe/Zurich"})
    return owner_client


def upload(client: TestClient, *files: tuple[str, bytes]) -> list[dict]:
    response = client.post(UPLOAD, files=[("files", (name, data)) for name, data in files])
    assert response.status_code == 200, response.text
    return response.json()["outcomes"]


def activity(client: TestClient, activity_id: str) -> dict:
    return client.get(f"/api/v1/activities/{activity_id}").json()


def zipped(*files: tuple[str, bytes]) -> bytes:
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w") as archive:
        for name, data in files:
            archive.writestr(name, data)
    return buffer.getvalue()


# --- Reading files ---------------------------------------------------------------------------


def test_fit_files_are_read_with_laps_and_samples():
    [run] = parse("fit", fit_activity(sub_sport="trail", rpe=70), "fallback")
    assert run.type == "trail_run" and run.terrain == "trail"
    assert run.external_id == f"fit:garmin-3900000001-{int(START.timestamp())}"
    assert run.utc_offset == dt.timedelta(hours=2)
    assert (run.duration_s, run.distance_m, run.elevation_gain_m) == (1800, 5400, 41)
    assert run.avg_cadence == 168  # one foot's 84 strides a minute is 168 steps
    assert run.rpe == 7  # Garmin stores perceived effort as 10 to 100
    assert run.start_altitude_m == 400
    assert [lap.distance_m for lap in run.laps] == [2700, 2700]
    assert [lap.trigger for lap in run.laps] == ["distance", "session_end"]
    samples = run.samples
    assert list(samples) == ["t", "lat", "lon", "alt", "dist", "speed", "hr", "cad", "temp"]
    assert len(samples["t"]) == 1801 and samples["lat"][0] == pytest.approx(45.81, abs=1e-6)


def test_files_that_are_not_activities_are_told_apart():
    with pytest.raises(NotAnActivity, match="monitoring"):
        parse("fit", fit_activity(file_type="monitoring_b"), "x")
    with pytest.raises(FileProblem, match="isn't a FIT file"):
        parse("fit", b"not a fit file at all", "x")
    with pytest.raises(FileProblem, match="route"):
        parse("gpx", gpx_activity(times=False), "x")
    with pytest.raises(FileProblem, match="valid XML"):
        parse("gpx", b"<gpx><trk>", "x")


def test_a_fit_file_cut_short_is_read_from_its_samples():
    whole = fit_activity(summary=False)
    [run] = parse("fit", whole[: len(whole) * 2 // 3], "x")
    assert run.duration_s and 1000 < run.duration_s < 1300
    assert run.distance_m == pytest.approx(run.duration_s * 3)
    assert run.avg_hr and run.moving_s
    assert any("damaged" in note for note in run.notes)


def test_gpx_totals_are_worked_out_and_the_type_guessed():
    [walk] = parse("gpx", gpx_activity(speed=1.2), "x")
    assert walk.type == "walk" and walk.title == "Lunch loop"
    assert walk.distance_m == pytest.approx(1440, rel=0.001)
    assert walk.elevation_gain_m == pytest.approx(45, rel=0.15)
    assert walk.avg_hr == 140 and walk.max_hr == 150
    assert walk.avg_cadence == 168
    assert any("guessed" in note for note in walk.notes)
    [ride] = parse("gpx", gpx_activity(kind="cycling"), "x")
    assert ride.type == "bike" and not ride.notes


def test_tcx_laps_and_totals():
    [run] = parse("tcx", tcx_activity(), "x")
    assert run.type == "run" and run.device == "Test Watch"
    assert run.distance_m == pytest.approx(3600, abs=5)
    assert run.calories == 300 and run.avg_cadence == 168
    assert [lap.duration_s for lap in run.laps] == [600, 600]
    assert all(lap.elevation_gain_m for lap in run.laps)


# --- Importing -------------------------------------------------------------------------------


def test_uploading_a_fit_file_adds_an_activity_with_its_details(
    client: TestClient, settings: Settings
):
    data = fit_activity(sub_sport="trail")
    [outcome] = upload(client, ("morning.fit", data))
    assert outcome["status"] == "added" and outcome["date"] == "2026-05-02"
    assert outcome["type"] == "trail_run"
    run = activity(client, outcome["activity_id"])
    assert run["source"] == "file" and run["timezone"] == "Europe/Zurich"
    assert run["start_time"] == "09:00:00"
    assert run["distance_m"] == 5400 and run["avg_hr"] and run["terrain"] == "trail"
    assert run["has_stream"] and run["has_route"]
    assert run["extra"] == {"device": "Garmin hrm1"}

    stream = client.get(f"/api/v1/activities/{run['id']}/stream").json()
    assert stream["point_count"] == 1801 and stream["has_route"]
    assert len(stream["data"]["t"]) == 1801
    thinned = client.get(f"/api/v1/activities/{run['id']}/stream?max_points=200").json()
    assert len(thinned["data"]["hr"]) == 200 and thinned["data"]["t"][-1] == 1800

    laps = client.get(f"/api/v1/activities/{run['id']}/laps").json()
    assert [lap["position"] for lap in laps] == [0, 1]

    [file] = client.get(f"/api/v1/activities/{run['id']}/files").json()
    assert file["original_name"] == "morning.fit" and file["size_bytes"] == len(data)
    download = client.get(f"/api/v1/activity-files/{file['id']}")
    assert download.status_code == 200 and download.content == data
    assert "morning.fit" in download.headers["content-disposition"]
    stored = list(settings.files_dir.rglob("*.fit"))
    assert len(stored) == 1 and stored[0].read_bytes() == data


def test_the_same_recording_twice_is_a_duplicate(client: TestClient):
    data = fit_activity()
    [first] = upload(client, ("a.fit", data))
    [again] = upload(client, ("renamed.fit", data))
    assert again["status"] == "duplicate" and again["activity_id"] == first["activity_id"]
    # A different copy of the same recording (here: an extra byte at the end).
    [copy] = upload(client, ("copy.fit", data + b"\0"))
    assert copy["status"] == "duplicate"
    assert len(client.get("/api/v1/activities").json()) == 1


def test_zip_and_gz_files_are_unpacked(client: TestClient):
    later = START + dt.timedelta(days=1)
    bundle = zipped(
        ("export/one.gpx", gpx_activity()),
        ("export/two.tcx", tcx_activity(start=later)),
        ("export/notes.txt", b"not a recording"),
        ("__MACOSX/export/._one.gpx", b"junk"),
    )
    outcomes = upload(
        client,
        ("export.zip", bundle),
        ("three.fit.gz", gzip.compress(fit_activity(start=later + dt.timedelta(days=1)))),
        ("readme.txt", b"hello"),
    )
    statuses = {o["name"]: o["status"] for o in outcomes}
    assert statuses == {
        "one.gpx": "added",
        "two.tcx": "added",
        "three.fit": "added",
        "readme.txt": "skipped",
    }


def test_oversized_files_are_refused(client: TestClient, monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setattr(recordings, "MAX_RECORDING_BYTES", 10_000)
    big = gpx_activity()
    outcomes = upload(
        client, ("big.gpx", big), ("big.zip", zipped(("in.gpx", big))), ("small.fit", b"x" * 50)
    )
    assert [o["status"] for o in outcomes] == ["failed", "failed", "failed"]
    assert outcomes[0]["message"].startswith("Larger than 50 MB")
    assert outcomes[1]["name"] == "in.gpx"


def test_broken_files_fail_without_stopping_the_rest(client: TestClient):
    outcomes = upload(
        client, ("bad.fit", b"\x0e\x10garbage"), ("good.gpx", gpx_activity()), ("x.gpx", b"<")
    )
    assert [o["status"] for o in outcomes] == ["failed", "added", "failed"]
    assert outcomes[0]["message"] == "This isn't a FIT file"


def test_a_recording_completes_the_activity_entered_by_hand(client: TestClient):
    logged = client.post(
        "/api/v1/activities",
        json={
            "type": "trail_run",
            "date": "2026-05-02",
            "distance_m": 5300,
            "duration_s": 1900,
            "rpe": 6,
            "notes": "Felt good",
            "title": "Hill loop",
        },
    ).json()
    [outcome] = upload(client, ("run.fit", fit_activity(rpe=90)))
    assert outcome["status"] == "merged" and outcome["activity_id"] == logged["id"]
    run = activity(client, logged["id"])
    # The device's measurements and start time win...
    assert run["distance_m"] == 5400 and run["duration_s"] == 1800
    assert run["start_time"] == "09:00:00" and run["source"] == "file"
    # ...and what only you know stays.
    assert (run["type"], run["rpe"], run["notes"], run["title"]) == (
        "trail_run",
        6,
        "Felt good",
        "Hill loop",
    )
    assert run["has_stream"]


def test_matching_needs_times_to_overlap(client: TestClient):
    morning = {"type": "run", "date": "2026-05-02", "timezone": "Europe/Zurich"}
    overlapping = client.post(
        "/api/v1/activities", json={**morning, "start_time": "09:05", "duration_s": 1800}
    ).json()
    separate = client.post(
        "/api/v1/activities", json={**morning, "start_time": "11:00", "duration_s": 1800}
    ).json()
    [outcome] = upload(client, ("run.fit", fit_activity()))
    assert outcome["activity_id"] == overlapping["id"]
    assert activity(client, separate["id"])["source"] == "manual"
    # A bike ride at the same time is a different session.
    ride = client.post(
        "/api/v1/activities",
        json={**morning, "type": "bike", "start_time": "07:00", "duration_s": 3600},
    ).json()
    [other] = upload(client, ("early.fit", fit_activity(start=START - dt.timedelta(hours=2))))
    assert other["status"] == "added" and other["activity_id"] != ride["id"]


def test_a_second_device_fills_gaps_but_keeps_the_first(client: TestClient):
    [first] = upload(client, ("watch.fit", fit_activity()))
    run = activity(client, first["activity_id"])
    [second] = upload(client, ("phone.gpx", gpx_activity(seconds=1700)))
    assert second["status"] == "merged" and second["activity_id"] == run["id"]
    after = activity(client, run["id"])
    assert after["distance_m"] == run["distance_m"] and after["title"] == "Lunch loop"
    files = client.get(f"/api/v1/activities/{run['id']}/files").json()
    assert [f["kind"] for f in files] == ["fit", "gpx"]
    stream = client.get(f"/api/v1/activities/{run['id']}/stream").json()
    assert stream["point_count"] == 1801  # still the watch's samples


def test_a_match_can_be_undone(client: TestClient, settings: Settings):
    logged = client.post(
        "/api/v1/activities",
        json={
            "type": "trail_run",
            "date": "2026-05-02",
            "distance_m": 5300,
            "duration_s": 1900,
            "rpe": 6,
            "notes": "Felt good",
            "extra": {},
        },
    ).json()
    [outcome] = upload(client, ("run.fit", fit_activity()))
    assert outcome["activity_id"] == logged["id"]
    [file] = client.get(f"/api/v1/activities/{logged['id']}/files").json()
    assert file["matched"]

    response = client.post(f"/api/v1/activity-files/{file['id']}/separate")
    assert response.status_code == 200, response.text
    original, separated = response.json()["original"], response.json()["separated"]
    # What you entered is back, as it was...
    assert (original["distance_m"], original["duration_s"]) == (5300, 1900)
    assert original["start_time"] is None and original["source"] == "manual"
    assert original["rpe"] == 6 and original["notes"] == "Felt good"
    assert original["extra"] == {} and not original["has_stream"]
    # ...and the recording is an activity of its own, with its samples and laps.
    assert separated["distance_m"] == 5400 and separated["has_stream"]
    assert separated["source"] == "file" and separated["start_time"] == "09:00:00"
    assert len(client.get(f"/api/v1/activities/{separated['id']}/laps").json()) == 2
    assert client.get(f"/api/v1/activities/{logged['id']}/laps").json() == []
    [moved] = client.get(f"/api/v1/activities/{separated['id']}/files").json()
    assert moved["id"] == file["id"] and not moved["matched"]
    again = client.post(f"/api/v1/activity-files/{file['id']}/separate")
    assert again.status_code == 409 and "nothing to separate" in again.json()["detail"]


def test_a_second_recording_can_be_separated_with_its_samples(client: TestClient):
    [first] = upload(client, ("watch.fit", fit_activity()))
    [second] = upload(client, ("phone.gpx", gpx_activity(seconds=1700)))
    assert second["activity_id"] == first["activity_id"]
    files = client.get(f"/api/v1/activities/{first['activity_id']}/files").json()
    gpx = next(f for f in files if f["kind"] == "gpx")
    separated = client.post(f"/api/v1/activity-files/{gpx['id']}/separate").json()
    assert separated["original"]["title"] is None  # the GPX's name goes with it
    assert separated["original"]["has_stream"]  # the watch's samples stay
    assert separated["separated"]["title"] == "Lunch loop"
    stream = client.get(f"/api/v1/activities/{separated['separated']['id']}/stream").json()
    assert stream["point_count"] == 1701


def test_device_time_zone_is_kept_when_travelling(client: TestClient):
    # Indoors, there's only the offset the watch recorded to go by.
    trip = fit_activity(utc_offset_hours=-4, outdoors=False)
    [outcome] = upload(client, ("trip.fit", trip))
    run = activity(client, outcome["activity_id"])
    assert run["timezone"] == "Etc/GMT+4" and run["start_time"] == "03:00:00"
    late = fit_activity(start=START + dt.timedelta(hours=16), utc_offset_hours=-4, outdoors=False)
    [late] = upload(client, ("late.fit", late))
    # 23:00 UTC is still the 2nd where the watch was, though the 3rd in Zurich.
    assert late["date"] == "2026-05-02"
    # An offset of no whole hours gets a zone that has it.
    india = fit_activity(start=START + dt.timedelta(days=1), utc_offset_hours=5.5, outdoors=False)
    [indoors] = upload(client, ("india.fit", india))
    assert activity(client, indoors["activity_id"])["timezone"] == "Asia/Kolkata"


def test_where_a_recording_started_gives_its_time_zone(client: TestClient):
    # GPX files keep no offset: the place decides. 19:00 UTC is already the next day in Delhi.
    evening = START.replace(hour=19)
    delhi = gpx_activity(start=evening, origin=(28.61, 77.21))
    [outcome] = upload(client, ("delhi.gpx", delhi))
    run = activity(client, outcome["activity_id"])
    assert (run["timezone"], run["date"], run["start_time"]) == (
        "Asia/Kolkata",
        "2026-05-03",
        "00:30:00",
    )
    # At home (the profile's zone has the same offset there), the profile's zone is kept.
    [home] = upload(client, ("home.gpx", gpx_activity(start=START + dt.timedelta(days=2))))
    assert activity(client, home["activity_id"])["timezone"] == "Europe/Zurich"


def test_new_activities_get_default_gear_and_complete_the_plan(client: TestClient):
    shoes = client.post(
        "/api/v1/gear",
        json={"name": "Trail shoes", "default_for": ["trail_run"], "started_on": "2026-03-01"},
    ).json()
    [planned] = client.post(
        "/api/v1/planned-workouts", json=[{"date": "2026-05-02", "type": "run"}]
    ).json()
    [outcome] = upload(client, ("run.fit", fit_activity(sub_sport="trail")))
    assert activity(client, outcome["activity_id"])["gear_id"] == shoes["id"]
    listed = client.get("/api/v1/planned-workouts").json()
    status = next(p for p in listed if p["id"] == planned["id"])
    assert status["status"] == "completed" and status["activity"]["id"] == outcome["activity_id"]
    # Not shoes you didn't have yet.
    earlier = fit_activity(sub_sport="trail", start=START - dt.timedelta(days=90))
    [before] = upload(client, ("old.fit", earlier))
    assert activity(client, before["activity_id"])["gear_id"] is None


def test_watch_profiles_named_like_your_types_pick_the_type(client: TestClient):
    client.post(
        "/api/v1/activity-types",
        json={"name": "Rucking", "category": "endurance", "has_distance": True},
    )
    [bjj] = upload(
        client,
        (
            "bjj.fit",
            fit_activity(
                sport="training", sub_sport="cardio_training", profile_name="BJJ", speed=0
            ),
        ),
    )
    assert bjj["type"] == "bjj"
    later = START + dt.timedelta(days=2)
    [ruck] = upload(
        client,
        ("ruck.fit", fit_activity(start=later, sport="hiking", profile_name="Rucking")),
    )
    assert ruck["type"] == "my_rucking"


def test_implausible_values_are_left_out(client: TestClient):
    [outcome] = upload(client, ("odd.fit", fit_activity(max_hr=254)))
    assert activity(client, outcome["activity_id"])["max_hr"] is None


def test_multisport_files_become_one_activity_per_sport(client: TestClient):
    encoder = Encoder()
    encoder.write_mesg(
        {
            "mesg_num": MESG["FILE_ID"],
            "type": "activity",
            "manufacturer": "garmin",
            "serial_number": 7,
            "time_created": START,
        }
    )
    for i in range(3601):
        encoder.write_mesg(
            {
                "mesg_num": MESG["RECORD"],
                "timestamp": START + dt.timedelta(seconds=i),
                "position_lat": semicircles(46.37 + i * 1e-5),
                "position_long": semicircles(7.52),
                "heart_rate": 140,
            }
        )
    for n, (sport, offset) in enumerate([("running", 0), ("transition", 1800), ("cycling", 1900)]):
        encoder.write_mesg(
            {
                "mesg_num": MESG["SESSION"],
                "start_time": START + dt.timedelta(seconds=offset),
                "timestamp": START + dt.timedelta(seconds=offset + 100),
                "total_elapsed_time": 1700 if n != 1 else 100,
                "total_distance": 5000.0 if n == 0 else 20000.0,
                "sport": sport,
            }
        )
    outcomes = upload(client, ("brick.fit", encoder.close()))
    types = [o["type"] for o in outcomes]
    assert types == ["run", "bike"] and len({o["activity_id"] for o in outcomes}) == 2
    ride = activity(client, outcomes[1]["activity_id"])
    assert ride["external_id"].endswith("#2") and ride["start_time"] == "09:31:40"


def test_deleting_an_activity_deletes_its_files(client: TestClient, settings: Settings):
    [outcome] = upload(client, ("run.fit", fit_activity()))
    assert list(settings.files_dir.rglob("*.fit"))
    client.delete(f"/api/v1/activities/{outcome['activity_id']}")
    assert not list(settings.files_dir.rglob("*.fit"))
    # So it can be imported again.
    [again] = upload(client, ("run.fit", fit_activity()))
    assert again["status"] == "added"


def test_restored_activities_take_their_recordings_back(client: TestClient):
    [outcome] = upload(client, ("run.fit", fit_activity()))
    exported = client.get("/api/v1/export").content
    client.delete(f"/api/v1/activities/{outcome['activity_id']}")
    applied = client.post(
        "/api/v1/import?dry_run=false", files={"file": ("export.zip", exported)}
    ).json()
    assert applied["applied"], applied
    restored = client.get("/api/v1/activities").json()[0]
    assert not restored["has_stream"]
    [again] = upload(client, ("run.fit", fit_activity()))
    assert again["status"] == "merged" and again["activity_id"] == restored["id"]
    assert activity(client, restored["id"])["has_stream"]


def test_scripts_with_a_write_token_can_upload(client: TestClient):
    reader = make_token(client, name="Read", scope="read")["token"]
    writer = make_token(client, name="Write", scope="write")["token"]
    c = without_session(client)
    files = [("files", ("run.fit", fit_activity()))]
    assert as_script(c, "POST", UPLOAD, reader, files=files).status_code == 403
    response = as_script(c, "POST", UPLOAD, writer, files=files)
    assert response.status_code == 200 and response.json()["outcomes"][0]["status"] == "added"


def test_missing_things_are_404(client: TestClient):
    [outcome] = upload(client, ("walk.gpx", gpx_activity()))
    manual = client.post("/api/v1/activities", json={"type": "yoga", "date": "2026-05-01"}).json()
    assert client.get(f"/api/v1/activities/{manual['id']}/stream").status_code == 404
    assert client.get(f"/api/v1/activities/{manual['id']}/laps").json() == []
    other = "00000000-0000-0000-0000-000000000000"
    assert client.get(f"/api/v1/activity-files/{other}").status_code == 404
    assert client.get(f"/api/v1/activities/{outcome['activity_id']}/laps").json() == []


# --- The import folder -----------------------------------------------------------------------


def _settle(path: Path) -> None:
    """Make a file look like it finished copying a while ago."""
    old = time.time() - 120
    os.utime(path, (old, old))


def test_the_import_folder_imports_and_tidies_up(client: TestClient, settings: Settings):
    folder = settings.import_dir
    folder.mkdir(parents=True)
    (folder / "run.fit").write_bytes(fit_activity())
    (folder / "broken.gpx").write_bytes(b"<gpx")
    # Still being copied in, so left alone for now.
    (folder / "copying.tcx").write_bytes(tcx_activity(start=START + dt.timedelta(days=1)))
    for name in ("run.fit", "broken.gpx"):
        _settle(folder / name)

    factory = client.app.state.session_factory
    outcomes = scan_import_folder(settings, factory)
    assert sorted(o.status for o in outcomes) == ["added", "failed"]
    assert (folder / "imported" / "run.fit").exists()
    assert (folder / "failed" / "broken.gpx").exists()
    assert "isn't valid XML" in (folder / "failed" / "broken.gpx.txt").read_text()
    assert (folder / "copying.tcx").exists() and (folder / "README.txt").exists()
    assert len(client.get("/api/v1/activities").json()) == 1

    _settle(folder / "copying.tcx")
    (folder / "run.fit").write_bytes(fit_activity())
    _settle(folder / "run.fit")
    outcomes = scan_import_folder(settings, factory)
    assert sorted(o.status for o in outcomes) == ["added", "duplicate"]
    # A second run.fit doesn't overwrite the first in imported/.
    assert len(list((folder / "imported").iterdir())) == 3


def test_best_efforts_rank_runs_and_make_records(client: TestClient):
    slow = upload(client, ("slow.fit", fit_activity(speed=3.0)))[0]["activity_id"]
    fast_start = START + dt.timedelta(days=1)
    fast = upload(client, ("fast.fit", fit_activity(speed=3.5, start=fast_start, serial=7)))
    fast_id = fast[0]["activity_id"]
    walk_start = START + dt.timedelta(days=2)
    upload(client, ("walk.fit", fit_activity(speed=1.5, start=walk_start, sport="walking")))

    efforts = client.get(f"/api/v1/activities/{fast_id}/best-efforts").json()
    assert [e["label"] for e in efforts] == ["400 m", "1 km", "1 mile", "5 km"]
    one_k = next(e for e in efforts if e["label"] == "1 km")
    assert one_k["seconds"] == pytest.approx(1000 / 3.5, abs=0.2) and one_k["rank"] == 1
    slower = client.get(f"/api/v1/activities/{slow}/best-efforts").json()
    assert {e["rank"] for e in slower} == {2}

    records = {r["label"]: r for r in client.get("/api/v1/records").json()}
    assert list(records) == ["400 m", "1 km", "1 mile", "5 km"]
    assert [e["activity_id"] for e in records["5 km"]["efforts"]] == [fast_id, slow]

    # A run deleted takes its efforts with it.
    client.delete(f"/api/v1/activities/{fast_id}")
    records = client.get("/api/v1/records").json()
    assert [e["activity_id"] for e in records[0]["efforts"]] == [slow]


def test_the_weekly_report_lists_new_records(client: TestClient):
    upload(client, ("slow.fit", fit_activity(speed=3.0, start=START - dt.timedelta(days=7))))
    upload(client, ("fast.fit", fit_activity(speed=3.4, serial=9)))
    report = client.get("/api/v1/insights/week", params={"start": "2026-05-02"}).json()
    assert [r["label"] for r in report["records"]] == ["400 m", "1 km", "1 mile", "5 km"]
    earlier = client.get("/api/v1/insights/week", params={"start": "2026-04-25"}).json()
    assert earlier["records"] == []  # beaten since


def test_a_run_with_rising_heart_rate_shows_decoupling(client: TestClient):
    [outcome] = upload(client, ("run.fit", fit_activity()))  # steady pace, heart rate 130 to 150
    analysis = client.get(f"/api/v1/insights/activities/{outcome['activity_id']}").json()
    assert 5 < analysis["decoupling_pct"] < 9
    assert analysis["efficiency"] == pytest.approx((5400 / 30) / 140, abs=0.01)
    manual = client.post("/api/v1/activities", json={"type": "yoga", "date": "2026-05-01"}).json()
    empty = client.get(f"/api/v1/insights/activities/{manual['id']}").json()
    assert empty == {"efficiency": None, "decoupling_pct": None}


def test_the_devices_training_effect_is_kept_and_goes_with_the_recording(client: TestClient):
    logged = client.post(
        "/api/v1/activities", json={"type": "run", "date": "2026-05-02", "extra": {}}
    ).json()
    [outcome] = upload(client, ("run.fit", fit_activity(training_effect=(3.2, 1.1))))
    run = activity(client, outcome["activity_id"])
    assert run["id"] == logged["id"]
    assert run["extra"]["aerobic_effect"] == 3.2 and run["extra"]["anaerobic_effect"] == 1.1
    [file] = client.get(f"/api/v1/activities/{run['id']}/files").json()
    separated = client.post(f"/api/v1/activity-files/{file['id']}/separate").json()
    assert separated["original"]["extra"] == {}
    assert separated["separated"]["extra"]["aerobic_effect"] == 3.2


def test_time_in_zones_per_week_from_recorded_runs(client: TestClient):
    upload(client, ("run.fit", fit_activity()))  # heart rate 130 to 150 for 30 minutes
    params = {"start": "2026-04-20", "end": "2026-05-03"}
    without = client.get("/api/v1/insights/running", params=params).json()
    assert without["max_hr"] is None and without["zones"] == []
    client.patch("/api/v1/profile", json={"max_hr": 200})  # zones 2 and 3 split at 140
    result = client.get("/api/v1/insights/running", params=params).json()
    assert result["max_hr"] == {"bpm": 200, "estimated": False}
    week = next(w for w in result["zones"] if w["week_start"] == "2026-04-27")
    assert week["easy_s"] == pytest.approx(900, abs=60)
    assert week["moderate_s"] == pytest.approx(900, abs=60)
    assert week["hard_s"] == 0


def test_a_lean_backup_leaves_out_samples_that_the_files_bring_back(client: TestClient):
    import sqlite3
    import uuid

    from sqlalchemy import update

    from openvitae.backup import create_backup
    from openvitae.models import ActivityStream

    c = client
    [outcome] = upload(c, ("run.fit", fit_activity(seconds=600)))
    activity_id = uuid.UUID(outcome["activity_id"])
    state = c.app.state
    settings = state.settings
    with state.session_factory() as db:
        samples = db.get(ActivityStream, activity_id).data

    def kept(backup: Path) -> list[int]:
        with sqlite3.connect(backup) as db:
            return [n for (n,) in db.execute("SELECT length(data) FROM activity_streams")]

    lean = create_backup(settings.db_path, settings.backups_dir, "nightly", lean=True)
    full = create_backup(settings.db_path, settings.backups_dir, "manual")
    assert kept(lean) == [0] and kept(full) == [len(samples)]
    assert lean.stat().st_size < full.stat().st_size

    # Restored from the lean one: until the samples are rebuilt, there are none to show...
    with state.session_factory() as db:
        db.execute(update(ActivityStream).values(data=b""))
        db.commit()
        assert recordings.missing_samples(db)
    stream = c.get(f"/api/v1/activities/{activity_id}/stream")
    assert stream.status_code == 200
    # ...then the original file brings them back as they were.
    assert recordings.rebuild_samples(settings.files_dir, state.session_factory) == 1
    with state.session_factory() as db:
        assert db.get(ActivityStream, activity_id).data == samples
        assert not recordings.missing_samples(db)


def test_a_plan_linked_by_hand_keeps_the_activity_its_recording_merges_into(
    client: TestClient,
):
    day = START.date()
    [planned] = client.post(
        "/api/v1/planned-workouts",
        json=[{"date": (day - dt.timedelta(days=1)).isoformat(), "type": "run"}],
    ).json()
    run = client.post(
        "/api/v1/activities",
        json={"type": "run", "date": day.isoformat(), "distance_m": 5300, "rpe": 5},
    ).json()
    client.patch(f"/api/v1/planned-workouts/{planned['id']}", json={"activity_id": run["id"]})

    [outcome] = upload(client, ("run.fit", fit_activity()))
    assert (outcome["status"], outcome["activity_id"]) == ("merged", run["id"])
    [after] = client.get(
        "/api/v1/planned-workouts", params={"start": planned["date"], "end": planned["date"]}
    ).json()
    assert after["activity"]["id"] == run["id"]
