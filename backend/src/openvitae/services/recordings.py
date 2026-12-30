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
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from pydantic import TypeAdapter, ValidationError
from sqlalchemy import func, select
from sqlalchemy.orm import Session, sessionmaker
from tzfpy import get_tz

from openvitae.api.profile import get_profile
from openvitae.catalog import activity_types
from openvitae.ids import uuid7
from openvitae.models import Activity, ActivityFile, ActivityLap, ActivityStream, Gear, User
from openvitae.services import streams
from openvitae.services.efforts import record_best_efforts, refresh_best_efforts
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
from openvitae.services.watch_sets import add_watch_sets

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


# Zones whose offset isn't a whole number of hours (no Etc/GMT zone has one), for a recording
# whose device kept only its UTC offset: one that has that offset at that moment stands in.
PART_HOUR_ZONES = (
    "Asia/Kolkata",
    "Asia/Kathmandu",
    "Asia/Tehran",
    "Asia/Kabul",
    "Asia/Yangon",
    "Australia/Adelaide",
    "Australia/Darwin",
    "Australia/Eucla",
    "Australia/Lord_Howe",
    "America/St_Johns",
    "Pacific/Chatham",
    "Pacific/Marquesas",
)


def _zone_for_offset(offset: dt.timedelta, at: dt.datetime) -> str | None:
    """A zone with that UTC offset at that moment: e.g. +02:00 -> Etc/GMT-2 (sign inverted),
    +05:30 -> Asia/Kolkata."""
    hours, remainder = divmod(int(offset.total_seconds()), 3600)
    if not remainder:
        if not -12 <= hours <= 14:
            return None
        return "UTC" if hours == 0 else f"Etc/GMT{-hours:+d}"
    return next((z for z in PART_HOUR_ZONES if ZoneInfo(z).utcoffset(at) == offset), None)


def _zone_where_it_started(parsed: ParsedActivity) -> str | None:
    """The time zone at the recording's first position, if it has one (worked out offline)."""
    samples = parsed.samples
    for lat, lon in zip(samples.get("lat", []), samples.get("lon", []), strict=False):
        if lat is not None and lon is not None:
            name = get_tz(lon, lat)
            try:
                ZoneInfo(name)
            except (ValueError, ZoneInfoNotFoundError):
                return None
            return name
    return None


def local_timing(parsed: ParsedActivity, profile_zone: str) -> tuple[dt.date, str]:
    """The local date and the time zone to keep: the profile's, unless the recording happened
    where the clock says otherwise (you were travelling): by where it started, else by the UTC
    offset the device recorded (GPX and TCX files keep neither offset nor zone)."""
    at_home = parsed.start_at.astimezone(ZoneInfo(profile_zone))
    if (where := _zone_where_it_started(parsed)) is not None:
        there = parsed.start_at.astimezone(ZoneInfo(where))
        if there.utcoffset() == at_home.utcoffset():
            return at_home.date(), profile_zone
        return there.date(), where
    if parsed.utc_offset is None or at_home.utcoffset() == parsed.utc_offset:
        return at_home.date(), profile_zone
    local_date = (parsed.start_at + parsed.utc_offset).date()
    return local_date, _zone_for_offset(parsed.utc_offset, parsed.start_at) or profile_zone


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


def _stored(value: Any) -> Any:
    """A value as it can be kept in JSON (dates as ISO text)."""
    return value.isoformat() if isinstance(value, dt.date | dt.datetime) else value


def _complete(
    activity: Activity, parsed: ParsedActivity, day: dt.date, zone: str, source: str = SOURCE
) -> dict[str, Any]:
    """Add a recording's measurements to an activity that already exists, and return the
    values it replaced (to separate them again later).

    An activity entered by hand takes the device's measurements and start time; one that
    already has a recording keeps its own and only fills gaps. What only you know (type,
    title, effort, notes, gear) is never overwritten."""
    replaced: dict[str, Any] = {}

    def change(name: str, value: Any) -> None:
        if getattr(activity, name) != value:
            replaced.setdefault(name, _stored(getattr(activity, name)))
            setattr(activity, name, value)

    by_hand = activity.source in MANUAL_SOURCES
    for name in DEVICE_FIELDS:
        value = plausible(name, getattr(parsed, name))
        if value is not None and (by_hand or getattr(activity, name) is None):
            change(name, value)
    if by_hand or activity.start_at is None:
        change("start_at", parsed.start_at)
        change("local_date", day)
        change("timezone", zone)
    for name in PERSONAL_FIELDS:
        value = plausible(name, getattr(parsed, name))
        if value is not None and getattr(activity, name) is None:
            change(name, value)
    if parsed.device and "device" not in activity.extra:
        activity.extra = {**activity.extra, "device": parsed.device}
        replaced["device"] = None
    missing = {k: v for k, v in parsed.training.items() if k not in activity.extra}
    if missing:
        activity.extra = {**activity.extra, **missing}
        replaced.setdefault("training", sorted(missing))
    if by_hand:
        change("source", source)
        change("external_id", parsed.external_id)
    return replaced


def _add_or_complete(
    db: Session,
    user: User,
    parsed: ParsedActivity,
    profile_zone: str,
    exclude: set[uuid.UUID],
    source: str = SOURCE,
) -> tuple[Activity, Status, dict[str, Any] | None]:
    """The activity for a recorded session: an existing one completed with it (with what was
    replaced there), or a new one."""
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
        replaced = _complete(existing, parsed, day, zone, source)
        db.flush()
        return existing, "merged", replaced
    return _new_activity(db, user, parsed, day, zone, source), "added", None


def _new_activity(
    db: Session, user: User, parsed: ParsedActivity, day: dt.date, zone: str, source: str
) -> Activity:
    activity_type = resolve_type(parsed)
    activity = Activity(
        id=uuid7(),
        user_id=user.id,
        type=activity_type,
        local_date=day,
        start_at=parsed.start_at,
        timezone=zone,
        gear_id=_default_gear(db, user.id, activity_type, day),
        extra={**({"device": parsed.device} if parsed.device else {}), **parsed.training},
        source=source,
        external_id=parsed.external_id,
        **{name: plausible(name, getattr(parsed, name)) for name in DEVICE_FIELDS},
        **{name: plausible(name, getattr(parsed, name)) for name in PERSONAL_FIELDS},
    )
    db.add(activity)
    db.flush()
    return activity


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
                hr_seconds=streams.hr_seconds(samples),
            )
        )
        record_best_efforts(db, activity, samples)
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
    replaced_first: dict[str, Any] | None = None
    for parsed in sessions:
        activity, status, replaced = _add_or_complete(
            db, user, parsed, profile_zone, exclude={a.id for a in activities}
        )
        if not activities:
            replaced_first = replaced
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
        replaced=replaced_first,
    )
    db.add(file)
    db.flush()
    for parsed, activity in zip(sessions, activities, strict=True):
        _store_details(db, activity, parsed, file.id)
        add_watch_sets(db, activity, parsed.sets)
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
    activity, status, _ = _add_or_complete(db, user, parsed, profile_zone, set(), source)
    link_activity(db, activity)
    return activity, status


class CannotSeparate(Exception):
    """Why a recording can't be separated from its activity; shown to the user."""


# Values kept as text in ``ActivityFile.replaced``, and how to turn them back.
_RESTORE = {"local_date": dt.date.fromisoformat, "start_at": dt.datetime.fromisoformat}


def separate_recording(
    db: Session, user: User, file: ActivityFile, files_dir: Path
) -> tuple[Activity, Activity]:
    """Undo a match: the recording becomes an activity of its own (with its samples and laps),
    and the activity it completed gets back the values it had. The caller commits."""
    if file.replaced is None:
        raise CannotSeparate("This recording made its activity; there's nothing to separate")
    try:
        content = (files_dir / file.path).read_bytes()
        sessions = parse(file.kind, content, fallback_id=f"{file.kind}:sha-{file.sha256[:24]}")
    except FileNotFoundError:
        raise CannotSeparate("The original file is missing from storage") from None
    except FileProblem as error:
        raise CannotSeparate(str(error)) from None
    if len(sessions) != 1:
        raise CannotSeparate("A recording of several sports can't be separated yet")
    profile_zone = get_profile(db, user).timezone
    original = db.get(Activity, file.activity_id)
    for name, value in file.replaced.items():
        if name == "device":
            original.extra = {k: v for k, v in original.extra.items() if k != "device"}
        elif name == "training":
            original.extra = {k: v for k, v in original.extra.items() if k not in value}
        else:
            restore = _RESTORE.get(name)
            setattr(original, name, restore(value) if restore and value is not None else value)
    db.flush()  # the original gives back the recording's external id before the new one takes it

    parsed = sessions[0]
    day, zone = local_timing(parsed, profile_zone)
    separated = _new_activity(db, user, parsed, day, zone, SOURCE)
    file.activity_id = separated.id
    file.replaced = None
    stream = db.get(ActivityStream, original.id)
    if stream is not None and stream.file_id == file.id:
        db.add(
            ActivityStream(
                activity_id=separated.id,
                file_id=file.id,
                point_count=stream.point_count,
                has_route=stream.has_route,
                channels=stream.channels,
                data=stream.data,
                hr_seconds=stream.hr_seconds,
            )
        )
        db.delete(stream)
    laps = db.scalars(
        select(ActivityLap).where(
            ActivityLap.activity_id == original.id, ActivityLap.file_id == file.id
        )
    )
    for lap in laps:
        lap.activity_id = separated.id
    db.flush()
    # A second recording of a session never had its samples kept: keep them now.
    _store_details(db, separated, parsed, file.id)
    db.flush()
    refresh_best_efforts(db, original.id)
    refresh_best_efforts(db, separated.id)
    link_activity(db, original)
    link_activity(db, separated)
    return original, separated


def _session_of(sessions: list[ParsedActivity], activity: Activity) -> ParsedActivity | None:
    """The session of a recording that an activity came from: the only one, or the one that
    started when it did."""
    if len(sessions) == 1:
        return sessions[0]
    if activity.start_at is None:
        return None
    start = activity.start_at.replace(tzinfo=dt.UTC)
    return min(sessions, key=lambda s: abs(s.start_at - start), default=None)


def missing_samples(db: Session) -> bool:
    return (
        db.scalar(
            select(ActivityStream.activity_id).where(func.length(ActivityStream.data) == 0).limit(1)
        )
        is not None
    )


def rebuild_samples(files_dir: Path, session_factory: sessionmaker) -> int:
    """Samples left out of a lean backup (see backup.create_backup), rebuilt from their original
    files once it's been restored. Returns how many were."""
    rebuilt = 0
    with session_factory() as db:
        empty = db.scalars(select(ActivityStream).where(func.length(ActivityStream.data) == 0))
        for stream in list(empty):
            file = db.get(ActivityFile, stream.file_id) if stream.file_id else None
            activity = db.get(Activity, stream.activity_id)
            if file is None or activity is None:
                continue
            try:
                content = (files_dir / file.path).read_bytes()
                sessions = parse(
                    file.kind, content, fallback_id=f"{file.kind}:sha-{file.sha256[:24]}"
                )
            except (OSError, FileProblem) as error:
                log.warning("Couldn't rebuild the samples of %s: %s", file.path, error)
                continue
            parsed = _session_of(sessions, activity)
            if parsed is None or len(parsed.samples.get("t", [])) < 2:
                continue
            stream.data = streams.encode(parsed.samples)
            if stream.hr_seconds is None:  # not counted when the samples were left out
                stream.hr_seconds = streams.hr_seconds(parsed.samples)
            db.commit()  # one at a time: there can be many
            rebuilt += 1
    if rebuilt:
        log.info("Rebuilt the samples of %d recordings from their original files", rebuilt)
    return rebuilt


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
