"""More than one person on a server: invites, password resets, turning accounts off, deleting
them, and which addresses a person other than the owner may use."""

from datetime import timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select, update

from openvitae.models import AccountLink, Activity, User
from openvitae.models.base import utcnow
from openvitae.outgoing import is_public

from .conftest import CSRF_HEADER, OWNER

PASSWORD = "another long passphrase"


def new_client(owner_client: TestClient) -> TestClient:
    """Another browser on the same server."""
    return TestClient(owner_client.app, base_url="https://testserver", headers=CSRF_HEADER)


def invite(owner_client: TestClient, name: str | None = "Sam") -> str:
    response = owner_client.post("/api/v1/people/invites", json={"name": name})
    assert response.status_code == 201, response.text
    return response.json()["token"]


def join(owner_client: TestClient, username: str = "sam") -> TestClient:
    """A second person, invited by the owner and signed in."""
    client = new_client(owner_client)
    response = client.post(
        "/api/v1/auth/join",
        json={
            "token": invite(owner_client),
            "username": username,
            "display_name": username.title(),
            "password": PASSWORD,
            "timezone": "Europe/London",
        },
    )
    assert response.status_code == 201, response.text
    return client


def db_of(client: TestClient):
    return client.app.state.session_factory()


def person_id(owner_client: TestClient, username: str) -> str:
    people = owner_client.get("/api/v1/people").json()
    return next(p["id"] for p in people if p["username"] == username)


def test_an_invite_makes_one_account_and_signs_it_in(owner_client: TestClient):
    token = invite(owner_client)
    links = owner_client.get("/api/v1/people/links").json()
    assert [(link["kind"], link["name"]) for link in links] == [("invite", "Sam")]
    assert "token" not in links[0]  # shown once, when it's made

    sam = new_client(owner_client)
    check = sam.post("/api/v1/auth/links/check", json={"token": token})
    assert check.json() == {"kind": "invite", "username": None, "from_name": "Owner"}
    body = {"token": token, "username": "Sam", "display_name": "Sam", "password": PASSWORD}
    joined = sam.post("/api/v1/auth/join", json=body)
    assert joined.status_code == 201, joined.text
    assert joined.json()["username"] == "sam"
    assert joined.json()["is_owner"] is False
    me = sam.get("/api/v1/auth/status").json()["user"]
    assert me["username"] == "sam"
    # A new account starts like the owner's did: a profile and the starter exercises.
    assert sam.get("/api/v1/profile").json()["timezone"]
    assert len(sam.get("/api/v1/exercises").json()) > 10

    # Used once.
    again = new_client(owner_client).post("/api/v1/auth/join", json={**body, "username": "sam2"})
    assert again.status_code == 404
    assert owner_client.get("/api/v1/people/links").json() == []
    people = owner_client.get("/api/v1/people").json()
    assert [(p["username"], p["is_owner"]) for p in people] == [("owner", True), ("sam", False)]


def test_an_invite_cant_take_a_username_or_outlive_its_days(owner_client: TestClient):
    token = invite(owner_client)
    client = new_client(owner_client)
    body = {"token": token, "username": "OWNER", "display_name": "X", "password": PASSWORD}
    assert client.post("/api/v1/auth/join", json=body).status_code == 409
    # The taken name didn't use the invite up.
    assert client.post("/api/v1/auth/links/check", json={"token": token}).status_code == 200

    with db_of(owner_client) as db:
        db.execute(update(AccountLink).values(expires_at=utcnow() - timedelta(minutes=1)))
        db.commit()
    expired = client.post("/api/v1/auth/join", json={**body, "username": "sam"})
    assert expired.status_code == 404
    assert "expired" in expired.json()["detail"]
    assert client.post("/api/v1/auth/links/check", json={"token": "made-up"}).status_code == 404


def test_only_the_owner_sees_and_manages_people(owner_client: TestClient):
    sam = join(owner_client)
    assert sam.get("/api/v1/people").status_code == 403
    assert sam.post("/api/v1/people/invites", json={}).status_code == 403
    owner_id = person_id(owner_client, "owner")
    assert sam.patch(f"/api/v1/people/{owner_id}", json={"disabled": True}).status_code == 403
    # Nor on themselves, from the owner's side.
    response = owner_client.patch(f"/api/v1/people/{owner_id}", json={"disabled": True})
    assert response.status_code == 409


def test_someone_invited_starts_with_a_few_things_shown(owner_client: TestClient):
    profile = join(owner_client).get("/api/v1/profile").json()
    assert "garmin" in profile["hidden_features"] and "food" not in profile["hidden_features"]
    assert profile["hidden_metrics"] == ["body_fat", "waist"]


def test_an_invite_can_be_withdrawn(owner_client: TestClient):
    token = invite(owner_client)
    link_id = owner_client.get("/api/v1/people/links").json()[0]["id"]
    assert owner_client.delete(f"/api/v1/people/links/{link_id}").status_code == 204
    response = new_client(owner_client).post("/api/v1/auth/links/check", json={"token": token})
    assert response.status_code == 404


def test_an_account_turned_off_cant_sign_in_or_use_its_tokens(owner_client: TestClient):
    sam = join(owner_client)
    token = sam.post(
        "/api/v1/tokens", json={"name": "script", "scope": "read", "password": PASSWORD}
    ).json()["token"]
    sam_id = person_id(owner_client, "sam")

    off = owner_client.patch(f"/api/v1/people/{sam_id}", json={"disabled": True})
    assert off.json()["disabled"] is True
    assert sam.get("/api/v1/activities").status_code == 401  # signed out
    script = new_client(owner_client)
    headers = {"Authorization": f"Bearer {token}"}
    assert script.get("/api/v1/activities", headers=headers).status_code == 401
    login = script.post("/api/v1/auth/login", json={"username": "sam", "password": PASSWORD})
    assert login.status_code == 403
    assert "turned off" in login.json()["detail"]

    owner_client.patch(f"/api/v1/people/{sam_id}", json={"disabled": False})
    login = script.post("/api/v1/auth/login", json={"username": "sam", "password": PASSWORD})
    assert login.status_code == 200
    assert script.get("/api/v1/activities", headers=headers).status_code == 200


def test_a_reset_link_sets_a_new_password_and_can_turn_two_factor_off(owner_client: TestClient):
    sam = join(owner_client)
    sam_id = person_id(owner_client, "sam")
    with db_of(owner_client) as db:
        db.execute(update(User).where(User.username == "sam").values(totp_enabled_at=utcnow()))
        db.commit()

    first = owner_client.post(f"/api/v1/people/{sam_id}/reset", json={}).json()["token"]
    made = owner_client.post(f"/api/v1/people/{sam_id}/reset", json={"clear_two_factor": True})
    token = made.json()["token"]
    assert made.json()["username"] == "sam"
    # The newer link replaces the first.
    browser = new_client(owner_client)
    assert browser.post("/api/v1/auth/links/check", json={"token": first}).status_code == 404
    check = browser.post("/api/v1/auth/links/check", json={"token": token}).json()
    assert check["kind"] == "reset"
    assert check["username"] == "sam"
    # A reset isn't an invite.
    body = {"token": token, "username": "x-sam", "display_name": "X", "password": PASSWORD}
    assert browser.post("/api/v1/auth/join", json=body).status_code == 404

    new = "a brand new passphrase"
    assert (
        browser.post("/api/v1/auth/reset", json={"token": token, "password": new}).status_code
        == 204
    )
    assert sam.get("/api/v1/activities").status_code == 401  # signed out everywhere
    old = browser.post("/api/v1/auth/login", json={"username": "sam", "password": PASSWORD})
    assert old.status_code == 401
    signed_in = browser.post("/api/v1/auth/login", json={"username": "sam", "password": new})
    assert signed_in.json()["two_factor_required"] is False
    assert signed_in.json()["user"]["two_factor_enabled"] is False
    again = browser.post("/api/v1/auth/reset", json={"token": token, "password": new})
    assert again.status_code == 404


def test_deleting_an_account_takes_its_data_and_files(owner_client: TestClient, settings):
    sam = join(owner_client)
    sam_id = person_id(owner_client, "sam")
    activity = {"date": "2026-12-01", "type": "run", "duration_s": 1800, "distance_m": 5000}
    assert sam.post("/api/v1/activities", json=activity).status_code == 201
    assert owner_client.post("/api/v1/activities", json=activity).status_code == 201
    files = settings.files_dir / sam_id / "2026"
    files.mkdir(parents=True)
    (files / "run.fit").write_bytes(b"x")

    wrong = owner_client.request(
        "DELETE", f"/api/v1/people/{sam_id}", json={"password": "not my password"}
    )
    assert wrong.status_code == 403
    gone = owner_client.request(
        "DELETE", f"/api/v1/people/{sam_id}", json={"password": OWNER["password"]}
    )
    assert gone.status_code == 204, gone.text

    assert [p["username"] for p in owner_client.get("/api/v1/people").json()] == ["owner"]
    assert not (settings.files_dir / sam_id).exists()
    with db_of(owner_client) as db:
        owners = db.scalars(select(Activity.user_id)).all()
    assert len(owners) == 1  # the owner's run is still there
    assert sam.get("/api/v1/activities").status_code == 401


LOCAL_MODEL = {"provider": "openai", "base_url": "http://127.0.0.1:11434/v1", "model": "llama"}


def test_only_the_owner_and_those_it_allows_reach_the_servers_own_network(
    owner_client: TestClient,
):
    assert owner_client.put("/api/v1/coach/settings", json=LOCAL_MODEL).status_code == 200
    sam = join(owner_client)
    refused = sam.put("/api/v1/coach/settings", json=LOCAL_MODEL)
    assert refused.status_code == 422
    assert "own network" in refused.json()["detail"]
    topic = {"channel": "ntfy", "url": "http://192.168.1.5/topic"}
    assert sam.put("/api/v1/notifications", json=topic).status_code == 422
    apprise = {"channel": "apprise", "apprise_url": "json://192.168.1.5"}
    assert sam.put("/api/v1/notifications", json=apprise).status_code == 422
    public = {**LOCAL_MODEL, "base_url": "https://1.1.1.1/v1"}  # a literal public address
    assert sam.put("/api/v1/coach/settings", json=public).status_code == 200

    sam_id = person_id(owner_client, "sam")
    allowed = owner_client.patch(f"/api/v1/people/{sam_id}", json={"local_network": True})
    assert allowed.json()["local_network"] is True
    assert sam.put("/api/v1/coach/settings", json=LOCAL_MODEL).status_code == 200


@pytest.mark.parametrize(
    ("address", "public"),
    [
        ("8.8.8.8", True),
        ("2606:4700:4700::1111", True),
        ("127.0.0.1", False),
        ("10.1.2.3", False),
        ("172.16.0.1", False),
        ("192.168.1.20", False),
        ("169.254.169.254", False),  # cloud metadata
        ("100.64.0.1", False),  # carrier-grade NAT, Tailscale
        ("0.0.0.0", False),
        ("::1", False),
        ("fe80::1%en0", False),
        ("fd00::1", False),
        ("::ffff:192.168.1.1", False),
        ("224.0.0.1", False),
    ],
)
def test_which_addresses_are_public(address: str, public: bool):
    assert is_public(address) is public


def test_the_terms_are_agreed_once_when_joining_or_at_the_next_visit(owner_client: TestClient):
    # The owner's setup didn't agree (the tests' setup leaves it out): asked at the next visit.
    assert owner_client.get("/api/v1/auth/me").json()["terms_accepted"] is False
    response = owner_client.post("/api/v1/auth/terms")
    assert response.status_code == 200, response.text
    assert response.json()["terms_accepted"] is True
    with db_of(owner_client) as db:
        owner = db.scalar(select(User).where(User.username == "owner"))
        assert owner.terms_version == 1 and owner.terms_accepted_at is not None

    # Agreed in the invite's form: not asked again.
    client = new_client(owner_client)
    response = client.post(
        "/api/v1/auth/join",
        json={
            "token": invite(owner_client),
            "username": "kim",
            "display_name": "Kim",
            "password": PASSWORD,
            "accept_terms": True,
        },
    )
    assert response.status_code == 201, response.text
    assert response.json()["terms_accepted"] is True

    # New terms: everyone is asked again.
    with db_of(owner_client) as db:
        db.execute(update(User).values(terms_version=0))
        db.commit()
    assert client.get("/api/v1/auth/me").json()["terms_accepted"] is False
