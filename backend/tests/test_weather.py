"""Weather lookups, against a fake Open-Meteo: no request leaves the test."""

import datetime as dt
import uuid
from typing import Any

import pytest
from fastapi.testclient import TestClient

from openvitae.services.weather import (
    ARCHIVE_URL,
    FORECAST_URL,
    WeatherUnavailable,
    look_up_weather,
    weather_at,
)

from .recordings import START, fit_activity, gpx_activity

UPLOAD = "/api/v1/activity-files"


class FakeOpenMeteo:
    """Answers like Open-Meteo for any place: a day of hourly values, warming by the hour."""

    def __init__(self) -> None:
        self.requests: list[tuple[str, dict[str, str]]] = []
        self.down = False
        self.refuse = False

    def __call__(self, url: str, params: dict[str, str]) -> dict[str, Any]:
        self.requests.append((url, params))
        if self.down:
            raise WeatherUnavailable("connection refused")
        if self.refuse:
            return {"error": True, "reason": "HTTP 400"}
        day = params["start_date"]
        hours = range(24)
        return {
            "hourly": {
                "time": [f"{day}T{h:02d}:00" for h in hours],
                "temperature_2m": [8.0 + h * 0.5 for h in hours],
                "apparent_temperature": [6.0 + h * 0.5 for h in hours],
                "relative_humidity_2m": [80 - h for h in hours],
                "precipitation": [0.2 if h == 7 else 0.0 for h in hours],
                "wind_speed_10m": [3.1 for _ in hours],
                "weather_code": [61 if h == 7 else 3 for h in hours],
            }
        }


@pytest.fixture
def meteo() -> FakeOpenMeteo:
    return FakeOpenMeteo()


@pytest.fixture
def client(owner_client: TestClient) -> TestClient:
    owner_client.patch("/api/v1/profile", json={"timezone": "UTC", "weather_lookup": True})
    return owner_client


def upload(client: TestClient, name: str, data: bytes) -> str:
    response = client.post(UPLOAD, files=[("files", (name, data))])
    assert response.status_code == 200, response.text
    return response.json()["outcomes"][0]["activity_id"]


def run(client: TestClient, meteo: FakeOpenMeteo) -> int:
    state = client.app.state
    return look_up_weather(state.settings, state.session_factory, get=meteo, delay_s=0)


def test_the_hour_nearest_the_start_is_used(meteo):
    weather = weather_at(45.8123, 6.9387, START + dt.timedelta(minutes=40), meteo)
    # 07:40 is nearest to 08:00.
    assert weather == {
        "temperature_c": 12,
        "feels_like_c": 10,
        "humidity_pct": 72,
        "precipitation_mm": 0.0,
        "wind_speed_ms": 3.1,
        "code": 3,
        "source": "open-meteo",
    }
    url, params = meteo.requests[0]
    # Only the area is sent, rounded to about 10 km.
    assert (params["latitude"], params["longitude"]) == ("45.8", "6.9")
    assert params["start_date"] == params["end_date"] == "2026-05-02"
    assert url == ARCHIVE_URL


def test_recent_days_come_from_the_forecast_service(meteo):
    now = dt.datetime(2026, 5, 4, 12, tzinfo=dt.UTC)
    weather_at(45.8, 6.9, START, meteo, now=now)
    assert meteo.requests[0][0] == FORECAST_URL


def test_activities_with_a_route_get_their_weather(client: TestClient, meteo):
    run_id = upload(client, "run.fit", fit_activity())
    by_hand = client.post(
        "/api/v1/activities", json={"type": "yoga", "date": "2026-05-02", "extra": {}}
    ).json()
    assert run(client, meteo) == 1
    activity = client.get(f"/api/v1/activities/{run_id}").json()
    assert activity["extra"]["weather"]["code"] == 61  # light rain at 07:00
    assert activity["temperature_c"] == 11.5 and activity["humidity_pct"] == 73
    assert "weather" not in client.get(f"/api/v1/activities/{by_hand['id']}").json()["extra"]
    # Looked up once.
    assert run(client, meteo) == 0 and len(meteo.requests) == 1


def test_what_you_entered_is_kept(client: TestClient, meteo):
    run_id = upload(client, "run.gpx", gpx_activity())
    client.patch(f"/api/v1/activities/{run_id}", json={"temperature_c": 4.0})
    run(client, meteo)
    activity = client.get(f"/api/v1/activities/{run_id}").json()
    assert activity["temperature_c"] == 4.0 and activity["humidity_pct"] == 73
    assert activity["extra"]["weather"]["temperature_c"] == 11.5


def test_nothing_is_sent_unless_switched_on(client: TestClient, meteo):
    client.patch("/api/v1/profile", json={"weather_lookup": False})
    upload(client, "run.fit", fit_activity())
    assert run(client, meteo) == 0 and meteo.requests == []


def test_outages_are_retried_and_refusals_are_not(client: TestClient, meteo):
    run_id = upload(client, "run.fit", fit_activity())
    meteo.down = True
    assert run(client, meteo) == 0
    assert "weather" not in client.get(f"/api/v1/activities/{run_id}").json()["extra"]
    meteo.down = False
    meteo.refuse = True
    assert run(client, meteo) == 1
    extra = client.get(f"/api/v1/activities/{run_id}").json()["extra"]
    assert extra["weather"] == {"unavailable": True}
    assert run(client, meteo) == 0


def test_samples_left_out_of_a_lean_backup_wait_for_their_rebuild(client: TestClient, meteo):
    from sqlalchemy import update

    from openvitae.models import ActivityStream
    from openvitae.services.recordings import rebuild_samples

    run_id = upload(client, "run.fit", fit_activity())
    state = client.app.state
    with state.session_factory() as db:  # as a lean backup restores it
        db.execute(update(ActivityStream).values(data=b"", hr_seconds=None))
        db.commit()
    assert run(client, meteo) == 0
    assert "weather" not in client.get(f"/api/v1/activities/{run_id}").json()["extra"]

    assert rebuild_samples(state.settings.files_dir, state.session_factory) == 1
    with state.session_factory() as db:
        assert db.get(ActivityStream, uuid.UUID(run_id)).hr_seconds is not None
    assert run(client, meteo) == 1
    assert client.get(f"/api/v1/activities/{run_id}").json()["extra"]["weather"]["code"] == 61
