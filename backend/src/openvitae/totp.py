"""Time-based one-time passwords (RFC 6238) and recovery codes for two-factor sign-in."""

import hashlib
import hmac
import secrets
import time

import pyotp
import segno

STEP_SECONDS = 30
RECOVERY_CODE_COUNT = 10
# No 0/o or 1/l/i, so codes survive being copied by hand.
_RECOVERY_ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789"


def _now() -> float:
    return time.time()


def new_secret() -> str:
    return pyotp.random_base32()  # 160 bits, the RFC-recommended size


def provisioning_uri(secret: str, account: str) -> str:
    return pyotp.TOTP(secret).provisioning_uri(name=account, issuer_name="openVitae")


def qr_code_data_uri(uri: str) -> str:
    """The URI as an SVG QR code, usable directly as an <img> source."""
    return segno.make(uri, error="m").svg_data_uri(scale=5, border=2)


def match_totp(secret: str, code: str, last_counter: int | None) -> int | None:
    """Return the time step ``code`` belongs to, or None if it's not valid.

    Accepts one step of clock drift either way, and refuses steps at or before ``last_counter``
    so that a code can't be used twice.
    """
    code = "".join(code.split())
    if len(code) != 6 or not code.isdigit():
        return None
    totp = pyotp.TOTP(secret)
    current = int(_now() // STEP_SECONDS)
    for counter in (current - 1, current, current + 1):
        if last_counter is not None and counter <= last_counter:
            continue
        if hmac.compare_digest(totp.at(counter * STEP_SECONDS), code):
            return counter
    return None


def new_recovery_codes() -> list[str]:
    codes = []
    for _ in range(RECOVERY_CODE_COUNT):
        raw = "".join(secrets.choice(_RECOVERY_ALPHABET) for _ in range(10))
        codes.append(f"{raw[:5]}-{raw[5:]}")
    return codes


def recovery_code_digest(code: str) -> str:
    """A recovery code's SHA-256, ignoring case, spaces and dashes. Stored only signed with the
    server key (``openvitae.services.accounts.hash_recovery_code``)."""
    normalized = "".join(ch for ch in code.lower() if ch.isalnum())
    return hashlib.sha256(normalized.encode()).hexdigest()
