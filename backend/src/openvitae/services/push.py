"""Web Push: notifications from the app itself, on the phones and computers where they're turned
on (Settings → Notifications), with no service of your own in between.

The browser hands over an address at its push service (Apple's, Google's or Mozilla's) and the
keys to encrypt for it. Each message is encrypted for that browser alone (RFC 8291, so the push
service can't read it) and signed with this server's key (VAPID, RFC 8292), so only this server
can send to it.
"""

import base64
import datetime as dt
import json
import os
import urllib.error
import urllib.request
from dataclasses import dataclass
from pathlib import Path
from urllib.parse import urlsplit

import http_ece
from cryptography.exceptions import InvalidKey
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.asymmetric.utils import decode_dss_signature

from openvitae import __version__

KEY_FILE = "vapid.pem"
# How long a push service keeps a message for a device that's off (seconds).
KEEP_FOR_S = 24 * 3600
# What a push service takes (4096 bytes), less what the encryption adds (RFC 8291).
MAX_PAYLOAD_BYTES = 4096 - 86 - 17


class PushFailed(Exception):
    """The push service couldn't be reached, or refused the message."""


class Gone(Exception):
    """The browser's subscription has ended (turned off, or the app removed)."""


@dataclass(frozen=True)
class Device:
    endpoint: str
    # The browser's public key and auth secret, base64url as it gives them.
    p256dh: str
    auth: str
    # This app's address when it was turned on: who the messages say they're from.
    origin: str


def _b64(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode()


def _unb64(text: str) -> bytes:
    return base64.urlsafe_b64decode(text + "=" * (-len(text) % 4))


def _point(key: ec.EllipticCurvePrivateKey) -> str:
    """The public half, as push services and browsers take it."""
    raw = key.public_key().public_bytes(
        serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint
    )
    return _b64(raw)


def valid_keys(p256dh: str, auth: str) -> bool:
    """Whether these are a browser's keys for its subscription: a P-256 public key and a
    16-byte secret."""
    try:
        ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), _unb64(p256dh))
        return len(_unb64(auth)) == 16
    except ValueError:
        return False


def signing_key(secrets_dir: Path) -> ec.EllipticCurvePrivateKey:
    """This server's key for signing messages, made the first time it's needed."""
    path = secrets_dir / KEY_FILE
    if not path.exists():
        secrets_dir.mkdir(mode=0o700, parents=True, exist_ok=True)
        pem = ec.generate_private_key(ec.SECP256R1()).private_bytes(
            serialization.Encoding.PEM,
            serialization.PrivateFormat.PKCS8,
            serialization.NoEncryption(),
        )
        try:
            fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
        except FileExistsError:  # made by another request meanwhile
            pass
        else:
            with os.fdopen(fd, "wb") as key_file:
                key_file.write(pem)
    key = serialization.load_pem_private_key(path.read_bytes(), password=None)
    assert isinstance(key, ec.EllipticCurvePrivateKey)
    return key


def public_key(secrets_dir: Path) -> str:
    """What a browser subscribes with (its "application server key"), base64url."""
    return _point(signing_key(secrets_dir))


def _vapid(key: ec.EllipticCurvePrivateKey, endpoint: str, origin: str) -> str:
    """The Authorization header: a short-lived token, signed, for the push service."""
    service = urlsplit(endpoint)
    header = _b64(json.dumps({"typ": "JWT", "alg": "ES256"}).encode())
    expires = int((dt.datetime.now(dt.UTC) + dt.timedelta(hours=12)).timestamp())
    claims = {"aud": f"{service.scheme}://{service.netloc}", "exp": expires, "sub": origin}
    signed = f"{header}.{_b64(json.dumps(claims).encode())}"
    r, s = decode_dss_signature(key.sign(signed.encode(), ec.ECDSA(hashes.SHA256())))
    token = f"{signed}.{_b64(r.to_bytes(32, 'big') + s.to_bytes(32, 'big'))}"
    return f"vapid t={token}, k={_point(key)}"


def payload(title: str, message: str) -> bytes:
    """The notification as the service worker reads it, the message cut short to fit."""
    while True:
        data = json.dumps({"title": title, "body": message}, ensure_ascii=False).encode()
        if len(data) <= MAX_PAYLOAD_BYTES or not message:
            return data
        # Each character is a byte or more, so this fits within a step or two.
        message = message[: len(message) - (len(data) - MAX_PAYLOAD_BYTES)]


def encrypt(device: Device, payload: bytes) -> bytes:
    """The message, readable only by the browser that subscribed (RFC 8291, aes128gcm)."""
    try:
        return http_ece.encrypt(
            payload,
            salt=os.urandom(16),
            private_key=ec.generate_private_key(ec.SECP256R1()),
            dh=_unb64(device.p256dh),
            auth_secret=_unb64(device.auth),
            version="aes128gcm",
        )
    except (ValueError, InvalidKey) as error:
        raise PushFailed(f"the device's keys are unusable ({error})") from error


def deliver(secrets_dir: Path, device: Device, title: str, message: str) -> None:
    """Send one notification to one device. Raises Gone when its subscription has ended."""
    request = urllib.request.Request(
        device.endpoint,
        data=encrypt(device, payload(title[:200], message)),
        headers={
            "Authorization": _vapid(signing_key(secrets_dir), device.endpoint, device.origin),
            "Content-Encoding": "aes128gcm",
            "Content-Type": "application/octet-stream",
            "TTL": str(KEEP_FOR_S),
            "Urgency": "normal",
            "User-Agent": f"openVitae/{__version__}",
        },
        method="POST",
    )
    try:
        with urllib.request.urlopen(request, timeout=20) as response:
            response.read()
    except urllib.error.HTTPError as error:
        if error.code in (404, 410):
            raise Gone(device.endpoint) from error
        detail = error.read()[:200].decode("utf-8", "replace")
        raise PushFailed(f"the push service answered {error.code}: {detail}") from error
    except (urllib.error.URLError, OSError, ValueError) as error:
        raise PushFailed(f"couldn't reach the push service ({error})") from error
