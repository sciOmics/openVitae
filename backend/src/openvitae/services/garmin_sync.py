"""Fetching activities and daily wellness from Garmin Connect, a little at a time.

Each run fetches what's new since the last one, then works back through history (by default
the 30 days before linking; further if asked), a batch per run, so Garmin never sees a burst
of requests. Activities come in as their original FIT files, through the same
pipeline as uploads (services/recordings.py), so they're matched with what you logged by
hand. Daily numbers (resting heart rate, HRV, sleep, steps…) become measurements; a reading you
entered yourself for the same day wins.
"""

import datetime as dt
import logging
import threading
import uuid
from collections import Counter
from collections.abc import Callable, Collection
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Literal, get_args
from zoneinfo import ZoneInfo

from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session, sessionmaker

from openvitae.api.profile import get_profile, hidden_features
from openvitae.catalog import METRICS, bind_user_catalog
from openvitae.config import Settings
from openvitae.ids import uuid7
from openvitae.models import Activity, Connection, ConnectorItem, Gear, Measurement, User
from openvitae.services.catalog import load_user_catalog
from openvitae.services.garmin import (
    GarminSession,
    SignedOut,
    SlowDown,
    Unavailable,
    open_session,
    token_dir,
)
from openvitae.services.parsing import ParsedActivity
from openvitae.services.recordings import import_summary, import_upload

log = logging.getLogger(__name__)

PROVIDER = "garmin"
# How far behind the newest activity seen to look for ones that reached Garmin late.
LATE_DAYS = 7
FIRST_DAYS = 30  # how far back a new connection starts
ACTIVITIES_PER_RUN = 25
DAYS_PER_RUN = 14
RECENT_DAYS = 3  # fetched again each run: Garmin finalises sleep and HRV after you wake
HISTORY_WINDOW_DAYS = 30
PAGE = 50
SLOW_DOWN_PAUSE = dt.timedelta(hours=1)

# Garmin activity types (typeKey) -> openVitae types, for activities without a file.
GARMIN_TYPES = {
    "running": "run",
    "street_running": "run",
    "track_running": "run",
    "trail_running": "trail_run",
    "treadmill_running": "treadmill_run",
    "indoor_running": "treadmill_run",
    "virtual_run": "treadmill_run",
    "walking": "walk",
    "casual_walking": "walk",
    "speed_walking": "walk",
    "hiking": "hike",
    "cycling": "bike",
    "road_biking": "bike",
    "mountain_biking": "bike",
    "gravel_cycling": "bike",
    "indoor_cycling": "bike",
    "virtual_ride": "bike",
    "lap_swimming": "swim",
    "open_water_swimming": "swim",
    "strength_training": "strength",
    "yoga": "yoga",
    "pilates": "mobility",
    "stair_climbing": "stair_climber",
    "floor_climbing": "stair_climber",
}


@dataclass
class SyncReport:
    activities: Counter = field(default_factory=Counter)
    days: int = 0


def _now() -> dt.datetime:
    return dt.datetime.now(dt.UTC)


def _parse_time(text: Any) -> dt.datetime | None:
    if not isinstance(text, str):
        return None
    try:
        value = dt.datetime.fromisoformat(text.replace(" ", "T"))
    except ValueError:
        return None
    return value.replace(tzinfo=dt.UTC) if value.tzinfo is None else value.astimezone(dt.UTC)


def _number(value: Any) -> float | None:
    if isinstance(value, bool) or not isinstance(value, int | float):
        return None
    return float(value)


def _fetched(db: Session, user_id: uuid.UUID, activity_id: str) -> bool:
    return (
        db.scalar(
            select(ConnectorItem.id).where(
                ConnectorItem.user_id == user_id,
                ConnectorItem.provider == PROVIDER,
                ConnectorItem.kind == "activity",
                ConnectorItem.external_id == activity_id,
            )
        )
        is not None
    )


def summary_activity(item: dict[str, Any]) -> ParsedActivity | None:
    """An activity from Garmin's summary alone, for one with no file (entered on the website)."""
    start = _parse_time(item.get("startTimeGMT"))
    if start is None:
        return None
    local = _parse_time(item.get("startTimeLocal"))
    type_key = (item.get("activityType") or {}).get("typeKey")
    cadence = _number(item.get("averageRunningCadenceInStepsPerMinute"))
    return ParsedActivity(
        kind="garmin",
        external_id=f"garmin:{item.get('activityId')}",
        type=GARMIN_TYPES.get(type_key, "other"),
        start_at=start,
        utc_offset=(local - start) if local else None,
        title=(item.get("activityName") or None),
        duration_s=_number(item.get("elapsedDuration")) or _number(item.get("duration")),
        moving_s=_number(item.get("movingDuration")) or _number(item.get("duration")),
        distance_m=_number(item.get("distance")) or None,
        elevation_gain_m=_number(item.get("elevationGain")),
        elevation_loss_m=_number(item.get("elevationLoss")),
        avg_hr=round(hr) if (hr := _number(item.get("averageHR"))) else None,
        max_hr=round(hr) if (hr := _number(item.get("maxHR"))) else None,
        avg_cadence=round(cadence) if cadence else None,
        calories=round(kcal) if (kcal := _number(item.get("calories"))) else None,
    )


def _local_gear(db: Session, user_id: uuid.UUID, items: list[dict[str, Any]]) -> Gear | None:
    """Your gear that Garmin's gear for an activity is called, by name or by an alias."""
    names = {
        str(item.get(key)).strip().casefold()
        for item in items
        for key in ("displayName", "customMakeModel")
        if item.get(key)
    }
    if not names:
        return None
    for gear in db.scalars(select(Gear).where(Gear.user_id == user_id)):
        known = {gear.name.strip().casefold(), *(a.strip().casefold() for a in gear.aliases or [])}
        if known & names:
            return gear
    return None


def _import_activity(
    db: Session, user: User, session: GarminSession, item: dict[str, Any], files_dir: Path
) -> str:
    """Fetch one activity: its original file, or the summary of one typed in on the website.

    A failed download stops the run (it's tried again next time) rather than settling for the
    summary, which has no route, laps or samples."""
    activity_id = str(item.get("activityId"))
    outcomes = []
    if not item.get("manualActivity"):
        data = session.original_file(int(activity_id))
        outcomes = import_upload(
            db, user, f"garmin-{activity_id}.zip", data, files_dir=files_dir, origin=PROVIDER
        )
    main = next((o for o in outcomes if o.activity_id), None)
    status, message, local_id = "skipped", "Nothing to import", None
    if main is not None:
        status, message, local_id = main.status, main.message, main.activity_id
        activity = db.get(Activity, local_id)
        name = (item.get("activityName") or "").strip()
        if activity is not None and name and not activity.title:
            activity.title = name[:200]
        if activity is not None and status in ("added", "merged"):
            # Garmin's training load and effect, when the file didn't carry them.
            training = {
                key: round(value, 1)
                for key, field_name in (
                    ("training_load", "activityTrainingLoad"),
                    ("aerobic_effect", "aerobicTrainingEffect"),
                    ("anaerobic_effect", "anaerobicTrainingEffect"),
                )
                if (value := _number(item.get(field_name))) is not None
                and key not in activity.extra
            }
            if training:
                activity.extra = {**activity.extra, **training}
            # The shoes picked in Garmin Connect, if they're known here; on a new activity they
            # beat the type's default, on one logged by hand they only fill a gap.
            gear = _local_gear(db, user.id, session.activity_gear(int(activity_id)))
            if gear is not None and (status == "added" or activity.gear_id is None):
                activity.gear_id = gear.id
    elif (parsed := summary_activity(item)) is not None:
        activity, status = import_summary(db, user, parsed, PROVIDER)
        local_id, message = activity.id, None
    elif outcomes:
        status, message = outcomes[0].status, outcomes[0].message
    db.add(
        ConnectorItem(
            id=uuid7(),
            user_id=user.id,
            provider=PROVIDER,
            kind="activity",
            external_id=activity_id,
            activity_id=local_id,
            status=status,
            message=message,
        )
    )
    db.commit()
    return status


def _sync_new_activities(
    db: Session,
    user: User,
    connection: Connection,
    session: GarminSession,
    files_dir: Path,
    report: SyncReport,
) -> None:
    cursor = connection.activities_until
    # A watch can reach Garmin days after an activity that started later (it synced from
    # another device first), so look back a little behind the newest seen; what was fetched
    # already is skipped.
    since = (
        cursor - dt.timedelta(days=LATE_DAYS) if cursor else _now() - dt.timedelta(days=FIRST_DAYS)
    )
    waiting: list[tuple[dt.datetime, dict[str, Any]]] = []
    start = 0
    while start < 20 * PAGE:
        page = session.activities(start, PAGE)
        newer = [(t, item) for item in page if (t := _parse_time(item.get("startTimeGMT")))]
        waiting.extend(
            (t, item)
            for t, item in newer
            if t > since and not _fetched(db, user.id, str(item.get("activityId")))
        )
        if len(page) < PAGE or any(t <= since for t, _ in newer):
            break
        start += PAGE
    waiting.sort(key=lambda pair: pair[0])  # oldest first
    for started, item in waiting[:ACTIVITIES_PER_RUN]:
        report.activities[_import_activity(db, user, session, item, files_dir)] += 1
        if cursor is None or started > cursor:
            cursor = connection.activities_until = started
        db.commit()


def _sync_activity_history(
    db: Session,
    user: User,
    connection: Connection,
    session: GarminSession,
    files_dir: Path,
    report: SyncReport,
) -> None:
    until = connection.activities_history_to
    if connection.history_from is None or until is None or until <= connection.history_from:
        return
    first = max(connection.history_from, until - dt.timedelta(days=HISTORY_WINDOW_DAYS))
    items = session.activities_between(first, until - dt.timedelta(days=1))
    todo = [item for item in items if not _fetched(db, user.id, str(item.get("activityId")))]
    todo.sort(key=lambda item: item.get("startTimeGMT") or "")
    budget = max(0, ACTIVITIES_PER_RUN - sum(report.activities.values()))
    for item in todo[:budget]:
        report.activities[_import_activity(db, user, session, item, files_dir)] += 1
    if len(todo) <= budget:
        connection.activities_history_to = first  # this window is done
    db.commit()


# --- Daily wellness ---------------------------------------------------------------------------


def _readiness(entries: list[dict[str, Any]]) -> float | None:
    """The morning score, else the first one of the day."""
    if not entries:
        return None
    morning = [e for e in entries if e.get("inputContext") == "AFTER_WAKEUP_RESET"]
    return _number((morning or entries)[0].get("score"))


def _vo2max(data: Any) -> float | None:
    entries = data if isinstance(data, list) else [data]
    for entry in entries:
        generic = (entry or {}).get("generic") if isinstance(entry, dict) else None
        if isinstance(generic, dict):
            value = _number(generic.get("vo2MaxPreciseValue")) or _number(
                generic.get("vo2MaxValue")
            )
            if value:
                return value
    return None


# What can be brought in, each of which can be left out (Connection.left_out): the daily
# numbers, by metric key, and what Garmin says about your training.
GarminItem = Literal[
    "resting_hr", "hrv", "sleep_duration", "sleep_score", "steps", "energy_out", "stress",
    "body_battery", "vo2max", "training_readiness", "training_status", "race_predictions",
]  # fmt: skip
GARMIN_ITEMS: tuple[str, ...] = get_args(GarminItem)
DAILY_METRICS = GARMIN_ITEMS[:-2]

# Which of Garmin's answers each daily number comes from, so one that's left out isn't asked.
_SUMMARY = {"resting_hr", "steps", "energy_out", "stress", "body_battery"}


def day_values(
    session: GarminSession, day: dt.date, left_out: Collection[str] = ()
) -> dict[str, float]:
    """One day's numbers, by metric key, without those left out. Garmin uses negative values
    for "not enough data"."""
    wanted = set(DAILY_METRICS) - set(left_out)
    values: dict[str, float | None] = {}
    if wanted & _SUMMARY:
        summary = session.daily_summary(day)
        values |= {
            "resting_hr": _number(summary.get("restingHeartRate")),
            "steps": _number(summary.get("totalSteps")),
            "energy_out": _number(summary.get("totalKilocalories")),
            "stress": _number(summary.get("averageStressLevel")),
            "body_battery": _number(summary.get("bodyBatteryHighestValue")),
        }
    if wanted & {"sleep_duration", "sleep_score"}:
        sleep = (session.sleep(day) or {}).get("dailySleepDTO") or {}
        sleep_scores = (sleep.get("sleepScores") or {}).get("overall") or {}
        seconds = _number(sleep.get("sleepTimeSeconds"))
        values["sleep_score"] = _number(sleep_scores.get("value"))
        values["sleep_duration"] = seconds / 3600 if seconds else None
    if "hrv" in wanted:
        values["hrv"] = _number(
            ((session.hrv(day) or {}).get("hrvSummary") or {}).get("lastNightAvg")
        )
    if "training_readiness" in wanted:
        values["training_readiness"] = _readiness(session.training_readiness(day))
    if "vo2max" in wanted:
        values["vo2max"] = _vo2max(session.max_metrics(day))
    return {
        key: value
        for key, value in values.items()
        if key in wanted
        and value is not None
        and value > 0
        and METRICS[key].min_value <= value <= METRICS[key].max_value
    }


# Garmin's training status: the word its feedback phrase starts with ("PRODUCTIVE_6"), else
# its number for it.
TRAINING_STATUSES = (
    "productive", "maintaining", "recovery", "unproductive", "detraining", "peaking",
    "overreaching", "strained",
)  # fmt: skip
STATUS_CODES = {
    1: "detraining", 2: "recovery", 3: "maintaining", 4: "productive", 5: "peaking",
    6: "overreaching", 7: "unproductive", 8: "strained",
}  # fmt: skip
PREDICTION_KEYS = {
    "time5K": "5000", "time10K": "10000", "timeHalfMarathon": "21097.5", "timeMarathon": "42195",
}  # fmt: skip


def training_status(data: Any) -> str | None:
    """The status on the primary training device, from Garmin's training status answer."""
    latest = ((data or {}).get("mostRecentTrainingStatus") or {}).get("latestTrainingStatusData")
    if not isinstance(latest, dict):
        return None
    entries = [e for e in latest.values() if isinstance(e, dict)]
    entries.sort(key=lambda e: not e.get("primaryTrainingDevice"))
    for entry in entries:
        phrase = entry.get("trainingStatusFeedbackPhrase")
        if isinstance(phrase, str) and (word := phrase.split("_")[0].lower()) in TRAINING_STATUSES:
            return word
        if (status := STATUS_CODES.get(entry.get("trainingStatus"))) is not None:
            return status
    return None


def race_predictions(data: Any) -> dict[str, float]:
    """Seconds by distance in metres, from Garmin's latest race predictions."""
    if isinstance(data, list):
        data = data[-1] if data else None
    if not isinstance(data, dict):
        return {}
    return {
        metres: seconds
        for key, metres in PREDICTION_KEYS.items()
        if (seconds := _number(data.get(key))) is not None and 60 <= seconds <= 24 * 3600
    }


def _sync_status(
    db: Session, connection: Connection, session: GarminSession, today: dt.date
) -> None:
    """Training status and race predictions, once a day, unless they're left out."""
    if connection.status_checked_on == today:
        return
    left_out = set(connection.left_out or ())
    status = (
        None if "training_status" in left_out else training_status(session.training_status(today))
    )
    if status is not None:
        connection.training_status = status
        connection.training_status_on = today
    predictions = (
        {} if "race_predictions" in left_out else race_predictions(session.race_predictions())
    )
    if predictions:
        connection.race_predictions = predictions
        connection.predictions_on = today
    connection.status_checked_on = today
    db.commit()


def drop_watch_readings(db: Session, user_id: uuid.UUID, metric: str, day: dt.date) -> None:
    """Remove the watch's reading of a metric for a day, which one of your own replaces
    (rather than being averaged with it)."""
    db.execute(
        delete(Measurement).where(
            Measurement.user_id == user_id,
            Measurement.metric == metric,
            Measurement.local_date == day,
            Measurement.source == PROVIDER,
        )
    )


def fetched_counts(db: Session, connection: Connection) -> dict[str, int]:
    """How much has been brought in of each item: days of readings for a daily number, 1 for
    a training status or race predictions that are kept."""
    rows = db.execute(
        select(Measurement.metric, func.count())
        .where(
            Measurement.user_id == connection.user_id,
            Measurement.source == PROVIDER,
            Measurement.metric.in_(DAILY_METRICS),
        )
        .group_by(Measurement.metric)
    )
    counts: dict[str, int] = {metric: count for metric, count in rows}
    if connection.training_status is not None:
        counts["training_status"] = 1
    if connection.race_predictions:
        counts["race_predictions"] = 1
    return counts


def forget(db: Session, connection: Connection, item: str) -> None:
    """Remove what was brought in of one item. Readings you entered yourself stay."""
    if item == "training_status":
        connection.training_status = connection.training_status_on = None
    elif item == "race_predictions":
        connection.race_predictions = connection.predictions_on = None
    else:
        db.execute(
            delete(Measurement).where(
                Measurement.user_id == connection.user_id,
                Measurement.source == PROVIDER,
                Measurement.metric == item,
            )
        )


def _save_day(db: Session, user: User, day: dt.date, values: dict[str, float]) -> None:
    for metric, value in values.items():
        # A reading you entered yourself that day wins over the watch.
        by_hand = db.scalar(
            select(Measurement.id).where(
                Measurement.user_id == user.id,
                Measurement.metric == metric,
                Measurement.local_date == day,
                Measurement.source != PROVIDER,
            )
        )
        if by_hand is not None:
            drop_watch_readings(db, user.id, metric, day)
            continue
        external_id = f"{metric}:{day.isoformat()}"
        existing = db.scalar(
            select(Measurement).where(
                Measurement.user_id == user.id,
                Measurement.source == PROVIDER,
                Measurement.external_id == external_id,
            )
        )
        if existing is None:
            db.add(
                Measurement(
                    id=uuid7(),
                    user_id=user.id,
                    metric=metric,
                    value=value,
                    local_date=day,
                    source=PROVIDER,
                    external_id=external_id,
                )
            )
        elif existing.value != value:
            existing.value = value


def _sync_wellness(
    db: Session,
    user: User,
    connection: Connection,
    session: GarminSession,
    today: dt.date,
    report: SyncReport,
) -> None:
    if connection.wellness_until is None:
        first = today - dt.timedelta(days=RECENT_DAYS - 1)  # older days come as history
    else:
        first = min(connection.wellness_until - dt.timedelta(days=RECENT_DAYS - 1), today)
    day = first
    while day <= today and report.days < DAYS_PER_RUN:
        _save_day(db, user, day, day_values(session, day, connection.left_out or ()))
        connection.wellness_until = day
        db.commit()
        report.days += 1
        day += dt.timedelta(days=1)


def _sync_wellness_history(
    db: Session, user: User, connection: Connection, session: GarminSession, report: SyncReport
) -> None:
    until = connection.wellness_history_to
    if connection.history_from is None or until is None:
        return
    day = until - dt.timedelta(days=1)
    while day >= connection.history_from and report.days < DAYS_PER_RUN:
        _save_day(db, user, day, day_values(session, day, connection.left_out or ()))
        connection.wellness_history_to = day
        db.commit()
        report.days += 1
        day -= dt.timedelta(days=1)


def sync_connection(
    db: Session,
    user: User,
    connection: Connection,
    session: GarminSession,
    *,
    files_dir: Path,
    today: dt.date,
) -> SyncReport:
    """One run for one person: what's new first, then some history."""
    bind_user_catalog(*load_user_catalog(db, user.id))
    report = SyncReport()
    if connection.sync_activities:
        _sync_new_activities(db, user, connection, session, files_dir, report)
        _sync_activity_history(db, user, connection, session, files_dir, report)
    if connection.sync_wellness:
        _sync_wellness(db, user, connection, session, today, report)
        _sync_status(db, connection, session, today)
        _sync_wellness_history(db, user, connection, session, report)
    return report


# --- Running it -------------------------------------------------------------------------------

_running: set[uuid.UUID] = set()
_running_lock = threading.Lock()

Opener = Callable[[Path, float], GarminSession]


def is_syncing(user_id: uuid.UUID) -> bool:
    with _running_lock:
        return user_id in _running


def claim(user_id: uuid.UUID) -> bool:
    """Mark a person's sync as running; False if one already is."""
    with _running_lock:
        if user_id in _running:
            return False
        _running.add(user_id)
        return True


def _release(user_id: uuid.UUID) -> None:
    with _running_lock:
        _running.discard(user_id)


def _profile_today(db: Session, user: User) -> dt.date:
    return dt.datetime.now(ZoneInfo(get_profile(db, user).timezone)).date()


def run_sync(
    settings: Settings,
    session_factory: sessionmaker,
    user_id: uuid.UUID | None = None,
    opener: Opener = open_session,
    claimed: bool = False,
) -> None:
    """Sync every connection (or one person's), skipping any already being synced.
    ``claimed``: the caller already marked this person's sync as running (see ``claim``)."""
    with session_factory() as db:
        query = (
            select(Connection)
            .join(User, User.id == Connection.user_id)
            .where(
                Connection.provider == PROVIDER,
                Connection.status == "connected",
                User.disabled_at.is_(None),  # not for an account the owner turned off
            )
        )
        if user_id is not None:
            query = query.where(Connection.user_id == user_id)
        ids = [(c.id, c.user_id) for c in db.scalars(query)]
        if user_id is None:  # the regular sync pauses for whoever turned Garmin off
            ids = [(c, owner) for c, owner in ids if "garmin" not in hidden_features(db, owner)]
    if claimed and not ids and user_id is not None:
        _release(user_id)
    for connection_id, owner_id in ids:
        if not (claimed and owner_id == user_id) and not claim(owner_id):
            continue
        try:
            _sync_one(settings, session_factory, connection_id, opener)
        finally:
            _release(owner_id)


def _sync_one(
    settings: Settings, session_factory: sessionmaker, connection_id: uuid.UUID, opener: Opener
) -> None:
    with session_factory() as db:
        connection = db.get(Connection, connection_id)
        user = db.get(User, connection.user_id)
        now = _now()
        if connection.paused_until and connection.paused_until > now:
            return
        connection.last_attempt_at = now
        db.commit()
        try:
            tokens = token_dir(settings.secrets_dir, user.id)
            session = opener(tokens, settings.garmin_request_delay_s)
            report = sync_connection(
                db,
                user,
                connection,
                session,
                files_dir=settings.files_dir,
                today=_profile_today(db, user),
            )
        except SignedOut as error:
            db.rollback()
            connection.status = "signed_out"
            connection.last_error = str(error)
        except SlowDown as error:
            db.rollback()
            connection.paused_until = _now() + SLOW_DOWN_PAUSE
            connection.last_error = str(error)
        except Unavailable as error:
            db.rollback()
            connection.last_error = str(error)
        except Exception:
            db.rollback()
            log.exception("Garmin sync failed")
            connection.last_error = "Something went wrong while syncing; see the server log"
        else:
            connection.last_sync_at = _now()
            connection.last_error = None
            if session.account_name:
                connection.account_name = session.account_name[:200]
            log.info(
                "Garmin sync: %s, %d days of daily data",
                dict(report.activities) or "no new activities",
                report.days,
            )
        db.commit()
