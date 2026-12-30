"""The import folder: recordings put there (with File Station, a sync app or a script) are
imported in the background, then moved to imported/, or to failed/ with a note saying why.

With one account, files go straight into the folder. With several, each person has a folder
named after their username inside it (import/alex/).
"""

import logging
import shutil
import time
from collections import Counter
from pathlib import Path

from sqlalchemy import select
from sqlalchemy.orm import Session, sessionmaker

from openvitae.catalog import bind_user_catalog
from openvitae.config import Settings
from openvitae.models import User
from openvitae.services.catalog import load_user_catalog
from openvitae.services.recordings import Outcome, import_upload

log = logging.getLogger(__name__)

DONE = "imported"
FAILED = "failed"
# A file changed more recently than this (seconds) may still be being copied in.
SETTLE_SECONDS = 30
README_NAME = "README.txt"
README = """Put FIT, GPX or TCX files here, or a .zip of them (a whole-account export works too),
and openVitae imports them within a few minutes.

Imported files are moved to imported/ (delete them whenever you like: openVitae keeps its own
copy of each recording). Files that couldn't be imported go to failed/, each with a .txt note
explaining why.

Files here are imported for the owner. Anyone else on this openVitae puts theirs in a folder
named after their username, e.g. import/alex/, with its own imported/ and failed/.
"""
# Folders of the import folder that aren't anyone's: no one can have these usernames.
RESERVED_NAMES = frozenset({DONE, FAILED, README_NAME.lower()})


def _pending(folder: Path, now: float) -> list[Path]:
    """Files ready to import: not hidden, not half-copied, not this folder's README."""
    ready = []
    for path in folder.iterdir():
        if not path.is_file() or path.name.startswith(".") or path.name == README_NAME:
            continue
        if path.name.endswith((".part", ".tmp", ".crdownload")):
            continue
        if now - path.stat().st_mtime < SETTLE_SECONDS:
            continue
        ready.append(path)
    return sorted(ready)


def _folders(db: Session, import_dir: Path) -> list[tuple[User, Path]]:
    users = [
        user
        for user in db.scalars(select(User).order_by(User.created_at))
        if user.disabled_at is None and user.username not in RESERVED_NAMES
    ]
    folders = [(user, import_dir / user.username) for user in users]
    found = [(user, folder) for user, folder in folders if folder.is_dir()]
    found += [(user, import_dir) for user in users if user.is_owner]
    return found


def _move(path: Path, folder: Path) -> Path:
    folder.mkdir(exist_ok=True)
    target = folder / path.name
    if target.exists():
        target = folder / f"{path.stem}-{time.strftime('%Y%m%d-%H%M%S')}{path.suffix}"
    shutil.move(path, target)
    return target


def _import_file(db: Session, user: User, path: Path, settings: Settings) -> list[Outcome]:
    with path.open("rb") as handle:
        outcomes = import_upload(
            db, user, path.name, handle, files_dir=settings.files_dir, origin="folder"
        )
    failed = [o for o in outcomes if o.status == "failed"]
    moved = _move(path, path.parent / (FAILED if failed else DONE))
    if failed:
        note = "\n".join(f"{o.name}: {o.message}" for o in failed)
        moved.with_name(moved.name + ".txt").write_text(note + "\n")
    counts = Counter(o.status for o in outcomes)
    summary = ", ".join(f"{count} {status}" for status, count in sorted(counts.items()))
    log.info("Import folder: %s: %s", path.name, summary or "nothing in it")
    return outcomes


def scan_import_folder(settings: Settings, session_factory: sessionmaker) -> list[Outcome]:
    """Import whatever is waiting in the import folder."""
    import_dir = settings.import_dir
    import_dir.mkdir(parents=True, exist_ok=True)
    readme = import_dir / README_NAME
    if not readme.exists():
        readme.write_text(README)
    outcomes: list[Outcome] = []
    with session_factory() as db:
        for user, folder in _folders(db, import_dir):
            bind_user_catalog(*load_user_catalog(db, user.id))
            for path in _pending(folder, time.time()):
                try:
                    outcomes.extend(_import_file(db, user, path, settings))
                except Exception:
                    db.rollback()
                    log.exception("Import folder: %s couldn't be imported", path.name)
            bind_user_catalog({}, {})  # the next one on this thread starts clean
    return outcomes
