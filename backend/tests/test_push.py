"""The app's own notifications (Web Push): turning them on for a device, what goes to the push
service, and devices whose subscriptions have ended."""

import base64
import datetime as dt
import io
import json
import os
import time
import urllib.error
import urllib.request
from types import SimpleNamespace

import http_ece
import pytest
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.asymmetric.utils import encode_dss_signature
from fastapi.testclient import TestClient

from openvitae import outgoing
from openvitae.api.push import device_label
from openvitae.services import push
from openvitae.services.notify import run_notifications

from .conftest import OWNER

ENDPOINT = "https://push.example.net/send/made-up-subscription"
APP = "https://fitness.example.com"
FIREFOX_ON_ANDROID = "Mozilla/5.0 (Android; Mobile; rv:131.0) Gecko/131.0 Firefox/131.0"


def b64(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode()


def unb64(text: str) -> bytes:
    return base64.urlsafe_b64decode(text + "=" * (-len(text) % 4))


class Browser:
    """A browser's side of a subscription: its keys, and what it reads from a message."""

    def __init__(self, endpoint: str = ENDPOINT) -> None:
        self.endpoint = endpoint
        self.key = ec.generate_private_key(ec.SECP256R1())
        self.secret = os.urandom(16)

    def subscription(self) -> dict:
        point = self.key.public_key().public_bytes(
            serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint
        )
        keys = {"p256dh": b64(point), "auth": b64(self.secret)}
        return {"endpoint": self.endpoint, "expirationTime": None, "keys": keys}

    def device(self) -> push.Device:
        keys = self.subscription()["keys"]
        return push.Device(self.endpoint, keys["p256dh"], keys["auth"], APP)

    def read(self, body: bytes) -> dict:
        plain = http_ece.decrypt(
            body, private_key=self.key, auth_secret=self.secret, version="aes128gcm"
        )
        return json.loads(plain)


class PushService:
    """Stands in for Apple's, Google's or Mozilla's: keeps what it's sent, and answers each
    endpoint with the statuses given for it, in turn (201 once they run out)."""

    def __init__(self) -> None:
        self.delivered: list[urllib.request.Request] = []
        self.answers: dict[str, list[int]] = {}

    def __call__(self, request: urllib.request.Request, timeout: float) -> io.BytesIO:
        answers = self.answers.get(request.full_url) or [201]
        answer = answers.pop(0) if len(answers) > 1 else answers[0]
        if answer >= 400:
            body = io.BytesIO(b"made-up refusal")
            raise urllib.error.HTTPError(request.full_url, answer, "Refused", None, body)  # type: ignore[arg-type]
        self.delivered.append(request)
        return io.BytesIO(b"")


@pytest.fixture
def service(monkeypatch: pytest.MonkeyPatch) -> PushService:
    fake = PushService()
    # Requests to the push service go through openvitae.outgoing, which doesn't follow redirects.
    monkeypatch.setattr(outgoing, "_staying", SimpleNamespace(open=fake))
    return fake


def turn_on(client: TestClient, browser: Browser) -> dict:
    headers = {"Origin": APP, "User-Agent": FIREFOX_ON_ANDROID}
    response = client.post("/api/v1/push/devices", json=browser.subscription(), headers=headers)
    assert response.status_code == 201, response.text
    return response.json()


def headers_of(request: urllib.request.Request) -> dict[str, str]:
    return {name.lower(): value for name, value in request.header_items()}


def vapid_claims(authorization: str, public_key: str) -> dict:
    """What a VAPID header claims, once its signature is checked against the server's key."""
    fields = dict(part.split("=", 1) for part in authorization.removeprefix("vapid ").split(", "))
    assert authorization.startswith("vapid ") and fields["k"] == public_key
    signed, _, signature = fields["t"].rpartition(".")
    raw = unb64(signature)
    der = encode_dss_signature(int.from_bytes(raw[:32]), int.from_bytes(raw[32:]))
    key = ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), unb64(public_key))
    key.verify(der, signed.encode(), ec.ECDSA(hashes.SHA256()))  # raises if it doesn't match
    header, claims = (json.loads(unb64(part)) for part in signed.split("."))
    assert header == {"typ": "JWT", "alg": "ES256"}
    return claims


def test_the_servers_key_is_made_once_and_kept_private(owner_client: TestClient):
    key = owner_client.get("/api/v1/push/key").json()["public_key"]
    assert len(unb64(key)) == 65 and unb64(key)[0] == 4
    assert owner_client.get("/api/v1/push/key").json()["public_key"] == key
    stored = owner_client.app.state.settings.secrets_dir / push.KEY_FILE
    assert stored.stat().st_mode & 0o777 == 0o600


def test_turning_a_device_on_and_off(owner_client: TestClient):
    c = owner_client
    browser = Browser()
    device = turn_on(c, browser)
    assert device["label"] == "Firefox on Android" and device["endpoint"] == ENDPOINT
    # The browser keeps its subscription: sent again, it's the same device.
    assert turn_on(c, browser)["id"] == device["id"]
    assert [d["id"] for d in c.get("/api/v1/push/devices").json()] == [device["id"]]
    # With nothing set up before, notifications now come this way.
    settings = c.get("/api/v1/notifications").json()
    assert settings["enabled"] is True and settings["channel"] == "app"
    assert settings["weekly_summary"] is True
    assert c.delete(f"/api/v1/push/devices/{device['id']}").status_code == 204
    assert c.get("/api/v1/push/devices").json() == []
    assert c.delete(f"/api/v1/push/devices/{device['id']}").status_code == 404


def test_turning_a_device_on_keeps_where_they_go(owner_client: TestClient):
    c = owner_client
    c.put("/api/v1/notifications", json={"url": "https://ntfy.example.com/made-up-topic"})
    turn_on(c, Browser())
    assert c.get("/api/v1/notifications").json()["channel"] == "ntfy"
    saved = c.put("/api/v1/notifications", json={"channel": "app"}).json()
    assert saved["channel"] == "app" and saved["url"] is None


def test_only_a_push_service_and_a_browsers_keys(owner_client: TestClient):
    c = owner_client
    good = Browser().subscription()
    keys = good["keys"]
    for bad in (
        {**good, "endpoint": "http://push.example.net/not-encrypted"},
        {**good, "keys": {**keys, "p256dh": b64(b"\x04" + bytes(64))}},  # not on the curve
        {**good, "keys": {**keys, "p256dh": "not base64 at all"}},
        {**good, "keys": {**keys, "auth": b64(bytes(9))}},
    ):
        assert c.post("/api/v1/push/devices", json=bad).status_code == 422
    assert c.get("/api/v1/push/devices").json() == []


def test_not_with_an_access_token(owner_client: TestClient):
    c = owner_client
    body = {"name": "Shortcut", "scope": "write", "password": OWNER["password"]}
    token = c.post("/api/v1/tokens", json=body).json()["token"]
    headers = {"Authorization": f"Bearer {token}"}
    refused = c.post("/api/v1/push/devices", json=Browser().subscription(), headers=headers)
    assert refused.status_code == 403
    assert c.get("/api/v1/push/key", headers=headers).status_code == 403


def test_a_message_only_the_browser_can_read(owner_client: TestClient, service: PushService):
    c = owner_client
    browser = Browser()
    turn_on(c, browser)
    assert c.post("/api/v1/notifications/test").status_code == 204
    [request] = service.delivered
    headers = headers_of(request)
    assert request.full_url == ENDPOINT and request.get_method() == "POST"
    assert headers["content-encoding"] == "aes128gcm"
    assert headers["ttl"] == str(push.KEEP_FOR_S)
    assert browser.read(request.data) == {
        "title": "openVitae",
        "body": "Notifications work: what you chose in Settings will arrive here.",
    }
    # Signed with the server's key, for this push service, from this app, for a while only.
    key = c.get("/api/v1/push/key").json()["public_key"]
    claims = vapid_claims(headers["authorization"], key)
    assert claims["aud"] == "https://push.example.net" and claims["sub"] == APP
    assert 3600 < claims["exp"] - time.time() <= 24 * 3600


def test_a_long_message_is_cut_to_fit():
    browser = Browser()
    data = push.payload("Your week, reviewed", "Ça va ✓ " * 900)
    assert len(data) <= push.MAX_PAYLOAD_BYTES
    assert json.loads(data)["body"].startswith("Ça va ✓ Ça va")
    sealed = push.encrypt(browser.device(), data)
    assert len(sealed) <= 4096 and browser.read(sealed) == json.loads(data)


def test_a_device_whose_subscription_has_ended_is_forgotten(
    owner_client: TestClient, service: PushService
):
    c = owner_client
    turn_on(c, Browser())
    service.answers[ENDPOINT] = [410]
    refused = c.post("/api/v1/notifications/test")
    assert refused.status_code == 502 and "no device" in refused.json()["detail"]
    assert c.get("/api/v1/push/devices").json() == []


def test_a_push_service_that_refuses_is_reported(owner_client: TestClient, service: PushService):
    c = owner_client
    turn_on(c, Browser())
    service.answers[ENDPOINT] = [403]
    refused = c.post("/api/v1/notifications/test")
    assert refused.status_code == 502 and "403" in refused.json()["detail"]
    # Only an ended subscription is forgotten.
    assert len(c.get("/api/v1/push/devices").json()) == 1


def test_the_week_and_gear_reach_the_devices_still_subscribed(
    owner_client: TestClient, service: PushService
):
    c = owner_client
    c.patch("/api/v1/profile", json={"timezone": "UTC", "week_start": "monday"})
    kept, ended = Browser(), Browser(ENDPOINT + "-ended")
    turn_on(c, kept)
    turn_on(c, ended)
    shoes = c.post(
        "/api/v1/gear",
        json={"name": "Trail shoes", "initial_distance_m": 731_000, "retire_at_m": 735_000},
    ).json()
    c.post(
        "/api/v1/activities",
        json={
            "type": "run",
            "date": "2026-10-03",
            "distance_m": 4600,
            "gear_id": shoes["id"],
            "extra": {},
        },
    )
    # The second device's subscription ends between the summary and the gear alert, while the
    # summary's being noted as sent.
    service.answers[ended.endpoint] = [201, 410]
    state = c.app.state
    monday = dt.datetime(2026, 10, 5, 8, tzinfo=dt.UTC)
    run_notifications(state.settings, state.session_factory, now=monday)
    run_notifications(state.settings, state.session_factory, now=monday + dt.timedelta(hours=1))
    titles = [kept.read(r.data)["title"] for r in service.delivered if r.full_url == ENDPOINT]
    assert len(titles) == 2 and titles[0].startswith("Your week")
    assert titles[1] == "Trail shoes are due for retirement"
    assert [d["endpoint"] for d in c.get("/api/v1/push/devices").json()] == [ENDPOINT]


@pytest.mark.parametrize(
    ("agent", "label"),
    [
        (FIREFOX_ON_ANDROID, "Firefox on Android"),
        (
            "Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) AppleWebKit/605.1.15 "
            "(KHTML, like Gecko) Version/26.1 Mobile/15E148 Safari/604.1",
            "Safari on iPhone",
        ),
        # Added to the Home Screen, an iPhone doesn't say which browser.
        (
            "Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) AppleWebKit/605.1.15 "
            "(KHTML, like Gecko) Mobile/15E148",
            "iPhone",
        ),
        (
            "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like "
            "Gecko) Chrome/141.0.0.0 Safari/537.36 Edg/141.0.0.0",
            "Edge on Mac",
        ),
        (None, "A browser"),
    ],
)
def test_devices_are_told_apart_by_their_browser(agent: str | None, label: str):
    assert device_label(agent) == label
