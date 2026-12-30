"""Garmin Connect, against a fake Garmin: no request leaves the test."""

import datetime as dt
import io
import zipfile
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient

from openvitae.services import garmin_sync
from openvitae.services.garmin import LoginRefused, SignedOut, SlowDown, has_tokens

from .recordings import fit_activity
from .test_tokens import as_script, make_token, without_session

BASE = "/api/v1/connections/garmin"
NOW = dt.datetime.now(dt.UTC).replace(microsecond=0)
TODAY = NOW.date()


def gmt(moment: dt.datetime) -> str:
    return moment.strftime("%Y-%m-%d %H:%M:%S")


def zipped_fit(start: dt.datetime, serial: int) -> bytes:
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w") as archive:
        archive.writestr(
            f"{serial}_ACTIVITY.fit", fit_activity(start=start, serial=serial, utc_offset_hours=0)
        )
    return buffer.getvalue()


class FakeGarmin:
    """What Garmin would answer: activities newest first, files, and daily numbers."""

    account_name = "Test Runner"

    def __init__(self) -> None:
        self.items: list[dict[str, Any]] = []
        self.files: dict[int, bytes] = {}
        self.days: dict[dt.date, dict[str, Any]] = {}
        self.downloads: list[int] = []
        self.gear: dict[int, list[dict[str, Any]]] = {}
        self.fail: Exception | None = None
        self.status: dict[str, Any] | None = None
        self.status_asked = 0
        self.predictions: Any = None

    def add_run(self, activity_id: int, start: dt.datetime, name: str = "Lakeside Running"):
        self.items.append(
            {
                "activityId": activity_id,
                "activityName": name,
                "startTimeGMT": gmt(start),
                "startTimeLocal": gmt(start),
                "activityType": {"typeKey": "running"},
                "manualActivity": False,
                "activityTrainingLoad": 112.4,
                "aerobicTrainingEffect": 2.9,
            }
        )
        self.files[activity_id] = zipped_fit(start, serial=activity_id)
        self.items.sort(key=lambda item: item["startTimeGMT"], reverse=True)

    def add_typed_in(self, activity_id: int, start: dt.datetime) -> None:
        """An activity entered on Garmin's website: a summary and no file."""
        self.items.append(
            {
                "activityId": activity_id,
                "activityName": "Gym",
                "startTimeGMT": gmt(start),
                "startTimeLocal": gmt(start),
                "activityType": {"typeKey": "strength_training"},
                "manualActivity": True,
                "duration": 2700.0,
                "calories": 310.0,
            }
        )
        self.items.sort(key=lambda item: item["startTimeGMT"], reverse=True)

    def add_day(self, day: dt.date, resting: int = 52, sleep_hours: float = 7.5) -> None:
        self.days[day] = {
            "summary": {
                "restingHeartRate": resting,
                "totalSteps": 9120,
                "totalKilocalories": 2836.0,
                "averageStressLevel": -1,  # Garmin's "not enough data"
                "bodyBatteryHighestValue": 84,
            },
            "sleep": {
                "dailySleepDTO": {
                    "sleepTimeSeconds": int(sleep_hours * 3600),
                    "sleepScores": {"overall": {"value": 81}},
                }
            },
            "hrv": {"hrvSummary": {"lastNightAvg": 47}},
            "readiness": [
                {"score": 40, "inputContext": "UPDATE_REALTIME_VARIABLES"},
                {"score": 72, "inputContext": "AFTER_WAKEUP_RESET"},
            ],
            "max": [{"generic": {"vo2MaxPreciseValue": 51.3, "vo2MaxValue": 51}}],
        }

    def _check(self) -> None:
        if self.fail is not None:
            raise self.fail

    def activities(self, start: int, limit: int) -> list[dict[str, Any]]:
        self._check()
        return self.items[start : start + limit]

    def activities_between(self, first: dt.date, last: dt.date) -> list[dict[str, Any]]:
        self._check()
        return [
            i for i in self.items if first.isoformat() <= i["startTimeGMT"][:10] <= last.isoformat()
        ]

    def original_file(self, activity_id: int) -> bytes:
        self._check()
        self.downloads.append(activity_id)
        return self.files[activity_id]

    def activity_gear(self, activity_id: int) -> list[dict[str, Any]]:
        return self.gear.get(activity_id, [])

    def daily_summary(self, day: dt.date) -> dict[str, Any]:
        return self.days.get(day, {}).get("summary", {})

    def sleep(self, day: dt.date) -> dict[str, Any]:
        return self.days.get(day, {}).get("sleep", {})

    def hrv(self, day: dt.date) -> dict[str, Any] | None:
        return self.days.get(day, {}).get("hrv")

    def training_readiness(self, day: dt.date) -> list[dict[str, Any]]:
        return self.days.get(day, {}).get("readiness", [])

    def max_metrics(self, day: dt.date) -> Any:
        return self.days.get(day, {}).get("max")

    def training_status(self, day: dt.date) -> dict[str, Any] | None:
        self.status_asked += 1
        return self.status

    def race_predictions(self) -> Any:
        return self.predictions


class FakeLogins:
    """Garmin's sign-in: emails starting with "mfa" are asked for a code (123456)."""

    def __init__(self) -> None:
        self.waiting: set = set()
        self.passwords: list[str] = []

    def _save(self, directory: Path) -> None:
        directory.mkdir(parents=True, exist_ok=True)
        (directory / "garmin_tokens.json").write_text("{}")

    def start(self, user_id, email: str, password: str, directory: Path) -> str:
        self.passwords.append(password)
        if password == "wrong":
            raise LoginRefused("Garmin Connect didn't accept that email and password")
        if email.startswith("mfa"):
            self.waiting.add(user_id)
            return "needs_code"
        self._save(directory)
        return "connected"

    def finish(self, user_id, code: str, directory: Path) -> None:
        if user_id not in self.waiting:
            raise LoginRefused("The sign-in timed out; start again")
        if code != "123456":
            raise LoginRefused("Garmin Connect didn't accept that code")
        self.waiting.discard(user_id)
        self._save(directory)

    def waiting_for_code(self, user_id) -> bool:
        return user_id in self.waiting

    def cancel(self, user_id) -> None:
        self.waiting.discard(user_id)


@pytest.fixture
def fake() -> FakeGarmin:
    return FakeGarmin()


@pytest.fixture
def client(owner_client: TestClient, fake: FakeGarmin) -> TestClient:
    owner_client.patch("/api/v1/profile", json={"timezone": "UTC"})
    state = owner_client.app.state

    def opener(directory: Path, delay_s: float) -> FakeGarmin:
        if not has_tokens(directory):
            raise SignedOut("Not signed in to Garmin Connect")
        return fake

    state.garmin_logins = FakeLogins()
    state.garmin_opener = opener
    state.run_background = lambda task: task()  # syncs finish before the response
    return owner_client


def link(client: TestClient) -> dict:
    response = client.post(f"{BASE}/login", json={"email": "me@example.com", "password": "pw"})
    assert response.status_code == 200, response.text
    return response.json()


def sync(client: TestClient) -> dict:
    response = client.post(f"{BASE}/sync")
    assert response.status_code == 202, response.text
    return client.get(BASE).json()


def readings(client: TestClient, metric: str) -> dict[str, float]:
    series = client.get("/api/v1/measurements/series", params={"metric": metric}).json()
    return {point["date"]: point["value"] for point in series["points"]}


def test_linking_fetches_recent_activities_and_daily_numbers(client: TestClient, fake):
    fake.add_run(901, NOW - dt.timedelta(days=3, hours=2))
    fake.add_typed_in(902, NOW - dt.timedelta(days=5))
    fake.add_run(903, NOW - dt.timedelta(days=60))  # before the first 30 days
    for days_ago in range(3):
        fake.add_day(TODAY - dt.timedelta(days=days_ago), resting=50 + days_ago)

    assert client.get(BASE).json()["state"] == "not_connected"
    status = link(client)
    assert status["state"] == "connected" and status["account_name"] == "Test Runner"
    assert status["last_sync_at"] and status["last_error"] is None
    assert status["activities_fetched"] == 2
    assert fake.downloads == [901]

    activities = {a["title"]: a for a in client.get("/api/v1/activities").json()}
    run = activities["Lakeside Running"]
    assert run["source"] == "file" and run["has_stream"] and run["type"] == "run"
    assert run["extra"]["training_load"] == 112.4 and run["extra"]["aerobic_effect"] == 2.9
    [file] = client.get(f"/api/v1/activities/{run['id']}/files").json()
    assert file["origin"] == "garmin"
    gym = activities["Gym"]
    assert gym["source"] == "garmin" and gym["type"] == "strength" and gym["duration_s"] == 2700

    today = TODAY.isoformat()
    assert readings(client, "resting_hr")[today] == 50
    assert readings(client, "sleep_duration")[today] == 7.5
    assert readings(client, "sleep_score")[today] == 81
    assert readings(client, "hrv")[today] == 47
    assert readings(client, "training_readiness")[today] == 72  # the morning score
    assert readings(client, "vo2max")[today] == 51.3
    assert readings(client, "body_battery")[today] == 84
    assert readings(client, "steps")[today] == 9120
    assert readings(client, "energy_out")[today] == 2836
    assert readings(client, "stress") == {}  # "not enough data" isn't a reading


def test_a_second_sync_only_fetches_whats_new(client: TestClient, fake):
    fake.add_run(901, NOW - dt.timedelta(days=2))
    link(client)
    fake.add_run(904, NOW - dt.timedelta(hours=3), name="Evening Running")
    status = sync(client)
    assert fake.downloads == [901, 904]
    assert status["activities_fetched"] == 2
    sync(client)
    assert fake.downloads == [901, 904]


def test_deleted_activities_stay_deleted(client: TestClient, fake):
    fake.add_run(901, NOW - dt.timedelta(days=2))
    link(client)
    [run] = client.get("/api/v1/activities").json()
    client.delete(f"/api/v1/activities/{run['id']}")
    client.patch(BASE, json={"history_from": (TODAY - dt.timedelta(days=40)).isoformat()})
    sync(client)
    assert client.get("/api/v1/activities").json() == []


def test_a_run_that_reaches_garmin_late_is_still_fetched(client: TestClient, fake):
    fake.add_run(901, NOW - dt.timedelta(hours=6))
    link(client)
    # A watch synced yesterday's run only now, after today's was fetched.
    fake.add_run(902, NOW - dt.timedelta(days=1))
    sync(client)
    assert len(client.get("/api/v1/activities").json()) == 2
    sync(client)  # and only once
    assert len(client.get("/api/v1/activities").json()) == 2


def test_a_synced_run_completes_the_one_logged_by_hand(client: TestClient, fake):
    # Mid-morning: the recordings are in the Alps, a day ahead of UTC in the last hours of it.
    start = (NOW - dt.timedelta(days=1)).replace(hour=10)
    logged = client.post(
        "/api/v1/activities",
        json={
            "type": "run",
            "date": start.date().isoformat(),
            "distance_m": 5300,
            "rpe": 5,
            "notes": "Easy one",
            "extra": {},
        },
    ).json()
    fake.add_run(901, start)
    link(client)
    [run] = client.get("/api/v1/activities").json()
    assert run["id"] == logged["id"]
    assert (run["distance_m"], run["rpe"], run["notes"]) == (5400, 5, "Easy one")
    assert run["title"] == "Lakeside Running"


def test_your_own_readings_win_over_the_watch(client: TestClient, fake):
    fake.add_day(TODAY, resting=55)
    client.post(
        "/api/v1/measurements",
        json=[{"metric": "resting_hr", "value": 49, "date": TODAY.isoformat()}],
    )
    link(client)
    assert readings(client, "resting_hr") == {TODAY.isoformat(): 49}
    assert readings(client, "hrv") == {TODAY.isoformat(): 47}


def test_signing_in_with_a_code(client: TestClient):
    response = client.post(f"{BASE}/login", json={"email": "mfa@example.com", "password": "pw"})
    assert response.json()["state"] == "waiting_for_code"
    assert client.get(BASE).json()["state"] == "waiting_for_code"
    wrong = client.post(f"{BASE}/code", json={"code": "000000"})
    assert wrong.status_code == 400 and "code" in wrong.json()["detail"]
    right = client.post(f"{BASE}/code", json={"code": "123456"})
    assert right.status_code == 200 and right.json()["state"] == "connected"


def test_a_wrong_password_is_reported(client: TestClient):
    response = client.post(f"{BASE}/login", json={"email": "me@example.com", "password": "wrong"})
    assert response.status_code == 400
    assert "email and password" in response.json()["detail"]
    assert client.get(BASE).json()["state"] == "not_connected"


def test_garmin_signing_out_is_shown_and_fixed_by_signing_in(client: TestClient, fake, settings):
    link(client)
    fake.fail = SignedOut("Garmin Connect no longer accepts the saved sign-in; sign in again")
    fake.add_run(901, NOW - dt.timedelta(hours=1))
    status = sync(client)
    assert status["state"] == "signed_out" and "sign in again" in status["last_error"]
    assert client.post(f"{BASE}/sync").status_code == 409
    fake.fail = None
    status = link(client)
    assert status["state"] == "connected" and status["last_error"] is None
    assert fake.downloads == [901]


def test_slowing_down_pauses_syncs(client: TestClient, fake):
    link(client)
    fake.fail = SlowDown("Garmin Connect asked for fewer requests; trying again later")
    status = sync(client)
    assert status["paused_until"] and "fewer requests" in status["last_error"]
    # The scheduled sync leaves it alone until the pause is over...
    fake.fail = None
    fake.add_run(901, NOW - dt.timedelta(hours=1))
    state = client.app.state
    garmin_sync.run_sync(state.settings, state.session_factory, opener=state.garmin_opener)
    assert fake.downloads == []
    # ...but asking for a sync tries again.
    status = sync(client)
    assert fake.downloads == [901] and status["paused_until"] is None


def test_history_is_fetched_a_batch_at_a_time(client: TestClient, fake, monkeypatch):
    monkeypatch.setattr(garmin_sync, "ACTIVITIES_PER_RUN", 2)
    for n in range(5):
        fake.add_run(800 + n, NOW - dt.timedelta(days=40 + n * 7))  # 40 to 68 days ago
    old_day = TODAY - dt.timedelta(days=45)
    fake.add_day(old_day, resting=58)
    link(client)
    assert fake.downloads == []  # all older than the first 30 days

    start = TODAY - dt.timedelta(days=70)
    client.patch(BASE, json={"history_from": start.isoformat()})
    for _ in range(6):
        status = sync(client)
    assert sorted(fake.downloads) == [800, 801, 802, 803, 804]
    assert status["activities_history_to"] == start.isoformat()
    assert readings(client, "resting_hr") == {old_day.isoformat(): 58}
    assert status["wellness_history_to"] <= old_day.isoformat()


def test_switching_off_daily_numbers(client: TestClient, fake):
    fake.add_day(TODAY)
    link(client)
    assert client.patch(BASE, json={"sync_wellness": False}).json()["sync_wellness"] is False
    client.delete(f"/api/v1/measurements/{_first_reading_id(client)}")
    sync(client)
    assert readings(client, "steps") == {}


def _first_reading_id(client: TestClient) -> str:
    series = client.get("/api/v1/measurements/series", params={"metric": "steps"}).json()
    return series["points"][0]["id"]


def test_unlinking_forgets_the_sign_in_and_keeps_the_data(client: TestClient, fake, settings):
    fake.add_run(901, NOW - dt.timedelta(days=1))
    link(client)
    tokens = settings.secrets_dir / "garmin"
    assert any(tokens.rglob("garmin_tokens.json"))
    assert client.delete(BASE).status_code == 204
    assert not any(tokens.rglob("garmin_tokens.json"))
    assert client.get(BASE).json()["state"] == "not_connected"
    assert len(client.get("/api/v1/activities").json()) == 1


def test_only_a_browser_session_can_link_garmin(client: TestClient):
    token = make_token(client, name="Script", scope="write")["token"]
    c = without_session(client)
    body = {"email": "me@example.com", "password": "pw"}
    assert as_script(c, "POST", f"{BASE}/login", token, json=body).status_code == 403
    assert as_script(c, "GET", BASE, token).status_code == 200


def test_history_must_be_in_the_past(client: TestClient):
    link(client)
    tomorrow = (TODAY + dt.timedelta(days=2)).isoformat()
    assert client.patch(BASE, json={"history_from": tomorrow}).status_code == 422


def test_shoes_picked_in_garmin_connect_are_used(client: TestClient, fake):
    daily = client.post(
        "/api/v1/gear", json={"name": "Daily trainers", "default_for": ["run"]}
    ).json()
    racers = client.post("/api/v1/gear", json={"name": "Road racers", "aliases": ["RR 2"]}).json()
    fake.add_run(901, NOW - dt.timedelta(days=2))
    fake.gear[901] = [{"displayName": "rr 2", "gearTypeName": "Shoes"}]
    fake.add_run(902, NOW - dt.timedelta(days=1), name="Second Running")
    fake.gear[902] = [{"displayName": "Shoes we don't know", "gearTypeName": "Shoes"}]
    link(client)
    gear = {a["title"]: a["gear_id"] for a in client.get("/api/v1/activities").json()}
    assert gear == {"Lakeside Running": racers["id"], "Second Running": daily["id"]}


def test_your_own_reading_replaces_the_watchs_after_it_too(client, fake):
    def sources() -> list[tuple[float, str]]:
        found = client.get("/api/v1/measurements", params={"metric": "resting_hr"}).json()
        return [(m["value"], m["source"]) for m in found if m["date"] == TODAY.isoformat()]

    fake.add_day(TODAY, resting=55)
    link(client)
    assert sources() == [(55, "garmin")]
    client.post(
        "/api/v1/measurements",
        json=[{"metric": "resting_hr", "value": 49, "date": TODAY.isoformat()}],
    )
    assert sources() == [(49, "manual")]
    sync(client)  # and the watch's doesn't come back
    assert sources() == [(49, "manual")]
    assert readings(client, "resting_hr")[TODAY.isoformat()] == 49


def test_training_status_and_race_predictions_once_a_day(client: TestClient, fake):
    assert client.get("/api/v1/insights/garmin").json()["predictions"] == []
    fake.status = {
        "mostRecentTrainingStatus": {
            "latestTrainingStatusData": {
                "111": {"trainingStatus": 3, "primaryTrainingDevice": False},
                "222": {
                    "trainingStatus": 4,
                    "trainingStatusFeedbackPhrase": "PRODUCTIVE_6",
                    "primaryTrainingDevice": True,
                },
            }
        }
    }
    fake.predictions = {
        "calendarDate": TODAY.isoformat(),
        "time5K": 1265,
        "time10K": 2650,
        "timeHalfMarathon": 5900,
        "timeMarathon": 12500,
    }
    link(client)
    garmin = client.get("/api/v1/insights/garmin").json()
    assert garmin["training_status"] == "productive"
    assert garmin["training_status_on"] == TODAY.isoformat()
    assert [(p["name"], p["seconds"]) for p in garmin["predictions"]] == [
        ("5 km", 1265),
        ("10 km", 2650),
        ("Half marathon", 5900),
        ("Marathon", 12500),
    ]
    # Asked once a day, found or not.
    sync(client)
    assert fake.status_asked == 1


@pytest.mark.parametrize(
    ("entry", "status"),
    [
        ({"trainingStatus": 2}, "recovery"),
        ({"trainingStatusFeedbackPhrase": "STRAINED_1"}, "strained"),
        ({"trainingStatusFeedbackPhrase": "NO_STATUS", "trainingStatus": 0}, None),
    ],
)
def test_reading_the_training_status(entry, status):
    data = {"mostRecentTrainingStatus": {"latestTrainingStatusData": {"1": entry}}}
    assert garmin_sync.training_status(data) == status


def test_leaving_out_what_isnt_wanted(client: TestClient, fake):
    fake.add_day(TODAY)
    fake.status = {
        "mostRecentTrainingStatus": {"latestTrainingStatusData": {"1": {"trainingStatus": 4}}}
    }
    status = link(client)
    assert status["left_out"] == [] and status["fetched"]["steps"] == 1
    assert status["fetched"]["training_status"] == 1

    # Nothing can be removed while it's still brought in: the next sync would fetch it again.
    assert client.delete(f"{BASE}/fetched/steps").status_code == 409

    status = client.patch(BASE, json={"left_out": ["training_status", "steps", "hrv"]}).json()
    assert status["left_out"] == ["hrv", "steps", "training_status"]  # in a fixed order
    # Kept until removed, but a left-out training status isn't shown.
    assert readings(client, "steps") == {TODAY.isoformat(): 9120}
    assert client.get("/api/v1/insights/garmin").json()["training_status"] is None

    status = client.delete(f"{BASE}/fetched/steps").json()
    assert "steps" not in status["fetched"] and status["fetched"]["resting_hr"] == 1
    assert readings(client, "steps") == {}
    assert (
        client.delete(f"{BASE}/fetched/training_status").json()["fetched"].get("training_status")
        is None
    )

    # Readings typed in yourself stay.
    response = client.post(
        "/api/v1/measurements",
        json=[{"metric": "hrv", "value": 60, "date": (TODAY - dt.timedelta(days=40)).isoformat()}],
    )
    assert response.status_code == 201, response.text
    client.delete(f"{BASE}/fetched/hrv")
    assert readings(client, "hrv") == {(TODAY - dt.timedelta(days=40)).isoformat(): 60}

    # And what's left out isn't brought back in.
    fake.add_day(TODAY, resting=49)
    sync(client)
    assert readings(client, "steps") == {}
    assert readings(client, "resting_hr")[TODAY.isoformat()] == 49

    assert client.patch(BASE, json={"left_out": ["nonsense"]}).status_code == 422
    assert client.delete(f"{BASE}/fetched/nonsense").status_code == 422


def test_left_out_numbers_are_not_asked_for():
    class Counting(FakeGarmin):
        def __init__(self) -> None:
            super().__init__()
            self.asked: list[str] = []

        def sleep(self, day):
            self.asked.append("sleep")
            return super().sleep(day)

        def hrv(self, day):
            self.asked.append("hrv")
            return super().hrv(day)

    garmin = Counting()
    garmin.add_day(TODAY)
    values = garmin_sync.day_values(garmin, TODAY, ["sleep_duration", "sleep_score", "stress"])
    assert garmin.asked == ["hrv"]
    assert "sleep_duration" not in values and values["hrv"] == 47 and values["steps"] == 9120
