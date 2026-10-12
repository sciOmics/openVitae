"""Encryption at rest for secrets stored in the database, with a key kept outside it.

The key lives in ``<data>/secrets/server.key``, so a leaked database file or nightly snapshot
doesn't expose secrets such as two-factor seeds. Back up the whole data folder, key included.
"""

import hashlib
import hmac
import os
from functools import cache
from pathlib import Path

from cryptography.fernet import Fernet, InvalidToken

KEY_FILE = "server.key"


class SecretKeyMismatch(RuntimeError):
    pass


def _load_or_create_key(secrets_dir: Path) -> bytes:
    path = secrets_dir / KEY_FILE
    if path.exists():
        return path.read_bytes().strip()
    secrets_dir.mkdir(mode=0o700, parents=True, exist_ok=True)
    try:
        fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    except FileExistsError:  # another request created it first
        return path.read_bytes().strip()
    key = Fernet.generate_key()
    with os.fdopen(fd, "wb") as key_file:
        key_file.write(key)
    return key


@cache
def _fernet(secrets_dir: Path) -> Fernet:
    return Fernet(_load_or_create_key(secrets_dir))


def encrypt(secrets_dir: Path, plaintext: str) -> str:
    return _fernet(secrets_dir).encrypt(plaintext.encode()).decode()


def decrypt(secrets_dir: Path, token: str) -> str:
    try:
        return _fernet(secrets_dir).decrypt(token.encode()).decode()
    except InvalidToken as error:
        raise SecretKeyMismatch(
            f"Can't decrypt a stored secret: {secrets_dir / KEY_FILE} doesn't match this database. "
            "Restore the key from the same backup as the database, or run "
            "`openvitae disable-2fa <username>`."
        ) from error


@cache
def _signing_key(secrets_dir: Path, purpose: str) -> bytes:
    return hmac.new(_load_or_create_key(secrets_dir), purpose.encode(), hashlib.sha256).digest()


def sign(secrets_dir: Path, purpose: str, message: str) -> str:
    """A signature of ``message`` that only this server can make, with a key of its own for
    each ``purpose`` (derived from the server key)."""
    key = _signing_key(secrets_dir, purpose)
    return hmac.new(key, message.encode(), hashlib.sha256).hexdigest()
