"""Consistent SQLite snapshots, safe to take while the app is running."""

import logging
import sqlite3
from datetime import datetime
from pathlib import Path

logger = logging.getLogger(__name__)


def create_backup(db_path: Path, backups_dir: Path, label: str) -> Path:
    """Write a snapshot of the database to ``backups_dir`` and return its path."""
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
