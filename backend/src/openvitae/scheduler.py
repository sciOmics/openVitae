"""Background jobs on an in-process scheduler (the app runs as one process, so jobs run once)."""

from apscheduler.schedulers.background import BackgroundScheduler
from apscheduler.triggers.cron import CronTrigger

from openvitae.backup import create_backup, prune_backups
from openvitae.config import Settings


def nightly_backup(settings: Settings) -> None:
    create_backup(settings.db_path, settings.backups_dir, label="nightly")
    prune_backups(settings.backups_dir, label="nightly", keep=settings.backup_keep)


def start_scheduler(settings: Settings) -> BackgroundScheduler:
    scheduler = BackgroundScheduler()
    scheduler.add_job(
        nightly_backup,
        CronTrigger(hour=settings.backup_hour, minute=0),  # in the container's TZ
        args=[settings],
        id="nightly-backup",
        coalesce=True,
        misfire_grace_time=6 * 3600,  # still run if the NAS was asleep at the scheduled time
    )
    scheduler.start()
    return scheduler
