import stat

import pyotp
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select

from openvitae import cli
from openvitae.config import Settings, get_settings
from openvitae.models import User

from .conftest import CSRF_HEADER, OWNER

PASSWORD = OWNER["password"]


class Clock:
    def __init__(self) -> None:
        self.now = 1_800_000_000.0

    def advance(self, seconds: float = 30) -> None:
        self.now += seconds


@pytest.fixture
def clock(monkeypatch: pytest.MonkeyPatch) -> Clock:
    clock = Clock()
    monkeypatch.setattr("openvitae.totp._now", lambda: clock.now)
    return clock


def enable_two_factor(client: TestClient, clock: Clock) -> tuple[str, list[str]]:
    setup = client.post("/api/v1/auth/2fa/setup", json={"password": PASSWORD})
    assert setup.status_code == 200, setup.text
    secret = setup.json()["secret"]
    code = pyotp.TOTP(secret).at(clock.now)
    enabled = client.post("/api/v1/auth/2fa/enable", json={"code": code})
    assert enabled.status_code == 200, enabled.text
    return secret, enabled.json()["recovery_codes"]


def sign_in_with_password(client: TestClient):
    client.post("/api/v1/auth/logout")
    return client.post(
        "/api/v1/auth/login", json={"username": OWNER["username"], "password": PASSWORD}
    )


def submit_code(client: TestClient, code: str):
    return client.post("/api/v1/auth/login/2fa", json={"code": code})


def test_setup_needs_the_current_password(owner_client: TestClient):
    response = owner_client.post("/api/v1/auth/2fa/setup", json={"password": "not my password"})
    assert response.status_code == 403


def test_turning_on_two_factor(owner_client: TestClient, clock: Clock):
    setup = owner_client.post("/api/v1/auth/2fa/setup", json={"password": PASSWORD}).json()
    assert setup["qr_code"].startswith("data:image/svg+xml")
    assert setup["otpauth_uri"].startswith("otpauth://totp/openVitae:owner?")

    totp = pyotp.TOTP(setup["secret"])
    wrong = f"{(int(totp.at(clock.now)) + 1) % 1_000_000:06d}"
    rejected = owner_client.post("/api/v1/auth/2fa/enable", json={"code": wrong})
    assert rejected.status_code == 400

    enabled = owner_client.post("/api/v1/auth/2fa/enable", json={"code": totp.at(clock.now)})
    assert len(enabled.json()["recovery_codes"]) == 10
    status = owner_client.get("/api/v1/auth/2fa").json()
    assert status["enabled"] is True
    assert status["recovery_codes_remaining"] == 10
    assert owner_client.get("/api/v1/auth/me").json()["two_factor_enabled"] is True


def test_secret_is_encrypted_at_rest(owner_client: TestClient, clock: Clock, settings: Settings):
    secret, _ = enable_two_factor(owner_client, clock)
    with owner_client.app.state.session_factory() as db:
        stored = db.scalar(select(User.totp_secret))
    assert stored and secret not in stored
    key_file = settings.secrets_dir / "server.key"
    assert stat.S_IMODE(key_file.stat().st_mode) == 0o600


def test_sign_in_asks_for_a_code(owner_client: TestClient, clock: Clock):
    secret, _ = enable_two_factor(owner_client, clock)

    response = sign_in_with_password(owner_client)
    assert response.json() == {"user": None, "two_factor_required": True}
    assert owner_client.get("/api/v1/auth/me").status_code == 401  # not signed in yet

    clock.advance()
    signed_in = submit_code(owner_client, pyotp.TOTP(secret).at(clock.now))
    assert signed_in.status_code == 200
    assert signed_in.json()["user"]["username"] == "owner"
    assert owner_client.get("/api/v1/auth/me").status_code == 200


def test_a_code_cannot_be_used_twice(owner_client: TestClient, clock: Clock):
    secret, _ = enable_two_factor(owner_client, clock)
    clock.advance()
    code = pyotp.TOTP(secret).at(clock.now)
    sign_in_with_password(owner_client)
    assert submit_code(owner_client, code).status_code == 200

    sign_in_with_password(owner_client)
    assert submit_code(owner_client, code).status_code == 401


def test_recovery_codes_work_once(owner_client: TestClient, clock: Clock):
    _, recovery_codes = enable_two_factor(owner_client, clock)
    sloppy = recovery_codes[0].upper().replace("-", " ")  # case, spaces and dashes don't matter

    sign_in_with_password(owner_client)
    assert submit_code(owner_client, sloppy).status_code == 200
    assert owner_client.get("/api/v1/auth/2fa").json()["recovery_codes_remaining"] == 9

    sign_in_with_password(owner_client)
    assert submit_code(owner_client, recovery_codes[0]).status_code == 401


def test_code_step_needs_the_password_step_first(client: TestClient):
    response = submit_code(client, "123456")
    assert response.status_code == 401
    assert "Enter your password again" in response.json()["detail"]


def test_too_many_wrong_codes_restart_the_sign_in(owner_client: TestClient, clock: Clock):
    secret, _ = enable_two_factor(owner_client, clock)
    sign_in_with_password(owner_client)
    for _ in range(5):
        assert submit_code(owner_client, "00000000").status_code == 401
    clock.advance()
    late = submit_code(owner_client, pyotp.TOTP(secret).at(clock.now))
    assert late.status_code == 401
    assert "Enter your password again" in late.json()["detail"]


def test_wrong_codes_are_limited_per_day(owner_client: TestClient, clock: Clock):
    enable_two_factor(owner_client, clock)
    for _ in range(2):
        sign_in_with_password(owner_client)
        for _ in range(5):
            submit_code(owner_client, "00000000")
    sign_in_with_password(owner_client)
    assert submit_code(owner_client, "00000000").status_code == 429


def test_turning_off_needs_password_and_code(owner_client: TestClient, clock: Clock):
    secret, _ = enable_two_factor(owner_client, clock)
    clock.advance()
    code = pyotp.TOTP(secret).at(clock.now)

    wrong_password = owner_client.post(
        "/api/v1/auth/2fa/disable", json={"password": "not my password", "code": code}
    )
    assert wrong_password.status_code == 403
    wrong_code = owner_client.post(
        "/api/v1/auth/2fa/disable", json={"password": PASSWORD, "code": "00000000"}
    )
    assert wrong_code.status_code == 403
    turned_off = owner_client.post(
        "/api/v1/auth/2fa/disable", json={"password": PASSWORD, "code": code}
    )
    assert turned_off.status_code == 204

    assert sign_in_with_password(owner_client).json()["user"]["two_factor_enabled"] is False


def test_new_recovery_codes_replace_the_old_ones(owner_client: TestClient, clock: Clock):
    secret, old_codes = enable_two_factor(owner_client, clock)
    clock.advance()
    response = owner_client.post(
        "/api/v1/auth/2fa/recovery-codes",
        json={"password": PASSWORD, "code": pyotp.TOTP(secret).at(clock.now)},
    )
    new_codes = response.json()["recovery_codes"]
    assert len(new_codes) == 10 and not set(new_codes) & set(old_codes)

    sign_in_with_password(owner_client)
    assert submit_code(owner_client, old_codes[1]).status_code == 401
    assert submit_code(owner_client, new_codes[1]).status_code == 200


def test_turning_on_signs_out_other_browsers(owner_client: TestClient, clock: Clock):
    other = TestClient(owner_client.app, base_url="https://testserver", headers=CSRF_HEADER)
    other.post("/api/v1/auth/login", json={"username": "owner", "password": PASSWORD})
    assert other.get("/api/v1/auth/me").status_code == 200

    enable_two_factor(owner_client, clock)
    assert other.get("/api/v1/auth/me").status_code == 401
    assert owner_client.get("/api/v1/auth/me").status_code == 200


def test_changing_the_password(owner_client: TestClient):
    other = TestClient(owner_client.app, base_url="https://testserver", headers=CSRF_HEADER)
    other.post("/api/v1/auth/login", json={"username": "owner", "password": PASSWORD})

    new_password = "an even longer passphrase"
    wrong = owner_client.post(
        "/api/v1/auth/password",
        json={"current_password": "not my password", "new_password": new_password},
    )
    assert wrong.status_code == 403
    changed = owner_client.post(
        "/api/v1/auth/password",
        json={"current_password": PASSWORD, "new_password": new_password},
    )
    assert changed.status_code == 204
    assert other.get("/api/v1/auth/me").status_code == 401  # other browsers signed out
    assert owner_client.get("/api/v1/auth/me").status_code == 200

    owner_client.post("/api/v1/auth/logout")
    login = owner_client.post(
        "/api/v1/auth/login", json={"username": "owner", "password": new_password}
    )
    assert login.status_code == 200


def test_cli_can_turn_off_two_factor(
    owner_client: TestClient, clock: Clock, settings: Settings, monkeypatch: pytest.MonkeyPatch
):
    enable_two_factor(owner_client, clock)
    monkeypatch.setenv("OPENVITAE_DATA_DIR", str(settings.data_dir))
    get_settings.cache_clear()
    try:
        assert cli.main(["disable-2fa", "owner"]) == 0
    finally:
        get_settings.cache_clear()
    assert owner_client.get("/api/v1/auth/me").status_code == 401  # signed out everywhere
    assert sign_in_with_password(owner_client).json()["two_factor_required"] is False
