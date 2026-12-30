import datetime as dt

import pytest
from fastapi.testclient import TestClient

from openvitae.api.race_block import taper_days

# A Sunday.
RACE_DAY = dt.date(2027, 3, 28)


@pytest.fixture
def client(owner_client: TestClient) -> TestClient:
    owner_client.patch("/api/v1/profile", json={"timezone": "UTC", "week_start": "monday"})
    return owner_client


def log(
    client: TestClient, day: dt.date, type: str, minutes: float, km: float = 0, climb: float = 0
):
    body = {
        "type": type,
        "date": day.isoformat(),
        "duration_s": minutes * 60,
        "distance_m": km * 1000 or None,
        "elevation_gain_m": climb or None,
        "extra": {},
    }
    response = client.post("/api/v1/activities", json=body)
    assert response.status_code == 201, response.text


def test_the_block_is_switched_on_with_its_length(client: TestClient):
    body = {"name": "Mountain 50K", "date": RACE_DAY.isoformat(), "distance_m": 50_000}
    race = client.post("/api/v1/races", json=body).json()
    assert race["block_weeks"] is None
    race = client.patch(f"/api/v1/races/{race['id']}", json={"block_weeks": 10}).json()
    assert race["block_weeks"] == 10
    too_long = client.patch(f"/api/v1/races/{race['id']}", json={"block_weeks": 60})
    assert too_long.status_code == 422


def test_a_week_by_week_build_up(client: TestClient):
    body = {"name": "Hill half", "date": RACE_DAY.isoformat(), "distance_m": 21_097.5}
    race = client.post("/api/v1/races", json={**body, "block_weeks": 4}).json()
    week_one = dt.date(2027, 3, 1)  # the Monday three weeks before race week
    log(client, week_one + dt.timedelta(days=1), "run", 50, km=9)
    log(client, week_one + dt.timedelta(days=5), "trail_run", 150, km=24, climb=900)
    log(client, week_one + dt.timedelta(days=6), "trail_run", 95, km=15, climb=400)
    log(client, week_one + dt.timedelta(days=6), "hike", 60, km=4, climb=300)
    log(client, week_one + dt.timedelta(days=2), "strength", 45)  # not on your feet
    # The week before: Sunday's hour joins Monday's for a back-to-back across weeks.
    log(client, week_one - dt.timedelta(days=1), "run", 65, km=11)
    log(client, week_one, "run", 70, km=12)
    planned = {"date": (week_one + dt.timedelta(days=12)).isoformat(), "type": "run"}
    client.post("/api/v1/planned-workouts", json=[{**planned, "target_distance_m": 28_000}])

    with pytest.MonkeyPatch.context() as patch:
        patch.setattr(
            "openvitae.api.race_block._today", lambda db, user: week_one + dt.timedelta(days=7)
        )
        block = client.get(f"/api/v1/races/{race['id']}/block").json()

    assert block["start"] == week_one.isoformat()
    assert block["taper_days"] == 14 and block["taper_start"] == "2027-03-14"
    assert block["days_until"] == 20
    first, second = block["weeks"][:2]
    assert len(block["weeks"]) == 4
    assert first["long_run_m"] == 24_000 and first["long_run_s"] == 150 * 60
    assert first["time_on_feet_s"] == (70 + 50 + 150 + 95 + 60) * 60
    assert first["climb_m"] == 1600
    # Sunday into Monday, and Saturday into Sunday.
    assert first["back_to_backs"] == 2
    assert second["planned_long_run_m"] == 28_000 and second["long_run_m"] is None
    assert [week["taper"] for week in block["weeks"]] == [False, True, True, True]


@pytest.mark.parametrize(
    ("metres", "days"),
    [(5000, 7), (10_000, 7), (21_097.5, 14), (42_195, 21), (80_000, 21), (None, 14)],
)
def test_the_taper_grows_with_the_distance(metres, days):
    assert taper_days(metres) == days
