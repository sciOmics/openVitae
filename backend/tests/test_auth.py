from datetime import timedelta

from fastapi.testclient import TestClient
from sqlalchemy import update

from openvitae.models import AuthSession
from openvitae.models.base import utcnow

from .conftest import OWNER


def login(client: TestClient, username: str = OWNER["username"], password: str = OWNER["password"]):
    return client.post("/api/v1/auth/login", json={"username": username, "password": password})


def test_fresh_install_requires_setup(client: TestClient):
    response = client.get("/api/v1/auth/status")
    assert response.json() == {"setup_required": True, "user": None}


def test_setup_creates_owner_and_signs_in(client: TestClient):
    response = client.post("/api/v1/auth/setup", json={**OWNER, "username": "Owner"})
    assert response.status_code == 201
    assert response.json()["username"] == "owner"
    assert response.json()["is_owner"] is True

    status = client.get("/api/v1/auth/status").json()
    assert status["setup_required"] is False
    assert status["user"]["display_name"] == "Owner"
    assert client.get("/api/v1/auth/me").status_code == 200


def test_session_cookie_is_locked_down(client: TestClient):
    response = client.post("/api/v1/auth/setup", json=OWNER)
    cookie = response.headers["set-cookie"].lower()
    for flag in ("httponly", "secure", "samesite=lax", "path=/"):
        assert flag in cookie


def test_setup_only_allowed_once(owner_client: TestClient):
    response = owner_client.post("/api/v1/auth/setup", json={**OWNER, "username": "intruder"})
    assert response.status_code == 409


def test_setup_rejects_short_password(client: TestClient):
    response = client.post("/api/v1/auth/setup", json={**OWNER, "password": "too short"})
    assert response.status_code == 422


def test_logout_then_login_again(owner_client: TestClient):
    assert owner_client.post("/api/v1/auth/logout").status_code == 204
    assert owner_client.get("/api/v1/auth/me").status_code == 401

    assert login(owner_client, password="wrong password!").status_code == 401
    assert login(owner_client, username="OWNER").status_code == 200  # case-insensitive
    assert owner_client.get("/api/v1/auth/me").status_code == 200


def test_unknown_user_gets_the_same_error_as_a_wrong_password(owner_client: TestClient):
    unknown = login(owner_client, username="nobody")
    wrong = login(owner_client, password="wrong password!")
    assert unknown.status_code == wrong.status_code == 401
    assert unknown.json() == wrong.json()


def test_repeated_failures_are_throttled(owner_client: TestClient):
    for _ in range(10):
        assert login(owner_client, password="wrong password!").status_code == 401
    blocked = login(owner_client)  # even the right password is refused while throttled
    assert blocked.status_code == 429
    assert int(blocked.headers["retry-after"]) > 0


def test_state_changing_requests_need_the_csrf_header(owner_client: TestClient):
    request = owner_client.build_request("POST", "/api/v1/auth/logout")
    del request.headers["X-Requested-With"]
    response = owner_client.send(request)
    assert response.status_code == 403
    assert owner_client.get("/api/v1/auth/me").status_code == 200  # still signed in


def test_expired_session_is_rejected(owner_client: TestClient):
    with owner_client.app.state.session_factory() as db:
        db.execute(update(AuthSession).values(expires_at=utcnow() - timedelta(seconds=1)))
        db.commit()
    assert owner_client.get("/api/v1/auth/me").status_code == 401


def test_idle_session_is_rejected(owner_client: TestClient):
    with owner_client.app.state.session_factory() as db:
        db.execute(update(AuthSession).values(last_seen_at=utcnow() - timedelta(days=31)))
        db.commit()
    assert owner_client.get("/api/v1/auth/me").status_code == 401
