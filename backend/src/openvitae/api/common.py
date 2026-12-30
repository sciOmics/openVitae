"""Helpers shared by the data endpoints."""

import datetime as dt
import uuid
from typing import Annotated, Any
from urllib.parse import urlsplit
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from fastapi import HTTPException, status
from pydantic import AfterValidator, BaseModel
from sqlalchemy.orm import Session

from openvitae.models import User
from openvitae.outgoing import NotPublic, check_public


def get_owned[M](db: Session, model: type[M], record_id: uuid.UUID, user: User) -> M:
    """Fetch a record by id, as 404 unless it belongs to ``user``."""
    record = db.get(model, record_id)
    if record is None or record.user_id != user.id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Not found")
    return record


def check_reachable(user: User, url: str | None) -> None:
    """422 if ``url`` is on the server's own network and ``user`` may only use public
    addresses (see openvitae.outgoing)."""
    if not url or user.reaches_local_network:
        return
    try:
        check_public(url)
    except NotPublic as error:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, detail=str(error)) from None


def _check_timezone(name: str) -> str:
    try:
        ZoneInfo(name)
    except (ZoneInfoNotFoundError, ValueError) as error:
        raise ValueError(f"Unknown time zone: {name}") from error
    return name


TimeZoneName = Annotated[str, AfterValidator(_check_timezone)]


def changed_fields(body: BaseModel, required: frozenset[str] = frozenset()) -> dict[str, Any]:
    """The fields a PATCH request actually sent. ``required`` fields may be changed, not cleared."""
    updates = body.model_dump(exclude_unset=True)
    for name in required & updates.keys():
        if updates[name] is None:
            raise HTTPException(
                status.HTTP_422_UNPROCESSABLE_CONTENT, detail=f"{name} can't be empty"
            )
    return updates


def local_to_utc(date: dt.date, time: dt.time | None, timezone: str) -> dt.datetime | None:
    """The UTC instant of a local date and time, or None when the time isn't known. A time
    with its UTC offset (as an export writes the hour repeated when clocks go back) is that
    instant."""
    if time is None:
        return None
    if time.tzinfo is not None and (offset := time.utcoffset()) is not None:
        return (dt.datetime.combine(date, time.replace(tzinfo=None)) - offset).replace(
            tzinfo=dt.UTC
        )
    return dt.datetime.combine(date, time, tzinfo=ZoneInfo(timezone)).astimezone(dt.UTC)


def utc_to_local_time(instant: dt.datetime | None, timezone: str | None) -> dt.time | None:
    """The local wall-clock time of a UTC instant (None stays None)."""
    if instant is None:
        return None
    return instant.astimezone(ZoneInfo(timezone or "UTC")).time()


def same_host(before: str | None, after: str | None) -> bool | None:
    """Whether two addresses are on the same server (scheme, host and port); None when there
    was none before, so there's nothing to compare."""
    if not before:
        return None
    if not after:
        return False
    a, b = urlsplit(before), urlsplit(after)
    return (a.scheme, a.hostname, a.port) == (b.scheme, b.hostname, b.port)
