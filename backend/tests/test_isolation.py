"""One person's data is theirs alone. With a second account on the server, every endpoint that
takes an id is tried with each of the first account's records, and every list is read, as the
second person: nothing of the first may come back, and nothing of it may change."""

import re
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select

from openvitae.models import CustomActivityType, CustomMetric
from openvitae.models.base import Base

from .conftest import CSRF_HEADER
from .recordings import fit_activity
from .test_people import join
from .test_portability import seed_everything
from .test_push import Browser, turn_on

PARAM = re.compile(r"{(\w+)}")
# Query values that every list can take, so those needing a range answer with data.
RANGE = {"start": "2020-01-01", "end": "2030-12-31", "days": "3650"}


def seed_more(client: TestClient) -> None:
    """What seed_everything leaves out: a recording, a meal photo, own types and measurements,
    barcodes, an access token and a device with notifications."""
    fit = fit_activity()
    response = client.post("/api/v1/activity-files", files=[("files", ("run.fit", fit))])
    assert response.status_code == 200, response.text
    client.post("/api/v1/activity-types", json={"name": "Rock climbing"})
    client.post(
        "/api/v1/metrics",
        json={"name": "Grip strength", "unit": "kg", "category": "other", "decimals": 1},
    )
    client.post("/api/v1/foods", json={"name": "Bar", "calories": 200, "barcode": "4006381333931"})
    client.post("/api/v1/supplements", json={"name": "Zinc", "barcode": "5000112637922"})
    from .test_meal_photos import jpeg

    photo = client.post(
        "/api/v1/meal-photos",
        data={"date": "2026-10-09", "meal": "lunch"},
        files={"photo": ("lunch.jpg", jpeg(), "image/jpeg")},
    )
    assert photo.status_code in (200, 201), photo.text
    token = {"name": "script", "scope": "read", "password": "correct horse battery"}
    assert client.post("/api/v1/tokens", json=token).status_code == 201
    turn_on(client, Browser())


def snapshot(client: TestClient) -> dict[str, set[str]]:
    """Every row of every table, as text."""
    with client.app.state.session_factory() as db:
        return {
            table.name: {repr(tuple(row)) for row in db.execute(table.select())}
            for table in Base.metadata.sorted_tables
        }


def ids_of(client: TestClient) -> dict[str, list[str]]:
    """Each table's ids, keyed by table."""
    found: dict[str, list[str]] = {}
    with client.app.state.session_factory() as db:
        for table in Base.metadata.sorted_tables:
            if "id" in table.c:
                found[table.name] = [str(i) for i in db.execute(select(table.c.id)).scalars()]
    return {name: ids for name, ids in found.items() if ids}


def operations(client: TestClient) -> list[tuple[str, str, list[str]]]:
    spec = client.app.openapi()
    return [
        (method.upper(), path, PARAM.findall(path))
        for path, ops in spec["paths"].items()
        for method in ops
    ]


@pytest.fixture
def two_people(owner_client: TestClient, monkeypatch: pytest.MonkeyPatch):
    owner_client.app.state.food_lookup_get = lambda *args, **kwargs: None
    seed_everything(owner_client)
    seed_more(owner_client)
    before = snapshot(owner_client)
    theirs = ids_of(owner_client)
    with owner_client.app.state.session_factory() as db:
        keys = [*db.scalars(select(CustomActivityType.key)), *db.scalars(select(CustomMetric.key))]
    joined = join(owner_client)
    # A server error is a finding like any other, not the end of the run.
    sam = TestClient(
        owner_client.app,
        base_url="https://testserver",
        headers=CSRF_HEADER,
        cookies=joined.cookies,
        raise_server_exceptions=False,
    )
    return owner_client, sam, before, theirs, keys


# Bodies for writes that need one, so a refusal comes from whose record it is rather than from
# an empty body. Each is shown to work on the second person's own record (see the end).
BODIES: dict[tuple[str, str], Any] = {
    ("PUT", "/api/v1/recipes/{recipe_id}"): {
        "name": "Mine",
        "makes": 1,
        "ingredients": [{"name": "Milk", "calories": 100}],
    },
    ("PUT", "/api/v1/saved-meals/{meal_id}"): {
        "name": "Mine",
        "items": [{"name": "Coffee", "calories": 5}],
    },
    ("PUT", "/api/v1/session-plans/{plan_id}"): {"name": "Mine", "items": []},
    ("PUT", "/api/v1/technique-systems/{system_id}"): {"name": "Mine", "steps": []},
    ("PUT", "/api/v1/bag-workouts/{workout_id}"): {"name": "Mine", "rounds": [["jab"]]},
    ("PUT", "/api/v1/templates/{template_id}"): {"name": "Mine", "kind": "strength", "items": []},
    ("PUT", "/api/v1/workouts/{activity_id}/sets"): [],
    ("PUT", "/api/v1/activities/{activity_id}/techniques"): [],
    ("POST", "/api/v1/activities/{activity_id}/fuel"): {"name": "Gel", "carbs_g": 20},
    ("POST", "/api/v1/coach/pending/{pending_id}"): {"choice": "deny"},
}


def test_nobody_reaches_anyone_elses_records(two_people):
    owner, sam, before, theirs, keys = two_people
    sam_activity = sam.post(
        "/api/v1/activities", json={"type": "strength", "date": "2026-10-01", "duration_s": 600}
    ).json()["id"]
    sam_gear = sam.post("/api/v1/gear", json={"name": "Sam's shoes"}).json()["id"]
    # One record of each kind is tried; any of them showing up anywhere is a leak.
    every_id = [ids[0] for ids in theirs.values()]
    secrets = {i for ids in theirs.values() for i in ids}

    def leaks(text: str) -> list[str]:
        return [i for i in secrets if i in text]

    failures: list[str] = []
    tried = 0
    for method, path, params in operations(sam):
        if not params or path.startswith("/api/v1/people"):
            continue  # lists are read below; people are the owner's (tested in test_people)
        if params == ["key"]:
            candidates = [{"key": key} for key in keys]
        elif params == ["item"]:  # what Garmin brings in: one's own, by name
            candidates = [{"item": "stress"}, {"item": "race_predictions"}]
        elif params == ["barcode"]:
            candidates = [{"barcode": "4006381333931"}, {"barcode": "5000112637922"}]
        elif len(params) == 2:  # a record of the second person's, and one of the first's in it
            candidates = [{params[0]: sam_activity, params[1]: i} for i in every_id]
            candidates += [{params[0]: i, params[1]: j} for i in every_id for j in every_id[:5]]
        else:
            candidates = [{params[0]: i} for i in every_id]
        body = BODIES.get((method, path), {} if method in ("PATCH", "PUT", "POST") else None)
        if (method, path) == ("POST", "/api/v1/gear/{gear_id}/merge"):
            body = {"into": sam_gear}
        for values in candidates:
            url = PARAM.sub(lambda m, v=values: v[m.group(1)], path)
            response = sam.request(
                method, url, json=body, params=RANGE if method == "GET" else None
            )
            tried += 1
            if params == ["barcode"]:  # a lookup elsewhere may answer; theirs mustn't
                ok = not leaks(response.text)
            else:
                ok = response.status_code >= 400 and not leaks(response.text)
            if not ok:
                failures.append(f"{method} {url}: {response.status_code} {response.text[:200]}")
    assert not failures, "\n".join(failures[:30])
    assert tried > 1000

    # Lists, reports and everything else that takes no id.
    for method, path, params in operations(sam):
        if method != "GET" or params or path.startswith("/api/v1/people"):
            continue
        response = sam.get(path, params=RANGE)
        if found := leaks(response.text):
            failures.append(f"GET {path}: shows {found[:3]}")
    assert not failures, "\n".join(failures[:30])

    # Nothing of the first person's changed.
    after = snapshot(owner)
    changed = {name: rows - after[name] for name, rows in before.items() if rows - after[name]}
    assert not changed, changed

    # The bodies above are ones that work, on the second person's own records.
    template = sam.post(
        "/api/v1/templates", json={"name": "Sam's", "kind": "strength", "items": []}
    ).json()
    recipe = sam.post("/api/v1/recipes", json=BODIES[("PUT", "/api/v1/recipes/{recipe_id}")])
    meal = sam.post("/api/v1/saved-meals", json=BODIES[("PUT", "/api/v1/saved-meals/{meal_id}")])
    plan = sam.post("/api/v1/session-plans", json={"name": "Sam's", "items": []})
    system = sam.post("/api/v1/technique-systems", json={"name": "Sam's", "steps": []})
    bag = sam.post("/api/v1/bag-workouts", json={"name": "Sam's", "rounds": [["teep"]]})
    own = {
        "/api/v1/recipes/{recipe_id}": recipe.json()["id"],
        "/api/v1/saved-meals/{meal_id}": meal.json()["id"],
        "/api/v1/session-plans/{plan_id}": plan.json()["id"],
        "/api/v1/technique-systems/{system_id}": system.json()["id"],
        "/api/v1/bag-workouts/{workout_id}": bag.json()["id"],
        "/api/v1/templates/{template_id}": template["id"],
        "/api/v1/workouts/{activity_id}/sets": sam_activity,
        "/api/v1/activities/{activity_id}/techniques": sam_activity,
        "/api/v1/activities/{activity_id}/fuel": sam_activity,
    }
    for (method, path), body in BODIES.items():
        if path not in own:
            continue
        url = PARAM.sub(own[path], path)
        response = sam.request(method, url, json=body)
        assert response.status_code < 300, f"{method} {url}: {response.text}"
    other = sam.post("/api/v1/gear", json={"name": "Old shoes"}).json()["id"]
    merged = sam.post(f"/api/v1/gear/{other}/merge", json={"into": sam_gear})
    assert merged.status_code < 300, merged.text


def test_the_second_person_starts_with_nothing_of_the_firsts(two_people):
    _, sam, _, _, _ = two_people
    for path in ("/api/v1/activities", "/api/v1/gear", "/api/v1/races", "/api/v1/foods"):
        assert sam.get(path).json() == [], path
    names = [t["name"] for t in sam.get("/api/v1/activity-types").json()]
    assert "Rock climbing" not in names
