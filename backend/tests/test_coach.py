"""The coach, talking to a scripted model instead of a real one."""

import asyncio
import json
from typing import Any

import pytest
from fastapi.testclient import TestClient

from openvitae.assistant import CATEGORIES
from openvitae.coach import MAX_ROUNDS, CoachFailed

OPENAI = {
    "provider": "openai",
    "base_url": "http://models.example:11434/v1",
    "model": "small-model",
    "api_key": "sk-made-up",
}


class FakeModel:
    """Answers with the replies given, in order, and keeps every request."""

    def __init__(self, *replies: dict[str, Any] | Exception) -> None:
        self.replies = list(replies)
        self.requests: list[tuple[str, dict[str, str], dict[str, Any]]] = []

    def __call__(self, url: str, headers: dict[str, str], body: dict[str, Any]) -> dict[str, Any]:
        self.requests.append((url, headers, json.loads(json.dumps(body))))
        reply = self.replies.pop(0) if len(self.replies) > 1 else self.replies[0]
        if isinstance(reply, Exception):
            raise reply
        return reply


def says(text: str | None, *calls: dict[str, Any]) -> dict[str, Any]:
    """An OpenAI-style answer."""
    message: dict[str, Any] = {"role": "assistant", "content": text}
    if calls:
        message["tool_calls"] = list(calls)
    return {"choices": [{"message": message}]}


def call(id_: str, name: str, **arguments: Any) -> dict[str, Any]:
    return {
        "id": id_,
        "type": "function",
        "function": {"name": name, "arguments": json.dumps(arguments)},
    }


@pytest.fixture
def client(owner_client: TestClient) -> TestClient:
    owner_client.patch("/api/v1/profile", json={"timezone": "UTC", "distance_unit": "mi"})
    return owner_client


def model(client: TestClient, *replies: dict[str, Any] | Exception) -> FakeModel:
    fake = FakeModel(*replies)
    client.app.state.coach_post = fake
    return fake


def test_settings_keep_the_key_secret(client: TestClient):
    c = client
    assert c.get("/api/v1/coach/settings").json()["configured"] is False
    no_address = {**OPENAI, "base_url": None}
    assert c.put("/api/v1/coach/settings", json=no_address).status_code == 422
    saved = c.put("/api/v1/coach/settings", json={**OPENAI, "shared": ["training"]}).json()
    assert (saved["has_key"], saved["shared"], saved["base_url"]) == (
        True,
        ["training"],
        OPENAI["base_url"],
    )
    assert "sk-made-up" not in c.get("/api/v1/coach/settings").text
    assert [k["key"] for k in saved["categories"]] == list(CATEGORIES)
    # Nor does it go to another server unless it's given again.
    keyless = {k: v for k, v in OPENAI.items() if k != "api_key"}
    same = c.put("/api/v1/coach/settings", json={**keyless, "model": "other-model"}).json()
    assert same["has_key"] is True
    moved = c.put(
        "/api/v1/coach/settings", json={**keyless, "base_url": "https://elsewhere.example/v1"}
    ).json()
    assert moved["has_key"] is False
    c.put("/api/v1/coach/settings", json=OPENAI)
    # A key belongs to one provider: switching without a new one drops it.
    switched = c.put(
        "/api/v1/coach/settings", json={"provider": "anthropic", "model": "claude-opus-5-5"}
    ).json()
    assert switched["has_key"] is False and switched["base_url"] is None
    assert c.delete("/api/v1/coach/settings").status_code == 204
    assert c.post("/api/v1/coach/messages", json={"text": "Hi"}).status_code == 409


def test_the_coach_looks_things_up_then_answers(client: TestClient):
    c = client
    run = {"type": "run", "date": "2026-10-06", "distance_m": 8046.72, "duration_s": 2700}
    c.post("/api/v1/activities", json={**run, "rpe": 5, "extra": {}})
    c.put("/api/v1/coach/settings", json={**OPENAI, "shared": ["training"]})
    fake = model(
        c,
        says(None, call("c1", "weekly_report", week_of="2026-10-06")),
        says("You ran 5 miles this week, at an easy effort."),
    )
    answer = c.post("/api/v1/coach/messages", json={"text": "How was my week?"})
    assert answer.status_code == 200, answer.text
    reply = answer.json()["answer"]
    assert reply["text"] == "You ran 5 miles this week, at an easy effort."
    [used] = reply["tools"]
    assert used["name"] == "weekly_report" and used["arguments"] == {"week_of": "2026-10-06"}
    assert '"run_distance_m":8046.72' in used["result"]

    url, headers, first = fake.requests[0]
    assert url == "http://models.example:11434/v1/chat/completions"
    assert headers == {"Authorization": "Bearer sk-made-up"}
    assert first["messages"][0]["role"] == "system" and "miles" in first["messages"][0]["content"]
    offered = {tool["function"]["name"] for tool in first["tools"]}
    assert offered == set(CATEGORIES["training"].tools)  # nothing else was shared
    second = fake.requests[1][2]["messages"]
    assert second[-1] == {"role": "tool", "tool_call_id": "c1", "content": used["result"]}

    # The next question carries the conversation so far.
    fake = model(c, says("Yes: the run was your only session."))
    c.post("/api/v1/coach/messages", json={"text": "Was that all?"})
    sent = [(m["role"], m["content"]) for m in fake.requests[0][2]["messages"][1:]]
    assert sent == [
        ("user", "How was my week?"),
        ("assistant", "You ran 5 miles this week, at an easy effort."),
        ("user", "Was that all?"),
    ]
    assert [m["role"] for m in c.get("/api/v1/coach/messages").json()] == [
        "user",
        "assistant",
        "user",
        "assistant",
    ]
    assert c.delete("/api/v1/coach/messages").status_code == 204
    assert c.get("/api/v1/coach/messages").json() == []


def test_anthropic_and_data_that_isnt_shared(client: TestClient):
    c = client
    settings = {
        "provider": "anthropic",
        "model": "claude-opus-5-5",
        "api_key": "made-up",
        "shared": ["profile"],
    }
    c.put("/api/v1/coach/settings", json=settings)
    fake = model(
        c,
        {
            "content": [
                {"type": "text", "text": "Let me look."},
                {"type": "tool_use", "id": "t1", "name": "latest_measurements", "input": {}},
            ],
            "stop_reason": "tool_use",
        },
        {"content": [{"type": "text", "text": "Your measurements aren't shared with me."}]},
    )
    reply = c.post("/api/v1/coach/messages", json={"text": "What do I weigh?"}).json()["answer"]
    assert reply["text"] == "Your measurements aren't shared with me."
    assert "isn't shared" in reply["tools"][0]["result"]
    url, headers, first = fake.requests[0]
    assert url == "https://api.anthropic.com/v1/messages"
    assert headers["x-api-key"] == "made-up" and headers["anthropic-version"]
    assert {tool["name"] for tool in first["tools"]} == set(CATEGORIES["profile"].tools)
    assert "Today is" in first["system"]
    follow_up = fake.requests[1][2]["messages"]
    assert follow_up[-1]["content"][0]["type"] == "tool_result"


def ask_with(client: TestClient, shared: list[str], tool: str, **arguments) -> dict:
    """What one tool told the model when the coach may look at ``shared``."""
    client.put("/api/v1/coach/settings", json={**OPENAI, "shared": shared})
    model(client, says(None, call("c1", tool, **arguments)), says("Noted."))
    reply = client.post("/api/v1/coach/messages", json={"text": "How am I doing?"}).json()
    return json.loads(reply["answer"]["tools"][0]["result"])


def test_mixed_tools_leave_out_what_isnt_shared(client: TestClient):
    c = client
    run = {"type": "run", "date": "2026-10-06", "distance_m": 6400, "duration_s": 2280}
    c.post("/api/v1/activities", json={**run, "rpe": 4, "extra": {}})
    c.post("/api/v1/symptoms", json={"kind": "illness", "started_on": "2026-10-05"})
    c.post("/api/v1/measurements", json=[{"metric": "steps", "value": 8123, "date": "2026-10-07"}])

    # The weekly report is training, but it also holds body numbers and symptoms.
    week = ask_with(c, ["training"], "weekly_report", week_of="2026-10-06")
    assert week["run_distance_m"] == 6400
    assert {"symptoms", "numbers", "body_weight_change_kg"}.isdisjoint(week)
    week = ask_with(c, ["training", "body", "symptoms"], "weekly_report", week_of="2026-10-06")
    assert [s["kind"] for s in week["symptoms"]] == ["illness"]
    assert {n["metric"]: n.get("this_week") for n in week["numbers"]}["steps"] == 8123

    # Measurement goals are body data.
    common = {"start_date": "2026-09-01"}
    c.post("/api/v1/goals", json={"title": "Learn to swim", "kind": "completion", **common})
    body_goal = {"kind": "metric", "metric": "body_fat", "direction": "at_most"}
    c.post("/api/v1/goals", json={"title": "Body fat", "target_value": 26.3, **body_goal, **common})
    goals = ask_with(c, ["plans"], "goals_and_milestones")["goals"]
    assert [g["title"] for g in goals] == ["Learn to swim"]
    goals = ask_with(c, ["plans", "body"], "goals_and_milestones")["goals"]
    assert sorted(g["title"] for g in goals) == ["Body fat", "Learn to swim"]


def test_a_model_that_keeps_looking_has_to_answer(client: TestClient):
    c = client
    c.put("/api/v1/coach/settings", json={**OPENAI, "shared": ["profile"]})
    fake = model(c, says("Still looking.", call("c", "get_profile")))
    reply = c.post("/api/v1/coach/messages", json={"text": "Who am I?"}).json()["answer"]
    assert len(fake.requests) == MAX_ROUNDS + 1
    assert fake.requests[-1][2]["tool_choice"] == "none"
    assert reply["text"] == "Still looking." and len(reply["tools"]) == MAX_ROUNDS


def test_failures_keep_nothing(client: TestClient):
    c = client
    c.put("/api/v1/coach/settings", json=OPENAI)
    model(c, CoachFailed("couldn't reach the model's server (connection refused)"))
    failed = c.post("/api/v1/coach/messages", json={"text": "Hello?"})
    assert failed.status_code == 502 and "connection refused" in failed.json()["detail"]
    assert c.get("/api/v1/coach/messages").json() == []


def test_the_connection_test_sends_nothing_from_the_log(client: TestClient):
    c = client
    c.put("/api/v1/coach/settings", json=OPENAI)
    fake = model(c, says("Ready when you are."))
    assert c.post("/api/v1/coach/test").json() == {"reply": "Ready when you are."}
    body = fake.requests[0][2]
    assert "tools" not in body
    assert [m["content"] for m in body["messages"]] == [
        "Reply with one short sentence.",
        "Say that you're ready.",
    ]


def test_every_tool_is_in_one_category(client: TestClient):
    tools = asyncio.run(client.app.state.assistant.list_tools())
    listed = [tool for c in CATEGORIES.values() for tool in c.tools]
    assert sorted(listed) == sorted(t.name for t in tools)


def test_odd_answers_from_a_model_dont_break_the_conversation(client: TestClient):
    c = client
    c.put("/api/v1/coach/settings", json={**OPENAI, "shared": ["profile"]})
    odd_call = {
        "id": "c",
        "type": "function",
        "function": {"name": "get_profile", "arguments": "[1, 2]"},
    }
    model(c, says(None, odd_call, "not a call"), says("Done."))
    reply = c.post("/api/v1/coach/messages", json={"text": "Hi"}).json()["answer"]
    assert reply["tools"][0]["arguments"] == {}  # not an object: dropped
    assert c.get("/api/v1/coach/messages").status_code == 200
    model(c, {"choices": [{"message": None}]})
    assert c.post("/api/v1/coach/messages", json={"text": "Hi"}).status_code == 502


def test_a_model_that_never_answers_runs_out_of_time(client: TestClient, monkeypatch):
    import time

    import openvitae.coach as coach

    monkeypatch.setattr(coach, "DEADLINE_S", 0.2)
    c = client
    c.put("/api/v1/coach/settings", json=OPENAI)

    def slow(url, headers, body):
        time.sleep(1)
        return says("Too late.")

    c.app.state.coach_post = slow
    started = time.monotonic()
    late = c.post("/api/v1/coach/messages", json={"text": "Hello?"})
    assert late.status_code == 502 and "no answer within" in late.json()["detail"]
    assert time.monotonic() - started < 0.9  # didn't wait for the model
    assert c.get("/api/v1/coach/messages").json() == []


def test_the_coach_asks_before_looking_at_a_kind_it_should_ask_about(client: TestClient):
    c = client
    c.post("/api/v1/journal", json={"date": "2026-10-05", "text": "Slept badly, knee sore"})
    c.post("/api/v1/symptoms", json={"kind": "illness", "started_on": "2026-10-05"})
    c.put("/api/v1/coach/settings", json={**OPENAI, "shared": ["training"], "ask": ["symptoms"]})
    assert c.get("/api/v1/coach/settings").json()["ask"] == ["symptoms"]
    fake = model(
        c,
        says(None, call("c1", "list_activities"), call("c2", "list_journal")),
        says("Your knee was sore on the 5th."),
    )
    first = c.post("/api/v1/coach/messages", json={"text": "How's my knee?"})
    assert first.status_code == 200, first.text
    pending = first.json()["pending"]
    assert first.json()["answer"] is None
    assert (pending["kind"], pending["label"], pending["tool"]) == (
        "symptoms",
        "Journal and symptoms",
        "list_journal",
    )
    assert len(fake.requests) == 1  # stopped part-way through the round
    assert c.get("/api/v1/coach/messages").json() == []  # nothing kept yet

    # Allowed this once: it goes on from where it stopped, with the journal.
    done = c.post(f"/api/v1/coach/pending/{pending['id']}", json={"choice": "once"}).json()
    assert done["answer"]["text"] == "Your knee was sore on the 5th."
    assert [t["name"] for t in done["answer"]["tools"]] == ["list_activities", "list_journal"]
    assert "knee sore" in done["answer"]["tools"][1]["result"]
    assert len(fake.requests) == 2
    sent = fake.requests[1][2]["messages"]
    assert [m["role"] for m in sent[-3:]] == ["assistant", "tool", "tool"]
    # A choice is used once.
    again = c.post(f"/api/v1/coach/pending/{pending['id']}", json={"choice": "once"})
    assert again.status_code == 410

    # Next time it asks again; declined, it answers without, and isn't shown the journal.
    model(c, says(None, call("c3", "list_journal")), says("I can't see your journal."))
    pending = c.post("/api/v1/coach/messages", json={"text": "And now?"}).json()["pending"]
    done = c.post(f"/api/v1/coach/pending/{pending['id']}", json={"choice": "deny"}).json()
    assert "chose not to share" in done["answer"]["tools"][0]["result"]

    # Always: kept in the settings, and not asked about again.
    model(c, says(None, call("c4", "list_symptoms")), says("You were ill on the 5th."))
    pending = c.post("/api/v1/coach/messages", json={"text": "Ill lately?"}).json()["pending"]
    c.post(f"/api/v1/coach/pending/{pending['id']}", json={"choice": "always"})
    saved = c.get("/api/v1/coach/settings").json()
    assert (saved["shared"], saved["ask"]) == (["training", "symptoms"], [])
    model(c, says(None, call("c5", "list_symptoms")), says("Still just the 5th."))
    assert c.post("/api/v1/coach/messages", json={"text": "Sure?"}).json()["answer"]


def test_mixed_tools_leave_out_a_kind_to_ask_about_until_its_allowed(client: TestClient):
    c = client
    c.post("/api/v1/symptoms", json={"kind": "illness", "started_on": "2026-10-05"})
    c.put("/api/v1/coach/settings", json={**OPENAI, "shared": ["training"], "ask": ["symptoms"]})
    model(c, says(None, call("c1", "weekly_report", week_of="2026-10-05")), says("Noted."))
    reply = c.post("/api/v1/coach/messages", json={"text": "My week?"}).json()
    # The weekly report is training: no asking, and no symptoms in it.
    assert "symptoms" not in json.loads(reply["answer"]["tools"][0]["result"])


def test_a_choice_from_someone_else_or_too_late_is_refused(client: TestClient, monkeypatch):
    from openvitae.api import coach as coach_api

    c = client
    c.put("/api/v1/coach/settings", json={**OPENAI, "shared": [], "ask": ["profile"]})
    model(c, says(None, call("c1", "get_profile")), says("Done."))
    pending = c.post("/api/v1/coach/messages", json={"text": "Who am I?"}).json()["pending"]
    monkeypatch.setattr(coach_api, "PAUSE_S", -1)
    # A new question replaces one still waiting.
    model(c, says(None, call("c2", "get_profile")), says("Done."))
    newer = c.post("/api/v1/coach/messages", json={"text": "Who am I?"}).json()["pending"]
    gone = c.post(f"/api/v1/coach/pending/{pending['id']}", json={"choice": "once"})
    assert gone.status_code == 410
    late = c.post(f"/api/v1/coach/pending/{newer['id']}", json={"choice": "once"})
    assert late.status_code == 410
