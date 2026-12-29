"""Consistent SQLite snapshots, safe to take while the app is running."""

import logging
import sqlite3
from datetime import datetime
from pathlib import Path

logger = logging.getLogger(__name__)


def create_backup(db_path: Path, backups_dir: Path, label: str, lean: bool = False) -> Path:
    """Write a snapshot of the database to ``backups_dir`` and return its path.

    A ``lean`` one leaves out the samples of recordings whose original files are kept in the
    data folder: they're most of the database, and the server rebuilds them from those files
    after such a backup is restored (see services.recordings.rebuild_samples).
    """
    backups_dir.mkdir(parents=True, exist_ok=True)
    stem = f"openvitae-{label}-{datetime.now():%Y%m%d-%H%M%S}"
    target = backups_dir / f"{stem}.db"
    counter = 1
    while target.exists():
        target = backups_dir / f"{stem}-{counter}.db"
        counter += 1

    connection = sqlite3.connect(db_path)
    try:
        # VACUUM INTO writes a compact, transactionally consistent copy, even with WAL enabled.
        connection.execute("VACUUM INTO ?", (str(target),))
    finally:
        connection.close()
    if lean:
        copy = sqlite3.connect(target)
        try:
            copy.execute("UPDATE activity_streams SET data = x'' WHERE file_id IS NOT NULL")
            copy.commit()
            copy.execute("VACUUM")
        finally:
            copy.close()
    logger.info("Database backup written to %s", target)
    return target


def prune_backups(backups_dir: Path, label: str, keep: int) -> list[Path]:
    """Delete all but the newest ``keep`` backups with this label. Returns the deleted paths."""
    if keep < 1:
        raise ValueError("keep must be at least 1")
    backups = sorted(backups_dir.glob(f"openvitae-{label}-*.db"), key=lambda p: p.stat().st_mtime)
    removed = backups[:-keep]
    for path in removed:
        path.unlink()
    return removed
