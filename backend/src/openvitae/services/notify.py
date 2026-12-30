"""Notifications through ntfy (https://ntfy.sh, or a server you run), through Apprise to one
of the many services it supports, or as the app's own on the devices where they're turned on
(Web Push, see services/push.py): a summary of each week, a word when shoes pass the distance
you planned to retire them at, and if you ask for them, a reminder to weigh in and a word when
your training load jumps. Off until a destination is set in Settings; what's sent is short and
goes only there."""

import datetime as dt
import functools
import logging
import re
import urllib.error
import urllib.request
from collections.abc import Callable, Collection
from dataclasses import dataclass, field, replace
from pathlib import Path
from zoneinfo import ZoneInfo

import apprise
from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session, object_session, sessionmaker

from openvitae import __version__
from openvitae.api.gear import _usage as gear_usage
from openvitae.api.insights import WeekReport, training_load, week_report
from openvitae.api.profile import get_profile, hidden_features, hidden_of
from openvitae.catalog import bind_user_catalog
from openvitae.config import Settings
from openvitae.crypto import decrypt
from openvitae.models import Gear, Measurement, NotificationSettings, PushDevice, User
from openvitae.outgoing import fetch, public_only
from openvitae.services import push
from openvitae.services.catalog import load_user_catalog

log = logging.getLogger(__name__)

# The weekly summary goes out on the first day of the week, from this hour (local time).
SUMMARY_HOUR = 7
# Reminders and load alerts wait for the day: from SUMMARY_HOUR until this hour.
QUIET_FROM = 21
# A load ratio above this is reported once, and again only after it has come back to
# USUAL_RATIO or under (the top of the usual range on the Load and recovery screen).
JUMP_RATIO = 1.5
USUAL_RATIO = 1.3
METRES_PER_MILE = 1609.344


class NotifyFailed(Exception):
    """The notification server couldn't be reached or refused the message."""


@dataclass(frozen=True)
class Destination:
    """Where a message goes: an ntfy topic URL (with its token, if protected), an Apprise
    address, which may list several services, or the devices with the app's own notifications
    on."""

    channel: str  # ntfy | apprise | app
    address: str
    token: str | None = None
    devices: tuple[push.Device, ...] = ()
    # Where the key that signs for the devices is kept.
    secrets_dir: Path | None = None
    # Forgets a device whose subscription has ended (by its endpoint).
    forget: Callable[[str], None] | None = field(default=None, compare=False)
    # Only to public addresses: the person may not reach the server's own network.
    public_only: bool = False


Sender = Callable[[Destination, str, str], None]


def _send_ntfy(url: str, title: str, message: str, token: str | None) -> None:
    headers = {"Title": title.encode("utf-8"), "User-Agent": f"openVitae/{__version__}"}
    if token:
        headers["Authorization"] = f"Bearer {token}"
    request = urllib.request.Request(url, data=message.encode(), headers=headers, method="POST")
    try:
        # Not on to wherever a redirect points, which would take the token along.
        fetch(request, timeout=20, limit=64 * 1024)
    except (urllib.error.URLError, OSError, ValueError) as error:
        raise NotifyFailed(str(error)) from error


def _without_secrets(text: str, address: str) -> str:
    """Apprise's message, without any part of the address (which holds the credentials)."""
    for part in sorted(set(re.split(r"[/:@?&=,\s]+", address)), key=len, reverse=True):
        if len(part) >= 4:
            text = text.replace(part, "…")
    return text


def _send_apprise(address: str, title: str, message: str) -> None:
    services = apprise.Apprise()
    if not services.add(address):
        raise NotifyFailed("Apprise doesn't recognise that address")
    with apprise.LogCapture(level=logging.WARNING, fmt="%(message)s") as captured:
        sent = services.notify(title=title, body=message)
    if not sent:
        last = (captured.getvalue().strip().splitlines() or [""])[-1]
        raise NotifyFailed(_without_secrets(last, address) or "the service refused the message")


def _send_app(to: Destination, title: str, message: str) -> None:
    """To each device with the app's own notifications on. Fails only if none got it, so a
    message isn't sent again to those that did."""
    failure = "no device has them turned on: turn them on in Settings on your phone or computer"
    sent = 0
    for device in to.devices:
        try:
            push.deliver(to.secrets_dir, device, title, message)
            sent += 1
        except push.Gone:
            if to.forget is not None:
                to.forget(device.endpoint)
        except push.PushFailed as error:
            log.warning("Notification not sent to a device: %s", error)
            failure = str(error)
    if not sent:
        raise NotifyFailed(failure)


def send(to: Destination, title: str, message: str) -> None:
    """Send one message to an ntfy topic, through Apprise, or to the devices."""
    with public_only(to.public_only):
        if to.channel == "app":
            _send_app(to, title, message)
        elif to.channel == "apprise":
            if to.public_only:  # Apprise makes its own connections, which can't be checked
                raise NotifyFailed(APPRISE_FOR_LOCAL)
            _send_apprise(to.address, title, message)
        else:
            _send_ntfy(to.address, title, message, to.token)


APPRISE_FOR_LOCAL = (
    "Apprise is only for accounts the owner lets reach this server's own network:"
    " use an ntfy topic or the app's own notifications"
)


def valid_apprise_address(address: str) -> bool:
    """Whether Apprise knows every service in the address."""
    return apprise.Apprise().add(address)


@functools.cache
def _service_names() -> dict[str, str]:
    names: dict[str, str] = {}
    for schema in apprise.Apprise().details()["schemas"]:
        for protocol in [*(schema.get("protocols") or []), *(schema.get("secure_protocols") or [])]:
            names[protocol.lower()] = schema["service_name"]
    return names


def apprise_services(address: str) -> list[str]:
    """The services an Apprise address sends to, by name ("Telegram"), without credentials."""
    schemes = [p.split("://", 1)[0].lower() for p in re.split(r"[\s,]+", address) if "://" in p]
    return list(dict.fromkeys(_service_names().get(s, s) for s in schemes))


def _distance(metres: float, unit: str) -> str:
    return f"{metres / METRES_PER_MILE:.1f} mi" if unit == "mi" else f"{metres / 1000:.1f} km"


def _duration(seconds: float) -> str:
    minutes = round(seconds / 60)
    return f"{minutes // 60}h {minutes % 60:02d}m" if minutes >= 60 else f"{minutes}m"


def _against(value: float, usual: float | None, show: Callable[[float], str]) -> str:
    if usual is None or usual == 0:
        return show(value)
    change = round((value - usual) / usual * 100)
    if abs(change) < 5:
        return f"{show(value)}, about your usual"
    return f"{show(value)}, {change:+d}% on your usual {show(usual)}"


def summary_text(report: WeekReport, unit: str, hidden: Collection[str] = ()) -> tuple[str, str]:
    """The title and body of a week's summary: a few short lines, leaving out the parts of the
    app the person turned off."""
    first = report.start.strftime("%b %-d")
    last = report.end.strftime("%b %-d")
    lines = [f"{report.sessions} sessions · {_duration(report.duration_s)}"]
    if report.run_distance_m:
        lines.append(
            "Running "
            + _against(
                report.run_distance_m, report.run_distance_before_m, lambda m: _distance(m, unit)
            )
        )
    if report.load:
        lines.append("Load " + _against(report.load, report.load_before, lambda v: f"{v:,.0f}"))
    if report.planned and "plan" not in hidden:
        lines.append(f"Plan: {report.planned_done} of {report.planned} done")
    if report.records:
        lines.append("New records: " + ", ".join(r.label for r in report.records))
    numbers = {n.metric: n for n in report.numbers}
    recovery = [
        f"{name} {numbers[key].this_week:g}{suffix}"
        for key, name, suffix in (
            ("hrv", "HRV", " ms"),
            ("resting_hr", "resting HR", " bpm"),
            ("sleep_duration", "sleep", " h"),
        )
        if key in numbers and numbers[key].this_week is not None
    ]
    if recovery:
        lines.append(" · ".join(recovery))
    ongoing = [s for s in report.symptoms if s.resolved_on is None and "journal" not in hidden]
    if ongoing:
        lines.append("Ongoing: " + ", ".join(s.body_area or s.kind for s in ongoing))
    return f"Your week, {first} \u2013 {last}", "\n".join(lines)


def token_of(settings: Settings, entry: NotificationSettings) -> str | None:
    """The topic's access token, decrypted (None without one)."""
    return decrypt(settings.secrets_dir, entry.token_encrypted) if entry.token_encrypted else None


def _to_devices(settings: Settings, entry: NotificationSettings) -> Destination:
    db = object_session(entry)
    assert db is not None, "the settings are read from the database"
    found = db.scalars(select(PushDevice).where(PushDevice.user_id == entry.user_id))

    def forget(endpoint: str) -> None:
        gone = delete(PushDevice).where(PushDevice.endpoint == endpoint)
        if db.in_transaction():
            # With db's other changes: a session of its own would wait on db's write to finish.
            db.execute(gone)
            return
        with Session(db.get_bind()) as fresh:  # sent after db was done with
            fresh.execute(gone)
            fresh.commit()

    return Destination(
        "app",
        "",
        devices=tuple(push.Device(d.endpoint, d.p256dh, d.auth, d.origin) for d in found),
        secrets_dir=settings.secrets_dir,
        forget=forget,
    )


def destination_of(settings: Settings, entry: NotificationSettings) -> Destination:
    """Where this person's notifications go. A device whose subscription has ended is forgotten
    with the session's other changes while it's open (commit it), else straight away."""
    limited = not entry.user.reaches_local_network
    if entry.channel == "app":
        return replace(_to_devices(settings, entry), public_only=limited)
    if entry.channel == "apprise" and entry.apprise_encrypted:
        address = decrypt(settings.secrets_dir, entry.apprise_encrypted)
        return Destination("apprise", address, public_only=limited)
    return Destination("ntfy", entry.url, token_of(settings, entry), public_only=limited)


def _weekly(
    db: Session,
    user: User,
    entry: NotificationSettings,
    settings: Settings,
    now: dt.datetime,
    sender: Sender,
) -> None:
    profile = get_profile(db, user)
    local = now.astimezone(ZoneInfo(profile.timezone))
    first_day = 0 if profile.week_start == "monday" else 6
    if local.weekday() != first_day or local.hour < SUMMARY_HOUR:
        return
    this_week = local.date()
    if entry.last_summary_week == this_week:
        return
    report = week_report(user, db, this_week - dt.timedelta(days=7))
    title, body = summary_text(report, profile.distance_unit, hidden_of(profile))
    sender(destination_of(settings, entry), title, body)
    entry.last_summary_week = this_week


def _gear(
    db: Session, user: User, entry: NotificationSettings, settings: Settings, sender: Sender
) -> None:
    usage = gear_usage(db, user)
    unit = get_profile(db, user).distance_unit
    alerted = set(entry.gear_alerted or [])
    for gear in db.scalars(select(Gear).where(Gear.user_id == user.id, Gear.retired_on.is_(None))):
        if not gear.retire_at_m or str(gear.id) in alerted:
            continue
        total = gear.initial_distance_m + (usage.get(gear.id, (0, 0, None))[0] or 0)
        if total >= gear.retire_at_m:
            sender(
                destination_of(settings, entry),
                f"{gear.name} are due for retirement",
                f"They've done {_distance(total, unit)}, past the "
                f"{_distance(gear.retire_at_m, unit)} you planned to retire them at.",
            )
            alerted.add(str(gear.id))
    entry.gear_alerted = sorted(alerted)


def _weigh_in(
    db: Session,
    user: User,
    entry: NotificationSettings,
    settings: Settings,
    local: dt.datetime,
    sender: Sender,
) -> None:
    """Once per gap: when the latest weigh-in is ``weigh_in_days`` old. Never without one."""
    last = db.scalar(
        select(func.max(Measurement.local_date)).where(
            Measurement.user_id == user.id, Measurement.metric == "body_weight"
        )
    )
    if last is None or entry.weigh_in_reminded_for == last:
        return
    days = (local.date() - last).days
    if days < (entry.weigh_in_days or 0) or not SUMMARY_HOUR <= local.hour < QUIET_FROM:
        return
    sender(
        destination_of(settings, entry),
        "Time to weigh in",
        f"Your last weigh-in was {days} days ago, on {last.strftime('%a %b %-d')}.",
    )
    entry.weigh_in_reminded_for = last


def _load(
    db: Session,
    user: User,
    entry: NotificationSettings,
    settings: Settings,
    local: dt.datetime,
    sender: Sender,
) -> None:
    """When today's load ratio passes JUMP_RATIO; again once it has been back in range."""
    today = local.date()
    days = training_load(user, db, start=today, end=today).days
    ratio = days[-1].ratio if days else None
    if ratio is None:
        return
    if entry.load_alerted:
        if ratio <= USUAL_RATIO:
            entry.load_alerted = False
        return
    if ratio > JUMP_RATIO and SUMMARY_HOUR <= local.hour < QUIET_FROM:
        sender(
            destination_of(settings, entry),
            "Your training load jumped",
            f"Your load over the last week is {ratio:.2f} times your usual (the 28-day "
            "average). Sharp rises like this go with more injuries; Load and recovery has "
            "the details.",
        )
        entry.load_alerted = True


def run_notifications(
    settings: Settings,
    session_factory: sessionmaker,
    now: dt.datetime | None = None,
    sender: Sender = send,
) -> None:
    """Send whatever is due: weekly summaries, gear alerts, weigh-in reminders and load
    alerts. Runs every hour."""
    now = now or dt.datetime.now(dt.UTC)
    with session_factory() as db:

        def deliver(destination: Destination, title: str, message: str) -> None:
            # Whatever was noted so far is saved first: a send can take seconds, and it mustn't
            # hold the database's write lock meanwhile.
            db.commit()
            sender(destination, title, message)

        for entry in list(db.scalars(select(NotificationSettings))):
            user = db.get(User, entry.user_id)
            if user.disabled_at is not None:  # turned off by the owner
                continue
            bind_user_catalog(*load_user_catalog(db, user.id))
            try:
                if entry.weekly_summary:
                    _weekly(db, user, entry, settings, now, deliver)
                if entry.gear_alerts and "gear" not in hidden_features(db, user.id):
                    _gear(db, user, entry, settings, deliver)
                local = now.astimezone(ZoneInfo(get_profile(db, user).timezone))
                if entry.weigh_in_days:
                    _weigh_in(db, user, entry, settings, local, deliver)
                if entry.load_alerts:
                    _load(db, user, entry, settings, local, deliver)
            except NotifyFailed as error:
                log.warning("Notification for %s not sent: %s", user.username, error)
            finally:
                bind_user_catalog({}, {})  # the next one on this thread starts clean
            db.commit()
