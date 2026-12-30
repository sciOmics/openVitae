"""Garmin Connect, through the unofficial ``garminconnect`` library.

Garmin has no API for individuals, so the library signs in the way Garmin's phone app does,
and a change on Garmin's side can break it at any time. Everything that touches the library
is in this module: the rest of the app sees ``GarminSession`` and the three errors below.

The password is sent to Garmin once, to sign in, and never stored. The tokens that come back
are written to the secrets folder, readable only by the server (the library writes them with
owner-only permissions and refuses symlinked paths).
"""

import datetime as dt
import logging
import shutil
import threading
import time
import uuid
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Literal, Protocol

from garminconnect import (
    Garmin,
    GarminConnectAuthenticationError,
    GarminConnectConnectionError,
    GarminConnectTooManyRequestsError,
)

log = logging.getLogger(__name__)

TOKEN_FILE = "garmin_tokens.json"
# A sign-in waiting for its two-factor code is forgotten after this long (seconds).
CODE_WAIT_S = 600
MAX_CODE_ATTEMPTS = 5


class SignedOut(Exception):
    """Garmin doesn't accept the saved sign-in (or there is none): sign in again."""


class SlowDown(Exception):
    """Garmin asked for fewer requests."""


class Unavailable(Exception):
    """Garmin couldn't be reached, or answered with an error."""


class LoginRefused(Exception):
    """Garmin turned down the email and password, or the code."""


class GarminSession(Protocol):
    """What the sync needs from Garmin. Dates are calendar days in the account's time zone."""

    account_name: str | None

    def activities(self, start: int, limit: int) -> list[dict[str, Any]]: ...
    def activities_between(self, first: dt.date, last: dt.date) -> list[dict[str, Any]]: ...
    def original_file(self, activity_id: int) -> bytes: ...
    def activity_gear(self, activity_id: int) -> list[dict[str, Any]]: ...
    def daily_summary(self, day: dt.date) -> dict[str, Any]: ...
    def sleep(self, day: dt.date) -> dict[str, Any]: ...
    def hrv(self, day: dt.date) -> dict[str, Any] | None: ...
    def training_readiness(self, day: dt.date) -> list[dict[str, Any]]: ...
    def max_metrics(self, day: dt.date) -> Any: ...
    def training_status(self, day: dt.date) -> dict[str, Any] | None: ...
    def race_predictions(self) -> Any: ...


def token_dir(secrets_dir: Path, user_id: uuid.UUID) -> Path:
    return secrets_dir / "garmin" / str(user_id)


def has_tokens(directory: Path) -> bool:
    return (directory / TOKEN_FILE).is_file()


def forget_tokens(directory: Path) -> None:
    shutil.rmtree(directory, ignore_errors=True)


def _translate(error: Exception) -> Exception:
    if isinstance(error, GarminConnectTooManyRequestsError):
        return SlowDown("Garmin Connect asked for fewer requests; trying again later")
    if isinstance(error, GarminConnectAuthenticationError):
        return SignedOut("Garmin Connect no longer accepts the saved sign-in; sign in again")
    return Unavailable(f"Garmin Connect couldn't be reached or answered with an error: {error}")


class _LibrarySession:
    """``GarminSession`` on top of the library, with a pause between requests."""

    def __init__(self, garmin: Garmin, delay_s: float):
        self._garmin = garmin
        self._delay_s = delay_s
        self._last = 0.0
        self.account_name = garmin.get_full_name() or garmin.display_name

    def _call(self, method: Callable[..., Any], *args: Any) -> Any:
        wait = self._last + self._delay_s - time.monotonic()
        if wait > 0:
            time.sleep(wait)
        try:
            return method(*args)
        except (
            GarminConnectTooManyRequestsError,
            GarminConnectAuthenticationError,
            GarminConnectConnectionError,
        ) as error:
            raise _translate(error) from error
        except Exception as error:
            log.exception("Garmin Connect request failed")
            raise Unavailable("Garmin Connect answered in a way openVitae didn't expect") from error
        finally:
            self._last = time.monotonic()

    def _optional(self, method: Callable[..., Any], day: dt.date) -> Any:
        """A daily record that may simply not exist (no watch worn that day)."""
        try:
            return self._call(method, day.isoformat())
        except Unavailable as error:
            if "No data received" in str(error.__cause__ or ""):
                return None
            raise

    def activities(self, start: int, limit: int) -> list[dict[str, Any]]:
        return self._call(self._garmin.get_activities, start, limit) or []

    def activities_between(self, first: dt.date, last: dt.date) -> list[dict[str, Any]]:
        found = self._call(self._garmin.get_activities_by_date, first.isoformat(), last.isoformat())
        return found or []

    def original_file(self, activity_id: int) -> bytes:
        return self._call(
            self._garmin.download_activity,
            str(activity_id),
            Garmin.ActivityDownloadFormat.ORIGINAL,
        )

    def activity_gear(self, activity_id: int) -> list[dict[str, Any]]:
        found = self._call(self._garmin.get_activity_gear, str(activity_id))
        return found if isinstance(found, list) else []

    def daily_summary(self, day: dt.date) -> dict[str, Any]:
        return self._optional(self._garmin.get_user_summary, day) or {}

    def sleep(self, day: dt.date) -> dict[str, Any]:
        return self._optional(self._garmin.get_sleep_data, day) or {}

    def hrv(self, day: dt.date) -> dict[str, Any] | None:
        return self._optional(self._garmin.get_hrv_data, day)

    def training_readiness(self, day: dt.date) -> list[dict[str, Any]]:
        return self._optional(self._garmin.get_training_readiness, day) or []

    def max_metrics(self, day: dt.date) -> Any:
        return self._optional(self._garmin.get_max_metrics, day)

    def training_status(self, day: dt.date) -> dict[str, Any] | None:
        return self._optional(self._garmin.get_training_status, day)

    def race_predictions(self) -> Any:
        try:
            return self._call(self._garmin.get_race_predictions)
        except Unavailable as error:
            if "No data received" in str(error.__cause__ or ""):
                return None
            raise


def open_session(directory: Path, delay_s: float) -> GarminSession:
    """A session from the saved sign-in (the library refreshes the tokens when needed)."""
    if not has_tokens(directory):
        raise SignedOut("Not signed in to Garmin Connect")
    garmin = Garmin()
    try:
        garmin.login(tokenstore=str(directory))
    except (
        GarminConnectTooManyRequestsError,
        GarminConnectAuthenticationError,
        GarminConnectConnectionError,
    ) as error:
        raise _translate(error) from error
    return _LibrarySession(garmin, delay_s)


@dataclass
class _Pending:
    garmin: Garmin
    started: float
    attempts: int = 0


class GarminLogins:
    """Sign-ins in progress: Garmin keeps a sign-in that needs a two-factor code inside the
    library's client, so it waits here (in memory, briefly) for the code."""

    def __init__(self) -> None:
        self._pending: dict[uuid.UUID, _Pending] = {}
        self._lock = threading.Lock()

    def start(
        self, user_id: uuid.UUID, email: str, password: str, directory: Path
    ) -> Literal["connected", "needs_code"]:
        garmin = Garmin(email, password, return_on_mfa=True)
        try:
            status, _ = garmin.login()
        except GarminConnectAuthenticationError as error:
            raise LoginRefused("Garmin Connect didn't accept that email and password") from error
        except (GarminConnectTooManyRequestsError, GarminConnectConnectionError) as error:
            raise _translate(error) from error
        finally:
            # It has been sent; don't keep it in memory.
            garmin.password = None
        if status == "needs_mfa":
            with self._lock:
                self._pending[user_id] = _Pending(garmin, time.monotonic())
            return "needs_code"
        _save(garmin, directory)
        return "connected"

    def finish(self, user_id: uuid.UUID, code: str, directory: Path) -> None:
        with self._lock:
            pending = self._pending.pop(user_id, None)
        if pending is None or time.monotonic() - pending.started > CODE_WAIT_S:
            raise LoginRefused("The sign-in timed out; start again")
        try:
            pending.garmin.resume_login(None, code.strip())
        except (GarminConnectAuthenticationError, GarminConnectTooManyRequestsError) as error:
            pending.attempts += 1
            if pending.attempts < MAX_CODE_ATTEMPTS:
                with self._lock:
                    self._pending[user_id] = pending  # Garmin lets you try the code again
            if isinstance(error, GarminConnectTooManyRequestsError):
                raise _translate(error) from error
            raise LoginRefused("Garmin Connect didn't accept that code") from error
        except GarminConnectConnectionError as error:
            raise _translate(error) from error
        _save(pending.garmin, directory)

    def waiting_for_code(self, user_id: uuid.UUID) -> bool:
        with self._lock:
            pending = self._pending.get(user_id)
        return pending is not None and time.monotonic() - pending.started <= CODE_WAIT_S

    def cancel(self, user_id: uuid.UUID) -> None:
        with self._lock:
            self._pending.pop(user_id, None)


def _save(garmin: Garmin, directory: Path) -> None:
    directory.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    garmin.client.dump(str(directory))
