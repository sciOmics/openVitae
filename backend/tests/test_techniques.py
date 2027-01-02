"""The technique library, class plans, and what sessions covered."""

from fastapi.testclient import TestClient

URL = "/api/v1/techniques"
PLANS = "/api/v1/session-plans"


def _session(c: TestClient, date: str, title: str = "Evening class") -> dict:
    body = {"type": "bjj", "date": date, "title": title, "duration_s": 5400, "extra": {}}
    return c.post("/api/v1/activities", json=body).json()


def test_entries_nest_and_keep_their_order(owner_client: TestClient):
    c = owner_client
    side = c.post(URL, json={"name": "Side control top", "kind": "position"}).json()
    americana = c.post(
        URL,
        json={
            "name": "Americana",
            "parent_id": side["id"],
            "kind": "submission",
            "level": "basic",
            "links": ["https://www.youtube.com/shorts/d5nPSniDbJk"],
        },
    ).json()
    kimura = c.post(URL, json={"name": "Kimura", "parent_id": side["id"]}).json()
    assert (americana["position"], kimura["position"]) == (0, 1)
    assert americana["discipline"] == "bjj" and americana["practiced"] == 0

    assert (
        c.post(URL, json={"name": "Bad link", "links": ["javascript:alert(1)"]}).status_code == 422
    )
    assert (
        c.post(URL, json={"name": "Nowhere", "parent_id": americana["id"] + "0"}).status_code == 422
    )
    # Not under itself, nor under what's beneath it.
    moved = c.patch(f"{URL}/{side['id']}", json={"parent_id": kimura["id"]})
    assert moved.status_code == 422
    assert c.patch(f"{URL}/{side['id']}", json={"name": None}).status_code == 422

    # Deleting a position moves what was under it up.
    assert c.delete(f"{URL}/{side['id']}").status_code == 204
    entries = {t["name"]: t for t in c.get(URL).json()}
    assert entries["Americana"]["parent_id"] is None and entries["Kimura"]["parent_id"] is None


def test_an_outline_adds_a_library_and_keeps_what_is_there(owner_client: TestClient):
    c = owner_client
    c.post(URL, json={"name": "Mount top", "notes": "Mine already"})
    outline = {
        "entries": [
            {
                "name": "Mount top",
                "notes": "From the paste",
                "children": [{"name": "Ezekiel choke", "level": "intermediate"}],
            },
            {
                "name": "Standing wrestling",
                "children": [
                    {
                        "name": "Collar tie",
                        "notes": "Elbow on the chest",
                        "children": [{"name": "Snap down"}, {"name": "Snap down"}],
                    }
                ],
            },
        ]
    }
    result = c.post(f"{URL}/outline", json=outline).json()
    assert result == {"added": 4, "existing": 2}  # Mount top, and the second Snap down
    entries = {t["name"]: t for t in c.get(URL).json()}
    assert entries["Mount top"]["notes"] == "Mine already"
    assert entries["Ezekiel choke"]["parent_id"] == entries["Mount top"]["id"]
    assert entries["Snap down"]["parent_id"] == entries["Collar tie"]["id"]
    assert c.post(f"{URL}/outline", json=outline).json() == {"added": 0, "existing": 6}


def test_sessions_record_what_they_covered(owner_client: TestClient):
    c = owner_client
    collar = c.post(URL, json={"name": "Collar tie"}).json()
    single = c.post(URL, json={"name": "Snatch single"}).json()
    plan = c.post(
        PLANS,
        json={
            "name": "Collar tie and snatch single",
            "links": ["https://www.youtube.com/shorts/8AGneFRLksw"],
            "items": [
                {"block": "warmup", "title": "Pummeling", "minutes": 10},
                {"technique_id": collar["id"], "minutes": 20, "notes": "Same side leg back"},
                {"technique_id": single["id"], "minutes": 20},
                {"block": "rolling", "title": "Rounds", "minutes": 30},
            ],
        },
    ).json()
    assert plan["minutes"] == 80 and plan["times_used"] == 0 and plan["last_used"] is None
    assert c.post(PLANS, json={"name": "Empty block", "items": [{}]}).status_code == 422

    items = plan["items"]
    first = _session(c, "2026-12-20")
    covered = [
        {
            "block": i["block"],
            "technique_id": i["technique_id"],
            "title": i["title"],
            "plan_item_id": i["id"],
        }
        for i in items
    ]
    saved = c.put(f"/api/v1/activities/{first['id']}/techniques", json=covered).json()
    assert [s["title"] for s in saved] == ["Pummeling", "Collar tie", "Snatch single", "Rounds"]
    second = _session(c, "2026-12-27", "Open mat")
    c.put(
        f"/api/v1/activities/{second['id']}/techniques",
        json=[{"technique_id": collar["id"], "notes": "Hit the snap down twice"}],
    )

    entries = {t["name"]: t for t in c.get(URL).json()}
    assert (entries["Collar tie"]["practiced"], entries["Collar tie"]["last_practiced"]) == (
        2,
        "2026-12-27",
    )
    assert entries["Snatch single"]["practiced"] == 1
    detail = c.get(f"{URL}/{collar['id']}").json()
    assert [(s["title"], s["notes"]) for s in detail["sessions"]] == [
        ("Open mat", "Hit the snap down twice"),
        ("Evening class", None),
    ]
    used = c.get(f"{PLANS}/{plan['id']}").json()
    assert (used["times_used"], used["last_used"]) == (1, "2026-12-20")

    # Changing the plan keeps the history of the blocks it keeps.
    kept = [{**i} for i in items[1:3]]
    replaced = c.put(f"{PLANS}/{plan['id']}", json={"name": "Collar tie", "items": kept}).json()
    assert replaced["times_used"] == 1 and len(replaced["items"]) == 2

    # A deleted technique stays in the sessions that covered it, by name.
    c.delete(f"{URL}/{collar['id']}")
    listed = c.get(f"/api/v1/activities/{second['id']}/techniques").json()
    assert (listed[0]["title"], listed[0]["technique_id"]) == ("Collar tie", None)
    bad = [{"technique_id": collar["id"]}]
    assert c.put(f"/api/v1/activities/{second['id']}/techniques", json=bad).status_code == 422
    assert c.delete(f"{PLANS}/{plan['id']}").status_code == 204
    assert len(c.get(f"/api/v1/activities/{first['id']}/techniques").json()) == 4


SYSTEMS = "/api/v1/technique-systems"


def test_a_system_chains_techniques_and_counts_its_drills(owner_client: TestClient):
    c = owner_client
    guard = c.post(URL, json={"name": "Closed guard", "kind": "position"}).json()
    armbar = c.post(URL, json={"name": "Armbar", "parent_id": guard["id"]}).json()
    triangle = c.post(URL, json={"name": "Triangle", "parent_id": guard["id"]}).json()
    system = c.post(
        SYSTEMS,
        json={
            "name": "Closed guard attack chain",
            "start_id": guard["id"],
            "start_title": "ignored when the start is from the library",
            "links": ["https://example.com/chain"],
            "steps": [
                {"technique_id": armbar["id"], "reaction": "nothing leads to the first"},
                {"technique_id": triangle["id"], "reaction": " They pull the elbow free "},
                {"title": "Omoplata", "reaction": "They posture up", "notes": "Sit up fast"},
            ],
        },
    )
    assert system.status_code == 201, system.text
    system = system.json()
    assert (system["start_id"], system["start_title"]) == (guard["id"], None)
    assert [(s["technique_id"], s["title"], s["reaction"]) for s in system["steps"]] == [
        (armbar["id"], None, None),
        (triangle["id"], None, "They pull the elbow free"),
        (None, "Omoplata", "They posture up"),
    ]
    assert (system["times_drilled"], system["last_drilled"]) == (0, None)
    assert c.post(SYSTEMS, json={"name": "Empty step", "steps": [{}]}).status_code == 422
    other = c.post(SYSTEMS, json={"name": "Written in", "start_title": " Half guard "}).json()
    assert other["start_title"] == "Half guard"

    # Drilling it: each step a session covered, linked to the system.
    steps = system["steps"]
    for date in ("2026-12-20", "2026-12-27"):
        session = _session(c, date, "Drilling")
        covered = [
            {
                "block": "drill",
                "technique_id": s["technique_id"],
                "title": s["title"],
                "system_step_id": s["id"],
            }
            for s in steps
        ]
        saved = c.put(f"/api/v1/activities/{session['id']}/techniques", json=covered)
        assert saved.status_code == 200, saved.text
        assert [s["system_step_id"] for s in saved.json()] == [s["id"] for s in steps]
    drilled = c.get(f"{SYSTEMS}/{system['id']}").json()
    assert (drilled["times_drilled"], drilled["last_drilled"]) == (2, "2026-12-27")
    assert {t["name"]: t["practiced"] for t in c.get(URL).json()}["Armbar"] == 2

    # Changing it keeps the history of the steps it keeps.
    kept = [{"id": s["id"], "technique_id": s["technique_id"], "title": s["title"]} for s in steps]
    body = {"name": "Chain", "start_id": guard["id"], "steps": kept[:2]}
    replaced = c.put(f"{SYSTEMS}/{system['id']}", json=body)
    assert replaced.json()["times_drilled"] == 2 and len(replaced.json()["steps"]) == 2

    # A deleted technique stays in the system, and where it starts, by name.
    c.delete(f"{URL}/{triangle['id']}")
    c.delete(f"{URL}/{guard['id']}")
    after = c.get(f"{SYSTEMS}/{system['id']}").json()
    assert (after["start_id"], after["start_title"]) == (None, "Closed guard")
    assert (after["steps"][1]["technique_id"], after["steps"][1]["title"]) == (None, "Triangle")

    assert c.delete(f"{SYSTEMS}/{system['id']}").status_code == 204
    assert [s["name"] for s in c.get(SYSTEMS).json()] == ["Written in"]


BAG = "/api/v1/bag-workouts"


def test_a_bag_workout_keeps_its_rounds_and_callouts(owner_client: TestClient):
    c = owner_client
    made = c.post(
        BAG,
        json={
            "name": "Boxing basics",
            "discipline": "muay_thai",
            "round_s": 180,
            "rest_s": 60,
            "rounds": [["jab", " cross, hook ", "  "], ["teep", "roundhouse"], []],
        },
    )
    assert made.status_code == 201, made.text
    workout = made.json()
    # Blank callouts go and the rest are trimmed; a round with none is timed only.
    assert workout["rounds"] == [["jab", "cross, hook"], ["teep", "roundhouse"], []]
    assert (workout["pace"], workout["callout_order"], workout["warning_s"]) == (
        "medium",
        "random",
        10,
    )

    changed = c.put(
        f"{BAG}/{workout['id']}",
        json={**workout, "pace": "fast", "callout_order": "in_order", "rounds": [["jab"]]},
    ).json()
    assert (changed["pace"], changed["callout_order"], changed["rounds"]) == (
        "fast",
        "in_order",
        [["jab"]],
    )
    assert [w["name"] for w in c.get(BAG).json()] == ["Boxing basics"]

    for bad in (
        {"name": "No rounds", "rounds": []},
        {"name": "Too short", "round_s": 5, "rounds": [[]]},
        {"name": "Odd pace", "pace": "blistering", "rounds": [[]]},
        {"name": "Long", "rounds": [["x" * 81]]},
    ):
        assert c.post(BAG, json=bad).status_code == 422, bad

    assert c.delete(f"{BAG}/{workout['id']}").status_code == 204
    assert c.get(BAG).json() == []
