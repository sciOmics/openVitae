import logging
import re
from datetime import timedelta

from fastapi.testclient import TestClient
from sqlalchemy import update

from openvitae import security
from openvitae.main import create_app
from openvitae.models import AuthSession
from openvitae.models.base import utcnow
from openvitae.security import DEVICE_COOKIE, LoginThrottle

from .conftest import CSRF_HEADER, OWNER, SETUP_CODE, make_settings, migrated


def login(client: TestClient, username: str = OWNER["username"], password: str = OWNER["password"]):
    return client.post("/api/v1/auth/login", json={"username": username, "password": password})


def test_fresh_install_requires_setup(client: TestClient):
    response = client.get("/api/v1/auth/status")
    assert response.json() == {"setup_required": True, "user": None}


def test_setup_creates_owner_and_signs_in(client: TestClient):
    response = client.post(
        "/api/v1/auth/setup", json={**OWNER, "username": "Owner", "accept_terms": True}
    )
    assert response.status_code == 201
    assert response.json()["username"] == "owner"
    assert response.json()["is_owner"] is True
    assert response.json()["terms_accepted"] is True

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


def test_setup_needs_the_code_from_the_servers_log(client: TestClient):
    wrong = client.post("/api/v1/auth/setup", json={**OWNER, "setup_code": "guess-guess"})
    assert wrong.status_code == 403 and "server's log" in wrong.json()["detail"]
    assert client.get("/api/v1/auth/status").json()["setup_required"] is True
    for _ in range(9):
        client.post("/api/v1/auth/setup", json={**OWNER, "setup_code": "guess-guess"})
    assert client.post("/api/v1/auth/setup", json=OWNER).status_code == 429  # no more guessing
    client.app.state.login_throttle_by_ip.reset("testclient")
    typed = {**OWNER, "setup_code": SETUP_CODE.upper().replace("-", " ")}  # as copied by hand
    assert client.post("/api/v1/auth/setup", json=typed).status_code == 201


def test_without_a_setup_code_one_is_made_and_logged(tmp_path, caplog):
    settings = migrated(make_settings(tmp_path / "data", setup_code=None))
    app = create_app(settings)
    with caplog.at_level(logging.WARNING, logger="openvitae.main"), TestClient(app) as client:
        code = client.app.state.setup_code
    assert re.fullmatch(r"[a-z2-9]{5}-[a-z2-9]{5}", code)
    assert any(code in record.getMessage() for record in caplog.records)


def elsewhere(client: TestClient, address: str) -> TestClient:
    """A browser on another device, at another address, using the same server."""
    return TestClient(
        client.app, base_url="https://testserver", headers=CSRF_HEADER, client=(address, 4000)
    )


def test_someone_elses_guesses_cant_lock_out_a_known_device(owner_client: TestClient):
    assert owner_client.cookies.get(DEVICE_COOKIE)  # signed in here before (at setup)
    guesser = elsewhere(owner_client, "2001:db8::66")
    for _ in range(10):
        assert login(guesser, password="wrong password!").status_code == 401
    assert login(guesser).status_code == 429  # that device is blocked, right password or not
    # So is any device that hasn't signed in before, wherever it is...
    assert login(elsewhere(owner_client, "2001:db8::77")).status_code == 429
    # ...but not one that has.
    assert login(owner_client).status_code == 200

    # A known device's own failures still count, on their own.
    for _ in range(10):
        assert login(owner_client, password="wrong password!").status_code == 401
    assert login(owner_client).status_code == 429


def test_a_link_from_the_server_lets_a_new_device_in_while_guesses_hold_up_the_rest(
    owner_client: TestClient,
):
    guesser = elsewhere(owner_client, "2001:db8::66")
    for _ in range(10):
        login(guesser, password="wrong password!")
    new_phone = elsewhere(owner_client, "2001:db8::77")
    assert login(new_phone).status_code == 429

    secrets_dir = owner_client.app.state.settings.secrets_dir
    # Expired, for someone else, or altered: no use.
    late = security.new_trust_link_token(secrets_dir, "owner", now=0)
    other = security.new_trust_link_token(secrets_dir, "someone")
    for name, token in (("owner", late), ("owner", other), ("owner", "9" * 12 + ".x")):
        refused = new_phone.get("/api/v1/auth/trust-device", params={"user": name, "token": token})
        assert refused.status_code == 400

    token = security.new_trust_link_token(secrets_dir, "owner")
    opened = new_phone.get(
        "/api/v1/auth/trust-device",
        params={"user": "Owner", "token": token},
        follow_redirects=False,
    )
    assert opened.status_code == 303 and opened.headers["location"] == "/"
    assert new_phone.cookies.get(DEVICE_COOKIE)
    # Still the password: the link only takes it out of the queue.
    assert login(new_phone, password="wrong password!").status_code == 401
    assert login(new_phone).status_code == 200


def test_a_device_cookie_counts_only_as_made_for_its_account(owner_client: TestClient):
    cookie = owner_client.cookies.get(DEVICE_COOKIE)
    tries = (("owner", cookie.replace(".", ".0", 1), "::66"), ("someone", cookie, "::67"))
    for name, value, address in tries:
        guesser = elsewhere(owner_client, f"2001:db8{address}")
        guesser.cookies.set(DEVICE_COOKIE, value, domain="testserver", path="/api")
        for _ in range(10):  # a forged cookie, or a real one for another account
            login(guesser, username=name, password="wrong password!")
        # Counted with every other device, which is now blocked for that account.
        assert login(elsewhere(owner_client, "2001:db8::77"), username=name).status_code == 429


def test_the_throttle_forgets_what_it_no_longer_needs(monkeypatch):
    now = [1000.0]
    monkeypatch.setattr(security.time, "monotonic", lambda: now[0])
    throttle = LoginThrottle(max_failures=2, window_seconds=60)
    for n in range(50):
        assert throttle.retry_after(f"nobody-{n}") is None  # asking keeps nothing
    throttle.record_failure("guessed")
    assert len(throttle._failures) == 1
    now[0] += 61
    assert throttle.retry_after("guessed") is None
    assert throttle._failures == {}

    monkeypatch.setattr(LoginThrottle, "SWEEP_ABOVE", 10)
    for n in range(10):
        throttle.record_failure(f"name-{n}")
    now[0] += 61
    throttle.record_failure("one-more")  # past the limit: the expired ones are dropped
    assert list(throttle._failures) == ["one-more"]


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


def test_attempts_at_the_same_moment_count_before_the_check():
    from openvitae.security import LoginThrottle

    throttle = LoginThrottle(max_failures=3, window_seconds=60)
    # Three begin at once, before any is checked: a fourth has to wait.
    assert [throttle.begin("ip") for _ in range(3)] == [None, None, None]
    assert throttle.begin("ip") is not None
    throttle.forgive("ip")  # one was right after all
    assert throttle.begin("ip") is None
