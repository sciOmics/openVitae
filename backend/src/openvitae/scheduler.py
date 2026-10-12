"""Background jobs on an in-process scheduler (the app runs as one process, so jobs run once)."""

import datetime as dt
from typing import Any

from apscheduler.schedulers.background import BackgroundScheduler
from apscheduler.triggers.cron import CronTrigger
from apscheduler.triggers.interval import IntervalTrigger
from sqlalchemy.orm import sessionmaker

from openvitae.backup import create_backup, prune_backups
from openvitae.config import Settings
from openvitae.services.garmin_sync import run_sync
from openvitae.services.import_folder import scan_import_folder
from openvitae.services.notify import run_notifications
from openvitae.services.review import run_reviews
from openvitae.services.weather import look_up_weather


def nightly_backup(settings: Settings) -> None:
    # Without recordings' samples, which their original files rebuild after a restore.
    create_backup(settings.db_path, settings.backups_dir, label="nightly", lean=True)
    prune_backups(settings.backups_dir, label="nightly", keep=settings.backup_keep)


def weekly_reviews(settings: Settings, session_factory: sessionmaker, state: Any) -> None:
    # Read from the app's state each time, so what's swapped in (tests) is what's used.
    run_reviews(settings, session_factory, state.assistant, state.coach_post, state.notify_sender)


def start_scheduler(
    settings: Settings, session_factory: sessionmaker, state: Any = None
) -> BackgroundScheduler:
    scheduler = BackgroundScheduler()
    scheduler.add_job(
        nightly_backup,
        CronTrigger(hour=settings.backup_hour, minute=0),  # in the container's TZ
        args=[settings],
        id="nightly-backup",
        coalesce=True,
        misfire_grace_time=6 * 3600,  # still run if the NAS was asleep at the scheduled time
    )
    if settings.import_interval_minutes > 0:
        scheduler.add_job(
            scan_import_folder,
            IntervalTrigger(minutes=settings.import_interval_minutes),
            args=[settings, session_factory],
            id="import-folder",
            coalesce=True,
            max_instances=1,
            # First look shortly after starting, then every interval.
            next_run_time=dt.datetime.now() + dt.timedelta(seconds=30),
        )
    if settings.garmin_sync_minutes > 0:
        scheduler.add_job(
            run_sync,
            IntervalTrigger(minutes=settings.garmin_sync_minutes),
            args=[settings, session_factory],
            id="garmin-sync",
            coalesce=True,
            max_instances=1,
            next_run_time=dt.datetime.now() + dt.timedelta(minutes=2),
        )
    if settings.weather_interval_minutes > 0:
        scheduler.add_job(
            look_up_weather,
            IntervalTrigger(minutes=settings.weather_interval_minutes),
            args=[settings, session_factory],
            id="weather",
            coalesce=True,
            max_instances=1,
            next_run_time=dt.datetime.now() + dt.timedelta(minutes=3),
        )
    scheduler.add_job(
        run_notifications,
        CronTrigger(minute=5),  # hourly; each summary goes out once, from 7:00 local time
        args=[settings, session_factory],
        id="notifications",
        coalesce=True,
        max_instances=1,
    )
    if state is not None:
        scheduler.add_job(
            weekly_reviews,
            CronTrigger(minute=20),  # hourly, after the summaries; each week is reviewed once
            args=[settings, session_factory, state],
            id="weekly-review",
            coalesce=True,
            max_instances=1,
        )
    scheduler.start()
    return scheduler
