import uuid

import pytest
from fastapi.testclient import TestClient

from openvitae.analysis import (
    average_hr_load,
    best_efforts,
    decoupling,
    efficiency,
    estimated_1rm,
    estimated_max_hr,
    ewma,
    heart_rate_load,
    histogram_zone_seconds,
    hr_histogram,
    normal_range,
    riegel,
    zone_seconds,
)

from .test_strength import UPPER_A, exercises, log_workout, make_template, sets_from


def test_epley_estimate():
    assert estimated_1rm(100, 1) == 100  # a single is its own max
    assert estimated_1rm(100, 10) == pytest.approx(133.33, abs=0.01)
    assert estimated_1rm(100, 13) is None  # too many reps for a fair guess
    assert estimated_1rm(0, 5) is None


def test_progress_summarises_each_workout_and_finds_records(owner_client: TestClient):
    c = owner_client
    template = make_template(c, "Upper A", UPPER_A)
    bench, _, hang = (item["exercise"]["id"] for item in template["items"])
    log_workout(c, template, sets_from(template), date="2026-09-28")
    heavier = {"0": {"reps": 8, "load_kg": 22.68}, "2": {"duration_s": 42}}
    log_workout(c, template, sets_from(template, **heavier), date="2026-10-05")

    progress = c.get(f"/api/v1/exercises/{bench}/progress").json()
    first, second = progress["sessions"]
    assert (first["date"], first["top_load_kg"], first["top_reps"], first["top_unit"]) == (
        "2026-09-28",
        20.41,
        10,
        "lb",
    )
    assert first["e1rm_kg"] == pytest.approx(20.41 * (1 + 10 / 30))
    # A pair of dumbbells: both count toward the volume.
    assert first["volume_kg"] == pytest.approx(10 * 20.41 * 2)
    assert second["e1rm_kg"] == pytest.approx(22.68 * (1 + 8 / 30))
    heaviest = progress["heaviest"]
    assert (heaviest["value"], heaviest["reps"], heaviest["date"]) == (22.68, 8, "2026-10-05")
    assert progress["best_e1rm"]["date"] == "2026-10-05"
    assert progress["longest_hold"] is None

    held = c.get(f"/api/v1/exercises/{hang}/progress").json()
    assert [s["max_duration_s"] for s in held["sessions"]] == [30, 42]
    assert held["longest_hold"]["value"] == 42
    assert held["best_e1rm"] is None and held["heaviest"] is None


def test_progress_needs_an_exercise_of_your_own(owner_client: TestClient):
    plank = exercises(owner_client)["Plank"]["id"]
    empty = owner_client.get(f"/api/v1/exercises/{plank}/progress").json()
    assert empty["sessions"] == [] and empty["most_reps"] is None
    assert empty["exercise"]["name"] == "Plank"
    unknown = owner_client.get(f"/api/v1/exercises/{uuid.uuid4()}/progress")
    assert unknown.status_code == 404


def test_ewma_follows_daily_load():
    assert ewma([], 7) == []
    steady = ewma([100] * 40, 7)
    assert steady[0] == 100 and steady[-1] == pytest.approx(100)
    rising = ewma([0] * 10 + [70] * 7, 7)
    assert rising[9] == 0 and 40 < rising[-1] < 70  # catching up, a week later


def test_normal_range_needs_enough_readings():
    assert normal_range([50] * 13) is None
    low, high = normal_range([48, 52] * 10)
    assert low == pytest.approx(50 - 2.0520, abs=1e-3) and high == pytest.approx(
        50 + 2.0520, abs=1e-3
    )


def test_best_efforts_find_the_fastest_stretch():
    # 3 m/s, except 4 m/s from minute 10 to minute 15.
    times, distances, covered = [], [], 0
    for second in range(1201):
        times.append(second)
        distances.append(covered)
        covered += 4 if 600 <= second < 900 else 3
    found = best_efforts(times, distances, [400, 1000, 5000])
    assert found[400] == (100, 600)  # inside the fast stretch
    assert found[1000][0] == 250  # all of it at 4 m/s
    assert 5000 not in found  # the run is shorter than that
    # Time stopped counts, so a minute's pause in the fast part pushes the best kilometre
    # after it: 800 m at 4 m/s, then 200 m at 3 m/s.
    paused_times = [t if t < 700 else t + 60 for t in times]
    assert best_efforts(paused_times, distances, [1000])[1000] == (266.8, 760.2)


def test_riegel_efficiency_and_decoupling():
    assert riegel(1200, 5000, 10_000) == pytest.approx(1200 * 2**1.06)
    assert efficiency(10_000, 3000, 150) == pytest.approx(200 / 150)
    assert efficiency(0, 3000, 150) is None
    times = list(range(0, 3601, 10))
    steady = [t * 3 for t in times]
    # Same pace, heart rate drifting up 10% in the second half: about 9% decoupling.
    drifting = [140 if t <= 1800 else 154 for t in times]
    assert decoupling(times, steady, drifting) == pytest.approx(100 * (1 - 140 / 154), abs=0.5)
    assert decoupling(times, steady, [140] * len(times)) == pytest.approx(0, abs=0.1)
    assert decoupling(times[:5], steady[:5], [140] * 5) is None


def test_zone_seconds_and_estimated_max():
    times = [0, 60, 120, 180, 240]
    heart = [90, 130, 150, 175, 175]
    # Each sample counts for the 30 s cap; 90 bpm is below zone 1 for a max of 190.
    assert zone_seconds(times, heart, 190) == [0, 30, 30, 0, 30]
    assert estimated_max_hr(39) == 181


def test_time_at_each_heart_rate_gives_the_same_zones_and_a_load():
    times = [0, 1, 2, 3, 63, 64, 65]
    heart = [96, 120, 120, None, 141, 181, 181]
    seconds = hr_histogram(times, heart)
    assert seconds == {96: 1.0, 120: 2.0, 141: 1.0, 181: 1.0}  # a long gap counts as a pause
    for max_hr in (182, 196):
        assert histogram_zone_seconds(seconds, max_hr) == zone_seconds(times, heart, max_hr)
    # Effort for each zone, from below zone 1 (1) to zone 5 (9): an hour in zone 2 is 180.
    assert heart_rate_load({125: 3600}, 196) == 180
    assert heart_rate_load(seconds, 196) == (1 * 1 + 3 * 2 + 5 * 1 + 9 * 1) / 60
    assert average_hr_load(149, 60, 196) == 5 * 60
