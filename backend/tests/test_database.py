import os
import sqlite3
import time
from pathlib import Path

from alembic.autogenerate import compare_metadata
from alembic.runtime.migration import MigrationContext

from openvitae.backup import create_backup, prune_backups
from openvitae.config import Settings
from openvitae.db import create_db_engine
from openvitae.ids import uuid7
from openvitae.migrate import upgrade_database
from openvitae.models import Base


def test_migrations_match_the_models(settings: Settings):
    engine = create_db_engine(settings.db_path)
    with engine.connect() as connection:
        diff = compare_metadata(MigrationContext.configure(connection), Base.metadata)
    engine.dispose()
    assert diff == [], "models changed without a migration: run `openvitae makemigrations`"


def test_upgrade_is_a_no_op_when_current(settings: Settings):
    engine = create_db_engine(settings.db_path)
    assert upgrade_database(engine, settings) is None
    engine.dispose()


def test_backup_is_a_usable_copy(tmp_path: Path):
    db_path = tmp_path / "source.db"
    with sqlite3.connect(db_path) as connection:
        connection.execute("CREATE TABLE runs (km REAL)")
        connection.execute("INSERT INTO runs VALUES (42.2)")
    connection.close()

    backup = create_backup(db_path, tmp_path / "backups", label="test")
    copy = sqlite3.connect(backup)
    assert copy.execute("SELECT km FROM runs").fetchall() == [(42.2,)]
    copy.close()


def test_prune_keeps_the_newest_backups(tmp_path: Path):
    db_path = tmp_path / "source.db"
    sqlite3.connect(db_path).close()
    backups = [create_backup(db_path, tmp_path / "backups", label="nightly") for _ in range(4)]
    now = time.time()
    for age, path in enumerate(reversed(backups)):  # make modification times strictly ordered
        os.utime(path, (now - age, now - age))

    removed = prune_backups(tmp_path / "backups", label="nightly", keep=2)
    assert set(removed) == set(backups[:2])
    assert all(path.exists() for path in backups[2:])


def test_uuid7_is_time_ordered_and_versioned():
    first = uuid7()
    time.sleep(0.002)
    second = uuid7()
    assert first.version == 7
    assert first < second


def test_upgrading_keeps_existing_rows(tmp_path: Path):
    """Migrations that rebuild a table (SQLite batch mode) must not lose or detach rows."""
    from alembic import command
    from sqlalchemy import text

    from openvitae.migrate import alembic_config

    from .conftest import make_settings

    settings = make_settings(tmp_path / "data")
    settings.data_dir.mkdir()
    engine = create_db_engine(settings.db_path)
    command.upgrade(alembic_config(engine), "596b62dedb1a")  # before activities gained template_id
    user, gear, run = (uuid7().hex for _ in range(3))
    with engine.begin() as db:
        stamp = "2026-10-01 07:00:00"
        db.execute(
            text(
                "INSERT INTO users (id, username, display_name, password_hash, is_owner,"
                " created_at, updated_at) VALUES (:id, 'u', 'U', 'x', 1, :t, :t)"
            ),
            {"id": user, "t": stamp},
        )
        db.execute(
            text(
                "INSERT INTO gear (id, user_id, kind, name, initial_distance_m, default_for,"
                " aliases, created_at, updated_at)"
                " VALUES (:id, :user, 'shoes', 'Trainer', 0, '[]', '[]', :t, :t)"
            ),
            {"id": gear, "user": user, "t": stamp},
        )
        db.execute(
            text(
                "INSERT INTO activities (id, user_id, type, local_date, distance_m, gear_id,"
                " extra, source, created_at, updated_at)"
                " VALUES (:id, :user, 'run', '2026-10-01', 5000, :gear, '{}', 'manual', :t, :t)"
            ),
            {"id": run, "user": user, "gear": gear, "t": stamp},
        )

    backup = upgrade_database(engine, settings)
    assert backup is not None and backup.exists()  # a copy was taken before changing the schema
    with engine.connect() as db:
        row = db.execute(text("SELECT gear_id, distance_m FROM activities")).one()
    assert row == (gear, 5000)
    engine.dispose()
