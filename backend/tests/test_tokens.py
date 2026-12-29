import datetime as dt
import uuid

from fastapi.testclient import TestClient

from openvitae.models import AccessToken

from .conftest import OWNER

PASSWORD = OWNER["password"]


def make_token(client: TestClient, **body) -> dict:
    response = client.post(
        "/api/v1/tokens", json={"name": "Shortcut", "password": PASSWORD, **body}
    )
    assert response.status_code == 201, response.text
    return response.json()


def as_script(client: TestClient, method: str, url: str, token: str, **kwargs):
    """A request the way a script sends one: the token, and no cookie or CSRF header."""
    headers = {"Authorization": f"Bearer {token}"}
    return client.request(method, url, headers=headers, **kwargs)


def without_session(client: TestClient) -> TestClient:
    client.cookies.clear()
    client.headers.pop("X-Requested-With", None)
    return client


def test_making_a_token_needs_the_password_and_shows_it_once(owner_client: TestClient):
    c = owner_client
    wrong = c.post("/api/v1/tokens", json={"name": "X", "password": "not it"})
    assert wrong.status_code == 403
    made = make_token(c, scope="write", expires_in_days=90)
    assert made["token"].startswith("ovt_") and made["token"].startswith(made["prefix"])
    assert made["expires_at"] is not None and made["last_used_at"] is None
    (listed,) = c.get("/api/v1/tokens").json()
    assert "token" not in listed and listed["prefix"] == made["prefix"]


def test_tokens_read_and_write_without_a_browser_session(owner_client: TestClient):
    reader = make_token(owner_client, name="Read", scope="read")["token"]
    writer = make_token(owner_client, name="Write", scope="write")["token"]
    c = without_session(owner_client)
    assert c.get("/api/v1/activities").status_code == 401  # no cookie, no token

    assert as_script(c, "GET", "/api/v1/activities", reader).status_code == 200
    run = {"type": "run", "date": "2026-10-01", "distance_m": 5000}
    refused = as_script(c, "POST", "/api/v1/activities", reader, json=run)
    assert refused.status_code == 403 and "only read" in refused.text
    # Writing needs no CSRF header: a page on another site can't send this header.
    created = as_script(c, "POST", "/api/v1/activities", writer, json=run)
    assert created.status_code == 201, created.text
    assert as_script(c, "GET", "/api/v1/export", reader).status_code == 200
    assert as_script(c, "GET", "/api/v1/activities", "ovt_made-up").status_code == 401


def test_tokens_never_reach_sign_in_two_factor_or_token_settings(owner_client: TestClient):
    writer = make_token(owner_client, scope="write")["token"]
    c = without_session(owner_client)
    for method, url in [
        ("GET", "/api/v1/tokens"),
        ("POST", "/api/v1/tokens"),
        ("GET", "/api/v1/auth/me"),
        ("POST", "/api/v1/auth/password"),
        ("GET", "/api/v1/auth/2fa"),
        ("POST", "/api/v1/auth/2fa/disable"),
    ]:
        response = as_script(c, method, url, writer, json={})
        assert response.status_code == 403, (method, url, response.status_code)


def test_revoked_and_expired_tokens_stop_working(owner_client: TestClient):
    first = make_token(owner_client, name="First")
    second = make_token(owner_client, name="Second", expires_in_days=1)
    assert owner_client.delete(f"/api/v1/tokens/{first['id']}").status_code == 204
    with owner_client.app.state.session_factory() as db:
        token = db.get(AccessToken, uuid.UUID(second["id"]))
        token.expires_at = token.created_at - dt.timedelta(seconds=1)
        db.commit()
    c = without_session(owner_client)
    assert as_script(c, "GET", "/api/v1/activities", first["token"]).status_code == 401
    assert as_script(c, "GET", "/api/v1/activities", second["token"]).status_code == 401


def test_use_is_recorded_and_there_is_a_limit(owner_client: TestClient):
    made = make_token(owner_client)
    for i in range(19):
        make_token(owner_client, name=f"Spare {i}")
    too_many = owner_client.post("/api/v1/tokens", json={"name": "One more", "password": PASSWORD})
    assert too_many.status_code == 409
    as_script(owner_client, "GET", "/api/v1/profile", made["token"])
    listed = {t["id"]: t for t in owner_client.get("/api/v1/tokens").json()}
    assert listed[made["id"]]["last_used_at"] is not None


def test_assistant_tokens_get_kinds_of_data_and_only_reach_the_tools(owner_client: TestClient):
    c = owner_client
    kinds = {k["key"]: k["shared_at_first"] for k in c.get("/api/v1/tokens/kinds").json()}
    assert kinds == {
        "profile": True,
        "training": True,
        "body": True,
        "symptoms": False,
        "plans": True,
        "food": False,
    }
    at_first = make_token(c, name="Claude", scope="assistant")
    assert at_first["shared"] == ["profile", "training", "body", "plans"]
    chosen = make_token(c, name="Claude", scope="assistant", shared=["training", "food"])
    assert chosen["shared"] == ["training", "food"]
    assert make_token(c, scope="read", shared=["food"])["shared"] is None  # only for assistants
    unknown = {"name": "X", "password": PASSWORD, "scope": "assistant", "shared": ["secrets"]}
    assert c.post("/api/v1/tokens", json=unknown).status_code == 422

    refused = as_script(without_session(c), "GET", "/api/v1/activities", chosen["token"])
    assert refused.status_code == 403 and "/mcp" in refused.json()["detail"]


def test_wrong_passwords_for_a_token_count_toward_the_limit(owner_client: TestClient):
    c = owner_client
    for _ in range(10):
        assert c.post("/api/v1/tokens", json={"name": "X", "password": "not it"}).status_code == 403
    assert c.post("/api/v1/tokens", json={"name": "X", "password": PASSWORD}).status_code == 429


def test_a_new_password_revokes_the_tokens_unless_asked_not_to(owner_client: TestClient):
    first = make_token(owner_client)["token"]
    change = {"current_password": PASSWORD, "new_password": "another long password"}
    kept = owner_client.post("/api/v1/auth/password", json={**change, "revoke_tokens": False})
    assert kept.status_code == 204
    assert as_script(owner_client, "GET", "/api/v1/activities", first).status_code == 200

    # By default they go: whoever had the old password could have made one.
    back = {"current_password": "another long password", "new_password": PASSWORD}
    assert owner_client.post("/api/v1/auth/password", json=back).status_code == 204
    assert as_script(owner_client, "GET", "/api/v1/activities", first).status_code == 401
    assert owner_client.get("/api/v1/tokens").json() == []
