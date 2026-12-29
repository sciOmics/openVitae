import datetime as dt

import pytest
from fastapi.testclient import TestClient

from openvitae.services.notify import Destination, NotifyFailed, run_notifications, send

TOPIC = "https://ntfy.example.com/training-topic"


class Outbox:
    """Keeps what would be sent: (address, title, message, token), and where it went."""

    def __init__(self) -> None:
        self.sent: list[tuple[str, str, str, str | None]] = []
        self.channels: list[str] = []
        self.fail = False

    def __call__(self, to: Destination, title: str, message: str) -> None:
        if self.fail:
            raise NotifyFailed("connection refused")
        self.sent.append((to.address, title, message, to.token))
        self.channels.append(to.channel)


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
        "channel": "ntfy",
        "url": TOPIC,
        "has_token": True,
        "apprise_services": [],
        "weekly_summary": True,
        "gear_alerts": True,
        "weigh_in_days": None,
        "load_alerts": False,
    }
    assert "tk_secret" not in c.get("/api/v1/notifications").text
    assert c.post("/api/v1/notifications/test").status_code == 204
    assert outbox.sent[-1][0] == TOPIC and outbox.sent[-1][3] == "tk_secret"
    # Leaving the token out keeps it; an empty one removes it.
    c.put("/api/v1/notifications", json={"url": TOPIC, "gear_alerts": False})
    assert c.get("/api/v1/notifications").json()["has_token"] is True
    cleared = c.put("/api/v1/notifications", json={"url": TOPIC, "token": ""}).json()
    assert cleared["has_token"] is False
    # Another server doesn't get the token unless it's given again.
    c.put("/api/v1/notifications", json={"url": TOPIC, "token": "tk_secret"})
    moved = c.put("/api/v1/notifications", json={"url": "https://ntfy.elsewhere.example/topic"})
    assert moved.json()["has_token"] is False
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


def test_parts_of_the_app_turned_off_send_nothing(owner_client: TestClient, outbox: Outbox):
    c = owner_client
    c.patch("/api/v1/profile", json={"hidden_features": ["gear", "journal"]})
    c.put("/api/v1/notifications", json={"url": TOPIC})
    gear = c.post("/api/v1/gear", json={"name": "Old trainers", "retire_at_m": 1000}).json()
    run_ = {"type": "run", "date": "2026-09-30", "distance_m": 5000, "gear_id": gear["id"]}
    c.post("/api/v1/activities", json={**run_, "extra": {}})
    c.post("/api/v1/symptoms", json={"kind": "illness", "started_on": "2026-10-01"})
    run(c, outbox, dt.datetime(2026, 10, 5, 7, 5, tzinfo=dt.UTC))
    # The week's summary, without the journal's ongoing symptoms; no word about the shoes.
    [(_, title, body, _)] = outbox.sent
    assert title.startswith("Your week") and "Ongoing" not in body
    # Turned on again, the shoes are due.
    c.patch("/api/v1/profile", json={"hidden_features": []})
    run(c, outbox, dt.datetime(2026, 10, 5, 8, 5, tzinfo=dt.UTC))
    assert outbox.sent[-1][1] == "Old trainers are due for retirement"


ONLY = {"url": TOPIC, "weekly_summary": False, "gear_alerts": False}


def weigh_in(client: TestClient, day: str) -> None:
    reading = {"metric": "body_weight", "value": 71.6, "date": day}
    assert client.post("/api/v1/measurements", json=[reading]).status_code == 201


def test_a_reminder_to_weigh_in_once_per_gap(owner_client: TestClient, outbox: Outbox):
    c = owner_client
    assert c.put("/api/v1/notifications", json={**ONLY, "weigh_in_days": 0}).status_code == 422
    saved = c.put("/api/v1/notifications", json={**ONLY, "weigh_in_days": 5}).json()
    assert saved["weigh_in_days"] == 5
    run(c, outbox, dt.datetime(2026, 10, 6, 9, tzinfo=dt.UTC))
    assert outbox.sent == []  # never weighed in: nothing to remind about

    weigh_in(c, "2026-10-01")
    run(c, outbox, dt.datetime(2026, 10, 5, 9, tzinfo=dt.UTC))  # 4 days
    run(c, outbox, dt.datetime(2026, 10, 6, 6, tzinfo=dt.UTC))  # 5 days, but before 7
    assert outbox.sent == []
    run(c, outbox, dt.datetime(2026, 10, 6, 9, tzinfo=dt.UTC))
    [(_, title, body, _)] = outbox.sent
    assert title == "Time to weigh in"
    assert body == "Your last weigh-in was 5 days ago, on Thu Oct 1."
    run(c, outbox, dt.datetime(2026, 10, 8, 9, tzinfo=dt.UTC))
    assert len(outbox.sent) == 1  # once per gap

    weigh_in(c, "2026-10-08")
    run(c, outbox, dt.datetime(2026, 10, 13, 22, tzinfo=dt.UTC))  # quiet in the evening
    assert len(outbox.sent) == 1
    run(c, outbox, dt.datetime(2026, 10, 14, 7, tzinfo=dt.UTC))
    assert len(outbox.sent) == 2 and "6 days ago" in outbox.sent[-1][2]


def train(client: TestClient, first: dt.date, last: dt.date, every: int, minutes: int, rpe: int):
    day = first
    while day <= last:
        body = {"type": "run", "date": day.isoformat(), "duration_s": minutes * 60, "rpe": rpe}
        assert client.post("/api/v1/activities", json={**body, "extra": {}}).status_code == 201
        day += dt.timedelta(days=every)


def ratio_on(client: TestClient, day: dt.date) -> float:
    params = {"start": day.isoformat(), "end": day.isoformat()}
    return client.get("/api/v1/insights/load", params=params).json()["days"][-1]["ratio"]


def test_a_word_when_the_load_jumps_then_again_after_it_settles(
    owner_client: TestClient, outbox: Outbox
):
    c = owner_client
    c.put("/api/v1/notifications", json={**ONLY, "load_alerts": True})
    D = dt.date
    train(c, D(2026, 8, 20), D(2026, 9, 30), every=2, minutes=40, rpe=5)
    run(c, outbox, dt.datetime(2026, 9, 30, 12, tzinfo=dt.UTC))
    assert ratio_on(c, D(2026, 9, 30)) < 1.3 and outbox.sent == []

    train(c, D(2026, 10, 1), D(2026, 10, 5), every=1, minutes=100, rpe=8)
    assert ratio_on(c, D(2026, 10, 5)) > 1.5
    run(c, outbox, dt.datetime(2026, 10, 5, 22, tzinfo=dt.UTC))  # quiet in the evening
    assert outbox.sent == []
    run(c, outbox, dt.datetime(2026, 10, 6, 7, 30, tzinfo=dt.UTC))
    [(_, title, body, _)] = outbox.sent
    assert title == "Your training load jumped"
    assert f"{ratio_on(c, D(2026, 10, 6)):.2f} times your usual" in body
    run(c, outbox, dt.datetime(2026, 10, 7, 9, tzinfo=dt.UTC))
    assert len(outbox.sent) == 1  # still high: reported once

    # Three easy weeks bring it back into range, which re-arms the alert for the next jump.
    run(c, outbox, dt.datetime(2026, 10, 26, 9, tzinfo=dt.UTC))
    train(c, D(2026, 10, 27), D(2026, 10, 31), every=1, minutes=100, rpe=8)
    run(c, outbox, dt.datetime(2026, 10, 31, 9, tzinfo=dt.UTC))
    assert len(outbox.sent) == 2


TELEGRAM = "tgram://123456789:made-up-bot-token/987654321"


def test_apprise_keeps_its_address_secret(owner_client: TestClient, outbox: Outbox):
    c = owner_client
    missing = c.put("/api/v1/notifications", json={"channel": "apprise"})
    assert missing.status_code == 422 and "Apprise address" in missing.text
    unknown = c.put("/api/v1/notifications", json={"channel": "apprise", "apprise_url": "nope://x"})
    assert unknown.status_code == 422
    saved = c.put("/api/v1/notifications", json={"channel": "apprise", "apprise_url": TELEGRAM})
    assert saved.status_code == 200
    out = saved.json()
    assert (out["channel"], out["apprise_services"], out["url"]) == ("apprise", ["Telegram"], None)
    assert "made-up-bot-token" not in c.get("/api/v1/notifications").text

    assert c.post("/api/v1/notifications/test").status_code == 204
    assert outbox.channels == ["apprise"] and outbox.sent[-1][0] == TELEGRAM
    # Saving again without the address keeps it.
    kept = c.put("/api/v1/notifications", json={"channel": "apprise", "gear_alerts": False})
    assert kept.json()["apprise_services"] == ["Telegram"]
    # Switching to ntfy forgets it.
    c.put("/api/v1/notifications", json={"channel": "ntfy", "url": TOPIC})
    back = c.put("/api/v1/notifications", json={"channel": "apprise"})
    assert back.status_code == 422


def test_apprise_failures_leave_the_address_out():
    with pytest.raises(NotifyFailed, match="doesn't recognise"):
        send(Destination("apprise", "nope://x"), "Title", "Message")
    # Nothing listens on port 9: the service can't be reached.
    address = "json://127.0.0.1:9/secret-hook-path"
    with pytest.raises(NotifyFailed) as failed:
        send(Destination("apprise", address), "Title", "Message")
    assert "secret-hook-path" not in str(failed.value)


def test_nothing_is_sent_while_holding_the_databases_write_lock(
    owner_client: TestClient, outbox: Outbox
):
    """A send can take seconds; meanwhile the app must still be able to save."""
    import sqlite3

    c = owner_client
    c.put("/api/v1/notifications", json={"url": TOPIC})
    shoes = c.post("/api/v1/gear", json={"name": "Old shoes", "retire_at_m": 100}).json()
    c.post(
        "/api/v1/activities",
        json={"type": "run", "date": "2026-10-01", "distance_m": 5000, "gear_id": shoes["id"]},
    )
    state = c.app.state
    writable: list[tuple[str, bool]] = []

    def sender(to: Destination, title: str, message: str) -> None:
        other = sqlite3.connect(state.settings.db_path, timeout=0.2)
        try:
            other.execute("BEGIN IMMEDIATE")
            other.execute("ROLLBACK")
            writable.append((title, True))
        except sqlite3.OperationalError:
            writable.append((title, False))
        finally:
            other.close()

    monday = dt.datetime(2026, 10, 5, 8, 5, tzinfo=dt.UTC)
    run_notifications(state.settings, state.session_factory, now=monday, sender=sender)
    assert writable == [
        ("Your week, Sep 28 \u2013 Oct 4", True),
        ("Old shoes are due for retirement", True),
    ]
