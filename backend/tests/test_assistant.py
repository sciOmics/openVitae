"""The assistant tools over MCP at /mcp, spoken to the way an MCP client does."""

from typing import Any

import pytest
from fastapi.testclient import TestClient

from .recordings import fit_activity
from .test_tokens import make_token, without_session

PROTOCOL = "2025-06-18"


@pytest.fixture
def token(owner_client: TestClient) -> str:
    owner_client.patch("/api/v1/profile", json={"timezone": "UTC"})
    return make_token(owner_client, name="Assistant", scope="read")["token"]


def rpc(client: TestClient, token: str | None, method: str, params: dict | None = None):
    headers = {"Accept": "application/json, text/event-stream", "MCP-Protocol-Version": PROTOCOL}
    if token:
        headers["Authorization"] = f"Bearer {token}"
    body = {"jsonrpc": "2.0", "id": 1, "method": method, "params": params or {}}
    return client.post("/mcp", headers=headers, json=body)


def call(client: TestClient, token: str, tool: str, **arguments: Any) -> Any:
    response = rpc(client, token, "tools/call", {"name": tool, "arguments": arguments})
    assert response.status_code == 200, response.text
    result = response.json()["result"]
    assert not result["isError"], result
    structured = result["structuredContent"]
    return structured.get("result", structured)


def test_the_tools_need_a_token(owner_client: TestClient, token: str):
    c = without_session(owner_client)
    assert rpc(c, None, "tools/list").status_code == 401
    refused = rpc(c, "ovt_made-up", "tools/list")
    assert refused.status_code == 401 and "Bearer" in refused.headers["www-authenticate"]

    hello = rpc(
        c,
        token,
        "initialize",
        {
            "protocolVersion": PROTOCOL,
            "capabilities": {},
            "clientInfo": {"name": "t", "version": "1"},
        },
    )
    assert hello.status_code == 200
    assert "not medical advice" in hello.json()["result"]["instructions"]
    tools = {t["name"]: t for t in rpc(c, token, "tools/list").json()["result"]["tools"]}
    assert {"weekly_report", "list_activities", "get_activity", "recovery"} <= set(tools)
    assert all(t["annotations"]["readOnlyHint"] for t in tools.values())


def test_tools_answer_from_your_data(owner_client: TestClient, token: str):
    c = owner_client
    c.post(
        "/api/v1/activity-files", files=[("files", ("run.fit", fit_activity(sub_sport="trail")))]
    )
    c.post(
        "/api/v1/activities",
        json={"type": "bjj", "date": "2026-05-01", "duration_s": 5400, "rpe": 7, "extra": {}},
    )
    c.post(
        "/api/v1/measurements",
        json=[{"metric": "body_weight", "value": 70, "date": "2026-05-01"}],
    )
    c.post(
        "/api/v1/food-entries",
        json={"date": "2026-05-01", "meal": "lunch", "name": "Soup", "calories": 310},
    )
    trail_runs = c.get("/api/v1/activities", params={"type": "trail_run"}).json()
    c.post(
        f"/api/v1/activities/{trail_runs[0]['id']}/fuel",
        json={"name": "Gel", "carbs_g": 22, "minute": 30},
    )
    c = without_session(c)

    runs = call(c, token, "list_activities", type="trail_run")
    assert len(runs) == 1 and runs[0]["distance_m"] == 5400
    assert "notes" not in runs[0]  # empty fields are left out

    run = call(c, token, "get_activity", activity_id=runs[0]["id"])
    assert [lap["position"] for lap in run["laps"]] == [0, 1]
    assert run["best_efforts"][0]["label"] == "400 m"
    assert run["fuel"]["items"][0]["name"] == "Gel" and run["fuel"]["totals"]["carbs_g"] == 22

    week = call(c, token, "weekly_report", week_of="2026-05-02")
    assert week["sessions"] == 2 and week["run_distance_m"] == 5400

    weight = call(c, token, "measurement_series", metric="body_weight")
    assert weight["points"][0]["value"] == 70
    unknown = call(c, token, "measurement_series", metric="shoe_size")
    assert "body_weight" in unknown["metrics"]

    missing = call(c, token, "strength_progress", exercise="Underwater basket weaving")
    assert "error" in missing and missing["exercises"]
    records = call(c, token, "running_records")
    assert records[0]["label"] == "400 m"
    assert call(c, token, "get_profile")["timezone"] == "UTC"
    totals = call(
        c,
        token,
        "series",
        series="training:duration:category:martial_arts",
        start="2026-04-27",
        end="2026-05-03",
    )
    assert totals["label"] == "Time: Martial arts" and totals["points"][0]["value"] == 5400
    assert "error" in call(c, token, "series", series="measurement")
    assert "error" in call(c, token, "series", series="measurement:shoe_size")
    eaten = call(c, token, "nutrition", start="2026-05-01", end="2026-05-01")
    assert eaten["days"][0]["total"]["calories"] == 310 and eaten["eaten"][0]["name"] == "Soup"
    mat = call(c, token, "martial_arts", start="2026-04-27", end="2026-05-03")
    assert mat["disciplines"][0]["discipline"] == "bjj" and mat["weeks"][0]["mat_s"] == 5400


def test_symptoms_and_the_journal_over_mcp(owner_client: TestClient, token: str):
    symptom = owner_client.post(
        "/api/v1/symptoms",
        json={"kind": "pain", "body_area": "Left heel", "severity": 2, "started_on": "2026-05-03"},
    ).json()
    owner_client.post("/api/v1/journal", json={"date": "2026-05-04", "text": "Heel sore at dawn"})
    context = call(
        without_session(owner_client), token, "symptom_context", symptom_id=symptom["id"]
    )
    assert context["symptom"]["body_area"] == "Left heel" and "before" in context
    (entry,) = call(without_session(owner_client), token, "list_journal")
    assert entry["text"] == "Heel sore at dawn"


def test_an_assistant_token_sees_only_the_kinds_of_data_given_to_it(owner_client: TestClient):
    c = owner_client
    c.patch("/api/v1/profile", json={"timezone": "UTC"})
    run = {"type": "run", "date": "2026-10-06", "distance_m": 6400, "duration_s": 2280}
    c.post("/api/v1/activities", json={**run, "rpe": 4, "extra": {}})
    c.post("/api/v1/symptoms", json={"kind": "illness", "started_on": "2026-10-05"})
    assistant = make_token(c, name="Claude", scope="assistant", shared=["training"])["token"]
    reader = make_token(c, name="Script", scope="read")["token"]
    api = without_session(c)

    week = call(api, assistant, "weekly_report", week_of="2026-10-06")
    assert week["run_distance_m"] == 6400 and "symptoms" not in week
    result = rpc(api, assistant, "tools/call", {"name": "list_symptoms", "arguments": {}})
    refused = result.json()["result"]
    assert refused["isError"] and "isn't shared" in refused["content"][0]["text"]
    # A read-only token sees everything, as before.
    assert [s["kind"] for s in call(api, reader, "list_symptoms")] == ["illness"]


def test_an_assistant_doesnt_see_a_part_of_the_app_turned_off(owner_client: TestClient):
    c = owner_client
    c.post("/api/v1/symptoms", json={"kind": "illness", "started_on": "2026-10-05"})
    shared = ["training", "symptoms"]
    assistant = make_token(c, name="Claude", scope="assistant", shared=shared)["token"]
    c.patch("/api/v1/profile", json={"hidden_features": ["journal"]})
    api = without_session(c)
    result = rpc(api, assistant, "tools/call", {"name": "list_symptoms", "arguments": {}})
    refused = result.json()["result"]
    assert refused["isError"] and "isn't shared" in refused["content"][0]["text"]
