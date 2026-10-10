"""Bringing in recordings (FIT, GPX, TCX): keep the original, read it, then add an activity or
complete the one already logged for the same session.

Files arrive by upload, through the import folder, or from a connector. Each recording is
handled on its own and committed by the caller, so one bad file doesn't stop the rest.
"""

import datetime as dt
import functools
import gzip
import hashlib
import io
import logging
import os
import tempfile
import uuid
import zipfile
import zlib
from collections.abc import Iterator
from dataclasses import dataclass
from pathlib import Path, PurePosixPath
from typing import IO, Any, Literal
from zoneinfo import ZoneInfo

from pydantic import TypeAdapter, ValidationError
from sqlalchemy import select
from sqlalchemy.orm import Session

from openvitae.api.profile import get_profile
from openvitae.catalog import activity_types
from openvitae.ids import uuid7
from openvitae.models import Activity, ActivityFile, ActivityLap, ActivityStream, Gear, User
from openvitae.services import streams
from openvitae.services.matching import (
    DEVICE_FIELDS,
    MANUAL_SOURCES,
    PERSONAL_FIELDS,
    Recorded,
    find_same_session,
)
from openvitae.services.parsing import (
    FileProblem,
    NotAnActivity,
    ParsedActivity,
    ParsedLap,
    parse,
    sniff,
)
from openvitae.services.planning import RUN_TYPES, link_activity

log = logging.getLogger(__name__)

KINDS = {".fit": "fit", ".gpx": "gpx", ".tcx": "tcx"}
PACKED = (".zip", ".gz")
MAX_RECORDING_BYTES = 50 * 1024 * 1024
# A zip inside a zip (as in a whole-account export) is unpacked to a temporary file first.
MAX_INNER_ZIP_BYTES = 8 * 1024**3
MAX_ENTRIES = 50_000
# The activity's source once a recording is part of it.
SOURCE = "file"

Status = Literal["added", "merged", "duplicate", "skipped", "failed"]


@dataclass
class Outcome:
    """What happened to one recording (or to a file that couldn't be opened)."""

    name: str
    status: Status
    message: str | None = None
    activity_id: uuid.UUID | None = None


@dataclass
class Incoming:
    """One recording, unpacked from whatever it arrived in."""

    name: str
    content: bytes


# --- Unpacking -------------------------------------------------------------------------------


class _TooBig(Exception):
    def __init__(self, message: str = "Larger than 50 MB, so not a single recording"):
        super().__init__(message)


def _read_limited(handle: IO[bytes]) -> bytes:
    data = handle.read(MAX_RECORDING_BYTES + 1)
    if len(data) > MAX_RECORDING_BYTES:
        raise _TooBig
    return data


def _copy_limited(source: IO[bytes], target: IO[bytes], limit: int) -> None:
    copied = 0
    while chunk := source.read(1024 * 1024):
        copied += len(chunk)
        if copied > limit:
            raise _TooBig(f"Larger than {limit // 1024**3} GB")
        target.write(chunk)


def _gunzip(data: bytes) -> bytes:
    with gzip.GzipFile(fileobj=io.BytesIO(data)) as handle:
        return _read_limited(handle)


def _short(name: str) -> str:
    return PurePosixPath(name.replace("\\", "/")).name or name


def _wanted(name: str) -> bool:
    lower = name.lower()
    hidden = any(part.startswith((".", "__MACOSX")) for part in PurePosixPath(lower).parts)
    return not hidden and lower.endswith((*KINDS, *PACKED))


def unpack(name: str, source: bytes | IO[bytes], depth: int = 0) -> Iterator[Incoming | Outcome]:
    """The recordings in a file: the file itself, or those inside a .zip (zips in a zip too,
    as in a full account export) or .gz. Other files inside a .zip are passed over."""
    lower = name.lower()
    try:
        if lower.endswith(".gz"):
            data = source if isinstance(source, bytes) else _read_limited(source)
            yield from unpack(name[:-3], _gunzip(data), depth)
        elif lower.endswith(".zip"):
            yield from _unpack_zip(name, source, depth)
        else:
            data = source if isinstance(source, bytes) else _read_limited(source)
            if len(data) > MAX_RECORDING_BYTES:
                raise _TooBig
            yield Incoming(_short(name), data)
    except _TooBig as error:
        yield Outcome(_short(name), "failed", str(error))
    except (OSError, EOFError, zlib.error):
        yield Outcome(_short(name), "failed", "The file couldn't be unpacked")


def _unpack_zip(name: str, source: bytes | IO[bytes], depth: int) -> Iterator[Incoming | Outcome]:
    if depth >= 2:
        yield Outcome(
            _short(name), "skipped", "A .zip inside a .zip inside a .zip; unpack it first"
        )
        return
    try:
        archive = zipfile.ZipFile(io.BytesIO(source) if isinstance(source, bytes) else source)
    except zipfile.BadZipFile:
        yield Outcome(_short(name), "failed", "The .zip file couldn't be opened")
        return
    with archive:
        entries = [i for i in archive.infolist() if not i.is_dir() and _wanted(i.filename)]
        if len(entries) > MAX_ENTRIES:
            yield Outcome(
                _short(name), "skipped", f"Only the first {MAX_ENTRIES} files were looked at"
            )
        for info in entries[:MAX_ENTRIES]:
            try:
                if info.filename.lower().endswith(".zip"):
                    # Unpacked to a temporary file: a whole-account export can be gigabytes.
                    with archive.open(info) as inner, tempfile.TemporaryFile() as spool:
                        _copy_limited(inner, spool, MAX_INNER_ZIP_BYTES)
                        spool.seek(0)
                        yield from _unpack_zip(info.filename, spool, depth + 1)
                    continue
                if info.file_size > MAX_RECORDING_BYTES:
                    raise _TooBig
                with archive.open(info) as inner:
                    data = _read_limited(inner)
            except _TooBig as error:
                yield Outcome(_short(info.filename), "failed", str(error))
                continue
            except (OSError, EOFError, zlib.error, zipfile.BadZipFile, RuntimeError):
                yield Outcome(_short(info.filename), "failed", "Couldn't be unpacked")
                continue
            yield from unpack(info.filename, data, depth + 1)


# --- Values ----------------------------------------------------------------------------------


@functools.cache
def _adapter(name: str) -> TypeAdapter:
    # Imported here: the activities API imports this module (to delete archived files).
    from openvitae.api.activities import ActivityIn

    return TypeAdapter(ActivityIn.model_fields[name].annotation)


def plausible(name: str, value: Any) -> Any:
    """``value`` if it passes the same limits as an activity typed in by hand, else None.

    A glitch in a file (a heart rate of 255) shouldn't make the record impossible to export
    and import again."""
    if value is None:
        return None
    try:
        return _adapter(name).validate_python(value)
    except ValidationError:
        return None


def _family(activity_type: str) -> str:
    return "run" if activity_type in RUN_TYPES else activity_type


def resolve_type(parsed: ParsedActivity) -> str:
    """The activity type: the device's sport, unless the device's name for the activity
    matches one of your types (e.g. a watch profile called "BJJ" or "Rucking")."""
    types = activity_types()
    mapped = parsed.type if parsed.type in types else "other"
    if parsed.profile_name:
        wanted = parsed.profile_name.strip().lower()
        for t in types.values():
            names = {t.name.lower(), t.key, t.key.removeprefix("my_").replace("_", " ")}
            if not t.archived and wanted in names:
                # The sport is more specific within a family ("Run" profile, trail sub-sport).
                return mapped if _family(t.key) == _family(mapped) else t.key
    return mapped


def _zone_for_offset(offset: dt.timedelta) -> str | None:
    """A fixed-offset zone for whole-hour offsets, e.g. +02:00 -> Etc/GMT-2 (sign inverted)."""
    hours, remainder = divmod(int(offset.total_seconds()), 3600)
    if remainder or not -12 <= hours <= 14:
        return None
    return "UTC" if hours == 0 else f"Etc/GMT{-hours:+d}"


def local_timing(parsed: ParsedActivity, profile_zone: str) -> tuple[dt.date, str]:
    """The local date and the time zone to keep: the profile's, unless the device recorded a
    different UTC offset (you were travelling)."""
    zone = ZoneInfo(profile_zone)
    in_profile_zone = parsed.start_at.astimezone(zone)
    if parsed.utc_offset is None or in_profile_zone.utcoffset() == parsed.utc_offset:
        return in_profile_zone.date(), profile_zone
    local_date = (parsed.start_at + parsed.utc_offset).date()
    return local_date, _zone_for_offset(parsed.utc_offset) or profile_zone


def _default_gear(db: Session, user_id: uuid.UUID, type_: str, day: dt.date) -> uuid.UUID | None:
    """The gear you've marked as the default for this type and were using on that day."""
    gear = db.scalars(
        select(Gear)
        .where(Gear.user_id == user_id)
        .order_by(Gear.started_on.desc().nulls_last(), Gear.created_at.desc())
    )
    for item in gear:
        if type_ not in (item.default_for or []):
            continue
        if (item.started_on and item.started_on > day) or (
            item.retired_on and item.retired_on < day
        ):
            continue
        return item.id
    return None


# --- Importing -------------------------------------------------------------------------------


def _complete(
    activity: Activity, parsed: ParsedActivity, day: dt.date, zone: str, source: str = SOURCE
) -> None:
    """Add a recording's measurements to an activity that already exists.

    An activity entered by hand takes the device's measurements and start time; one that
    already has a recording keeps its own and only fills gaps. What only you know (type,
    title, effort, notes, gear) is never overwritten."""
    by_hand = activity.source in MANUAL_SOURCES
    for name in DEVICE_FIELDS:
        value = plausible(name, getattr(parsed, name))
        if value is not None and (by_hand or getattr(activity, name) is None):
            setattr(activity, name, value)
    if by_hand or activity.start_at is None:
        activity.start_at = parsed.start_at
        activity.local_date = day
        activity.timezone = zone
    for name in PERSONAL_FIELDS:
        value = plausible(name, getattr(parsed, name))
        if value is not None and getattr(activity, name) is None:
            setattr(activity, name, value)
    if parsed.device and "device" not in activity.extra:
        activity.extra = {**activity.extra, "device": parsed.device}
    if by_hand:
        activity.source = source
        activity.external_id = parsed.external_id


def _add_or_complete(
    db: Session,
    user: User,
    parsed: ParsedActivity,
    profile_zone: str,
    exclude: set[uuid.UUID],
    source: str = SOURCE,
) -> tuple[Activity, Status]:
    day, zone = local_timing(parsed, profile_zone)
    activity_type = resolve_type(parsed)
    existing = db.scalar(
        select(Activity).where(
            Activity.user_id == user.id,
            Activity.source == source,
            Activity.external_id == parsed.external_id,
        )
    )
    if existing is None:
        recorded = Recorded(
            type=activity_type,
            local_date=day,
            start_at=parsed.start_at,
            duration_s=parsed.duration_s,
            moving_s=parsed.moving_s,
            distance_m=parsed.distance_m,
        )
        existing = find_same_session(db, user.id, recorded, exclude=exclude)
    if existing is not None and existing.id not in exclude:
        _complete(existing, parsed, day, zone, source)
        db.flush()
        return existing, "merged"

    activity = Activity(
        id=uuid7(),
        user_id=user.id,
        type=activity_type,
        local_date=day,
        start_at=parsed.start_at,
        timezone=zone,
        gear_id=_default_gear(db, user.id, activity_type, day),
        extra={"device": parsed.device} if parsed.device else {},
        source=source,
        external_id=parsed.external_id,
        **{name: plausible(name, getattr(parsed, name)) for name in DEVICE_FIELDS},
        **{name: plausible(name, getattr(parsed, name)) for name in PERSONAL_FIELDS},
    )
    db.add(activity)
    db.flush()
    return activity, "added"


LAP_FIELDS = (
    "duration_s",
    "moving_s",
    "distance_m",
    "elevation_gain_m",
    "elevation_loss_m",
    "avg_hr",
    "max_hr",
    "avg_cadence",
    "calories",
)


def _lap(lap: ParsedLap, activity_id: uuid.UUID, file_id: uuid.UUID, position: int) -> ActivityLap:
    power = (
        lap.avg_power_w if lap.avg_power_w is not None and 0 <= lap.avg_power_w <= 3000 else None
    )
    return ActivityLap(
        id=uuid7(),
        activity_id=activity_id,
        file_id=file_id,
        position=position,
        start_at=lap.start_at,
        avg_power_w=power,
        intensity=lap.intensity,
        trigger=lap.trigger,
        **{name: plausible(name, getattr(lap, name)) for name in LAP_FIELDS},
    )


def _store_details(db: Session, activity: Activity, parsed: ParsedActivity, file_id: uuid.UUID):
    """Samples and laps, unless the activity has them from an earlier recording."""
    has_stream = db.get(ActivityStream, activity.id) is not None
    has_laps = db.scalar(select(ActivityLap.id).where(ActivityLap.activity_id == activity.id))
    if has_stream or has_laps:
        return
    samples = parsed.samples
    if len(samples.get("t", [])) >= 2:
        db.add(
            ActivityStream(
                activity_id=activity.id,
                file_id=file_id,
                point_count=len(samples["t"]),
                has_route=streams.has_route(samples),
                channels=list(samples),
                data=streams.encode(samples),
            )
        )
    for position, lap in enumerate(parsed.laps):
        db.add(_lap(lap, activity.id, file_id, position))
    db.flush()


def _archive(files_dir: Path, relative: str, content: bytes) -> None:
    target = files_dir / relative
    if target.exists():
        return
    target.parent.mkdir(parents=True, exist_ok=True)
    partial = target.with_name(target.name + ".part")
    partial.write_bytes(content)
    os.replace(partial, target)


def import_recording(
    db: Session, user: User, incoming: Incoming, *, files_dir: Path, origin: str
) -> list[Outcome]:
    """Import one recording. The caller commits (or rolls back on an exception)."""
    name = incoming.name
    content = incoming.content
    kind = KINDS.get(PurePosixPath(name.lower()).suffix) or sniff(content)
    if kind is None:
        return [Outcome(name, "skipped", "Not a FIT, GPX or TCX file")]
    profile_zone = get_profile(db, user).timezone  # before any change: creating it commits
    sha256 = hashlib.sha256(content).hexdigest()
    known = db.scalar(
        select(ActivityFile).where(ActivityFile.user_id == user.id, ActivityFile.sha256 == sha256)
    )
    if known is not None:
        return [Outcome(name, "duplicate", "Already imported", known.activity_id)]
    try:
        sessions = parse(kind, content, fallback_id=f"{kind}:sha-{sha256[:24]}")
    except NotAnActivity as error:
        return [Outcome(name, "skipped", str(error))]
    except FileProblem as error:
        return [Outcome(name, "failed", str(error))]
    except Exception:
        log.exception("Couldn't read %s", name)
        return [Outcome(name, "failed", "The file couldn't be read")]
    if not sessions:
        return [Outcome(name, "skipped", "The file holds no activity")]

    recording_id = sessions[0].external_id
    same = db.scalar(
        select(ActivityFile).where(
            ActivityFile.user_id == user.id, ActivityFile.recording_id == recording_id
        )
    )
    if same is not None:
        return [Outcome(name, "duplicate", "Already imported from another copy", same.activity_id)]

    outcomes: list[Outcome] = []
    activities: list[Activity] = []
    for parsed in sessions:
        activity, status = _add_or_complete(
            db, user, parsed, profile_zone, exclude={a.id for a in activities}
        )
        activities.append(activity)
        message = "; ".join(dict.fromkeys(parsed.notes)) or None
        outcomes.append(Outcome(name, status, message, activity.id))

    first = activities[0]
    relative = f"{user.id}/{first.local_date.year}/{sha256}.{kind}"
    file = ActivityFile(
        id=uuid7(),
        user_id=user.id,
        activity_id=first.id,
        kind=kind,
        original_name=name[:255],
        size_bytes=len(content),
        sha256=sha256,
        recording_id=recording_id,
        path=relative,
        origin=origin,
    )
    db.add(file)
    db.flush()
    for parsed, activity in zip(sessions, activities, strict=True):
        _store_details(db, activity, parsed, file.id)
        link_activity(db, activity)
    _archive(files_dir, relative, content)
    return outcomes


def import_upload(
    db: Session,
    user: User,
    name: str,
    source: bytes | IO[bytes],
    *,
    files_dir: Path,
    origin: str,
) -> list[Outcome]:
    """Import every recording in a file, committing each one as it's done."""
    outcomes: list[Outcome] = []
    for item in unpack(name, source):
        if isinstance(item, Outcome):
            outcomes.append(item)
            continue
        try:
            outcomes.extend(import_recording(db, user, item, files_dir=files_dir, origin=origin))
            db.commit()
        except Exception:
            db.rollback()
            log.exception("Importing %s failed", item.name)
            outcomes.append(Outcome(item.name, "failed", "Something went wrong importing it"))
    return outcomes


def import_summary(
    db: Session, user: User, parsed: ParsedActivity, source: str
) -> tuple[Activity, Status]:
    """An activity known only from a service's summary (no file to keep): added, or used to
    complete the activity logged for the same session. The caller commits."""
    profile_zone = get_profile(db, user).timezone  # before any change: creating it commits
    activity, status = _add_or_complete(db, user, parsed, profile_zone, set(), source)
    link_activity(db, activity)
    return activity, status


def remove_files(files_dir: Path, paths: list[str]) -> None:
    """Delete archived originals (after their activity was deleted)."""
    for relative in paths:
        target = (files_dir / relative).resolve()
        if files_dir.resolve() in target.parents:
            target.unlink(missing_ok=True)


def file_paths(db: Session, activity_id: uuid.UUID) -> list[str]:
    return list(
        db.scalars(select(ActivityFile.path).where(ActivityFile.activity_id == activity_id))
    )
