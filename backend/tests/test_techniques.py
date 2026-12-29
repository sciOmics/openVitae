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
