"""Password hashing, session tokens, sign-in throttling and pending two-factor sign-ins."""

import hashlib
import hmac
import secrets
import threading
import time
import uuid
from collections import deque
from dataclasses import dataclass
from functools import cache
from pathlib import Path

from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerificationError

from openvitae.crypto import sign

_hasher = PasswordHasher()  # argon2id with the library's recommended parameters
# Each check takes 64 MiB: a burst of sign-ins could use up a small server's memory, so only a
# few run at once and the rest wait their turn.
_checks = threading.BoundedSemaphore(2)


def hash_password(password: str) -> str:
    with _checks:
        return _hasher.hash(password)


def verify_password(password_hash: str, password: str) -> bool:
    try:
        with _checks:
            return _hasher.verify(password_hash, password)
    except (VerificationError, InvalidHashError):
        return False


def password_needs_rehash(password_hash: str) -> bool:
    return _hasher.check_needs_rehash(password_hash)


@cache
def _dummy_hash() -> str:
    return _hasher.hash(secrets.token_urlsafe(16))


def burn_password_check(password: str) -> None:
    """Spend the same time as a real check, so response times don't reveal unknown usernames."""
    verify_password(_dummy_hash(), password)


def new_session_token() -> str:
    return secrets.token_urlsafe(32)


def hash_token(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


class LoginThrottle:
    """Counts failed sign-ins per key in a sliding window.

    Kept in memory: the app runs as a single process, and a restart clearing the counters is fine.
    Only keys with recent failures are kept, so guesses at many names can't fill the memory.
    """

    # Past this many keys, the ones whose failures have all expired are dropped.
    SWEEP_ABOVE = 1000

    def __init__(self, max_failures: int, window_seconds: float) -> None:
        self.max_failures = max_failures
        self.window_seconds = window_seconds
        self._failures: dict[str, deque[float]] = {}
        self._lock = threading.Lock()

    def _recent(self, key: str, now: float) -> deque[float]:
        """The key's failures within the window (forgetting the key when there are none)."""
        failures = self._failures.get(key, deque())
        while failures and failures[0] <= now - self.window_seconds:
            failures.popleft()
        if not failures:
            self._failures.pop(key, None)
        return failures

    def retry_after(self, key: str) -> int | None:
        """Seconds until ``key`` may try again, or None if it isn't blocked."""
        with self._lock:
            now = time.monotonic()
            failures = self._recent(key, now)
            if len(failures) < self.max_failures:
                return None
            return max(1, int(failures[0] + self.window_seconds - now))

    def begin(self, key: str) -> int | None:
        """Check and count an attempt in one step, so attempts made at the same moment can't
        all get past the check. Returns the seconds to wait if it's blocked; otherwise the
        attempt counts as a failure until ``forgive`` or ``reset``."""
        with self._lock:
            now = time.monotonic()
            failures = self._recent(key, now)
            if len(failures) >= self.max_failures:
                return max(1, int(failures[0] + self.window_seconds - now))
            failures.append(now)
            self._failures[key] = failures
            return None

    def forgive(self, key: str) -> None:
        """Take back the attempt ``begin`` counted, when it turned out right."""
        with self._lock:
            failures = self._failures.get(key)
            if failures:
                failures.pop()
                if not failures:
                    self._failures.pop(key, None)

    def record_failure(self, key: str) -> None:
        with self._lock:
            now = time.monotonic()
            failures = self._recent(key, now)
            failures.append(now)
            self._failures[key] = failures
            if len(self._failures) > self.SWEEP_ABOVE:
                for other in list(self._failures):
                    self._recent(other, now)

    def reset(self, key: str) -> None:
        with self._lock:
            self._failures.pop(key, None)


# No 0/o or 1/l/i, so a code copied from a log by hand survives.
_CODE_ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789"


def new_setup_code() -> str:
    """A one-time code for first-run setup, e.g. "k7m2p-x9qrt" (about 50 bits)."""
    raw = "".join(secrets.choice(_CODE_ALPHABET) for _ in range(10))
    return f"{raw[:5]}-{raw[5:]}"


def same_code(given: str, expected: str) -> bool:
    """Whether a code typed by hand matches, ignoring case, spaces and dashes."""

    def plain(code: str) -> bytes:
        return "".join(ch for ch in code.lower() if ch.isalnum()).encode()

    return hmac.compare_digest(plain(given), plain(expected))


DEVICE_COOKIE = "openvitae_device"


def new_device_token(secrets_dir: Path, username: str) -> str:
    """For a browser that just signed in as ``username``: proof of that for next time."""
    nonce = secrets.token_urlsafe(16)
    return f"{nonce}.{sign(secrets_dir, 'device', f'{username}|{nonce}')}"


def known_device(secrets_dir: Path, username: str, token: str | None) -> str | None:
    """The device's id, if ``token`` shows it signed in as ``username`` before."""
    nonce, _, signature = (token or "").partition(".")
    expected = sign(secrets_dir, "device", f"{username}|{nonce}")
    return nonce if nonce and hmac.compare_digest(signature, expected) else None


# How long a link from `openvitae trust-device` works.
TRUST_LINK_SECONDS = 15 * 60


def new_trust_link_token(secrets_dir: Path, username: str, now: float | None = None) -> str:
    """For a link that makes a browser a known device for ``username`` (see failure_key): a way
    in when someone else's guesses are holding up every new device. Made only on the server,
    with the command line; it still takes the password (and code) to sign in."""
    expires = int((time.time() if now is None else now) + TRUST_LINK_SECONDS)
    return f"{expires}.{sign(secrets_dir, 'trust-link', f'{username}|{expires}')}"


def trust_link_valid(
    secrets_dir: Path, username: str, token: str, now: float | None = None
) -> bool:
    expires, _, signature = token.partition(".")
    if not expires.isdigit() or int(expires) < (time.time() if now is None else now):
        return False
    return hmac.compare_digest(signature, sign(secrets_dir, "trust-link", f"{username}|{expires}"))


@dataclass
class PendingSignIn:
    user_id: uuid.UUID
    username: str
    expires_at: float
    failures: int = 0


class TwoFactorChallenges:
    """Sign-ins that passed the password check and are waiting for the second-factor code.

    Kept in memory for a few minutes; the browser holds the matching token in a cookie.
    """

    def __init__(self, ttl_seconds: float = 300, max_failures: int = 5) -> None:
        self.ttl_seconds = ttl_seconds
        self.max_failures = max_failures
        self._pending: dict[str, PendingSignIn] = {}
        self._lock = threading.Lock()

    def create(self, user_id: uuid.UUID, username: str) -> str:
        token = new_session_token()
        with self._lock:
            now = time.monotonic()
            self._pending = {k: v for k, v in self._pending.items() if v.expires_at > now}
            self._pending[hash_token(token)] = PendingSignIn(
                user_id, username, now + self.ttl_seconds
            )
        return token

    def get(self, token: str) -> PendingSignIn | None:
        with self._lock:
            pending = self._pending.get(hash_token(token))
            if pending is None or pending.expires_at <= time.monotonic():
                return None
            return pending

    def record_failure(self, token: str) -> None:
        """Count a wrong code; too many and the sign-in has to start again from the password."""
        with self._lock:
            key = hash_token(token)
            pending = self._pending.get(key)
            if pending is not None:
                pending.failures += 1
                if pending.failures >= self.max_failures:
                    del self._pending[key]

    def discard(self, token: str) -> None:
        with self._lock:
            self._pending.pop(hash_token(token), None)
