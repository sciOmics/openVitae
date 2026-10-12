"""The coach's weekly review, written on a schedule by a scripted model."""

import datetime as dt

import pytest
from fastapi.testclient import TestClient

from openvitae.coach import CoachFailed
from openvitae.services.review import run_reviews

from .test_coach import OPENAI, FakeModel, call, says
from .test_notifications import TOPIC, Outbox


@pytest.fixture
def client(owner_client: TestClient) -> TestClient:
    owner_client.patch("/api/v1/profile", json={"timezone": "UTC", "week_start": "monday"})
    return owner_client


def review(client: TestClient, model: FakeModel, outbox: Outbox, now: dt.datetime) -> None:
    state = client.app.state
    run_reviews(state.settings, state.session_factory, state.assistant, model, outbox, now=now)


def test_a_review_each_week_in_the_conversation_and_the_notifications(client: TestClient):
    c = client
    run = {"type": "run", "date": "2026-10-07", "distance_m": 8000, "duration_s": 2700}
    c.post("/api/v1/activities", json={**run, "rpe": 4, "extra": {}})
    c.post("/api/v1/symptoms", json={"kind": "illness", "started_on": "2026-10-06"})
    c.put("/api/v1/coach/settings", json={**OPENAI, "weekly_review": True, "shared": ["training"]})
    c.put(
        "/api/v1/notifications",
        json={"url": TOPIC, "weekly_summary": False, "gear_alerts": False},
    )
    model = FakeModel(
        says(None, call("c1", "weekly_report", week_of="2026-10-05")),
        says("A steady week: one easy 8 km run. Add a second run this week."),
    )
    outbox = Outbox()
    review(c, model, outbox, dt.datetime(2026, 10, 12, 6, tzinfo=dt.UTC))  # Monday, before 7
    assert model.requests == [] and outbox.sent == []

    review(c, model, outbox, dt.datetime(2026, 10, 12, 7, 20, tzinfo=dt.UTC))
    question = model.requests[0][2]["messages"][-1]["content"]
    assert question.startswith("Weekly review of Mon Oct 5 to Sun Oct 11")
    [(address, title, body, _)] = outbox.sent
    assert (address, title) == (TOPIC, "Your week, reviewed")
    assert body.startswith("A steady week")
    messages = c.get("/api/v1/coach/messages").json()
    assert [m["role"] for m in messages] == ["user", "assistant"]
    assert messages[1]["tools"][0]["name"] == "weekly_report"
    assert '"symptoms"' not in messages[1]["tools"][0]["result"]  # not shared

    review(c, model, outbox, dt.datetime(2026, 10, 13, 9, tzinfo=dt.UTC))  # once a week
    assert len(outbox.sent) == 1 and len(model.requests) == 2


def test_a_failed_review_is_tried_again_later_in_the_week(client: TestClient):
    c = client
    c.put("/api/v1/coach/settings", json={**OPENAI, "weekly_review": True})
    outbox = Outbox()
    down = FakeModel(CoachFailed("couldn't reach the model's server"))
    review(c, down, outbox, dt.datetime(2026, 10, 12, 8, tzinfo=dt.UTC))
    assert c.get("/api/v1/coach/messages").json() == []

    up = FakeModel(says("A quiet week: nothing was logged."))
    review(c, up, outbox, dt.datetime(2026, 10, 14, 8, tzinfo=dt.UTC))  # Wednesday
    messages = c.get("/api/v1/coach/messages").json()
    assert messages[-1]["text"] == "A quiet week: nothing was logged."
    assert outbox.sent == []  # notifications aren't set up


def test_reviews_are_off_until_asked_for(client: TestClient):
    c = client
    c.put("/api/v1/coach/settings", json=OPENAI)
    assert c.get("/api/v1/coach/settings").json()["weekly_review"] is False
    model = FakeModel(says("Nobody asked."))
    review(c, model, Outbox(), dt.datetime(2026, 10, 12, 8, tzinfo=dt.UTC))
    assert model.requests == []


def test_the_scheduler_writes_reviews_hourly(tmp_path):
    from types import SimpleNamespace

    from openvitae.scheduler import start_scheduler

    from .conftest import make_settings

    settings = make_settings(
        tmp_path / "data",
        import_interval_minutes=0,
        garmin_sync_minutes=0,
        weather_interval_minutes=0,
    )
    scheduler = start_scheduler(settings, None, SimpleNamespace())
    try:
        jobs = {job.id: job for job in scheduler.get_jobs()}
        assert "weekly-review" in jobs and str(jobs["weekly-review"].trigger) == "cron[minute='20']"
    finally:
        scheduler.shutdown(wait=False)
