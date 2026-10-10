import datetime as dt

import pytest
from fastapi.testclient import TestClient

from openvitae.services.notify import NotifyFailed, run_notifications

TOPIC = "https://ntfy.example.com/training-topic"


class Outbox:
    def __init__(self) -> None:
        self.sent: list[tuple[str, str, str, str | None]] = []
        self.fail = False

    def __call__(self, url: str, title: str, message: str, token: str | None) -> None:
        if self.fail:
            raise NotifyFailed("connection refused")
        self.sent.append((url, title, message, token))


@pytest.fixture
def outbox(owner_client: TestClient) -> Outbox:
    owner_client.patch("/api/v1/profile", json={"timezone": "UTC", "week_start": "monday"})
    box = Outbox()
    owner_client.app.state.notify_sender = box
    return box


def run(client: TestClient, outbox: Outbox, now: dt.datetime) -> None:
    state = client.app.state
    run_notifications(state.settings, state.session_factory, now=now, sender=outbox)


def test_settings_keep_the_token_secret(owner_client: TestClient, outbox: Outbox):
    c = owner_client
    assert c.get("/api/v1/notifications").json()["enabled"] is False
    bad = c.put("/api/v1/notifications", json={"url": "ntfy.sh/topic"})
    assert bad.status_code == 422
    saved = c.put("/api/v1/notifications", json={"url": TOPIC, "token": "tk_secret"}).json()
    assert saved == {
        "enabled": True,
        "url": TOPIC,
        "has_token": True,
        "weekly_summary": True,
        "gear_alerts": True,
    }
    assert "tk_secret" not in c.get("/api/v1/notifications").text
    assert c.post("/api/v1/notifications/test").status_code == 204
    assert outbox.sent[-1][0] == TOPIC and outbox.sent[-1][3] == "tk_secret"
    # Leaving the token out keeps it; an empty one removes it.
    c.put("/api/v1/notifications", json={"url": TOPIC, "gear_alerts": False})
    assert c.get("/api/v1/notifications").json()["has_token"] is True
    cleared = c.put("/api/v1/notifications", json={"url": TOPIC, "token": ""}).json()
    assert cleared["has_token"] is False
    outbox.fail = True
    assert c.post("/api/v1/notifications/test").status_code == 502
    assert c.delete("/api/v1/notifications").status_code == 204
    assert c.post("/api/v1/notifications/test").status_code == 409


def test_a_weekly_summary_on_monday_morning(owner_client: TestClient, outbox: Outbox):
    c = owner_client
    c.put("/api/v1/notifications", json={"url": TOPIC, "gear_alerts": False})
    for day, metres in [("2026-09-29", 8200), ("2026-10-02", 12_300)]:
        c.post(
            "/api/v1/activities",
            json={
                "type": "run",
                "date": day,
                "distance_m": metres,
                "duration_s": 3000,
                "rpe": 6,
                "extra": {},
            },
        )
    run(c, outbox, dt.datetime(2026, 10, 5, 6, 30, tzinfo=dt.UTC))  # Monday, too early
    assert outbox.sent == []
    run(c, outbox, dt.datetime(2026, 10, 5, 7, 5, tzinfo=dt.UTC))
    [(_, title, body, token)] = outbox.sent
    assert title == "Your week, Sep 28 \u2013 Oct 4" and token is None
    assert "2 sessions" in body and "Running 20.5 km" in body
    run(c, outbox, dt.datetime(2026, 10, 5, 9, 5, tzinfo=dt.UTC))  # once a week
    run(c, outbox, dt.datetime(2026, 10, 6, 8, 5, tzinfo=dt.UTC))  # not on Tuesday
    assert len(outbox.sent) == 1


def test_shoes_past_their_retirement_distance(owner_client: TestClient, outbox: Outbox):
    c = owner_client
    c.put("/api/v1/notifications", json={"url": TOPIC, "weekly_summary": False})
    shoes = c.post(
        "/api/v1/gear",
        json={"name": "Daily trainers", "initial_distance_m": 495_000, "retire_at_m": 500_000},
    ).json()
    run(c, outbox, dt.datetime(2026, 10, 5, 12, tzinfo=dt.UTC))
    assert outbox.sent == []
    c.post(
        "/api/v1/activities",
        json={
            "type": "run",
            "date": "2026-10-04",
            "distance_m": 6000,
            "gear_id": shoes["id"],
            "extra": {},
        },
    )
    run(c, outbox, dt.datetime(2026, 10, 5, 13, tzinfo=dt.UTC))
    run(c, outbox, dt.datetime(2026, 10, 5, 14, tzinfo=dt.UTC))
    [(_, title, body, _)] = outbox.sent
    assert title == "Daily trainers are due for retirement"
    assert "501.0 km" in body and "500.0 km" in body
