import os
import sqlite3
import time
from pathlib import Path

from alembic.autogenerate import compare_metadata
from alembic.runtime.migration import MigrationContext
from alembic.script import ScriptDirectory

from openvitae.backup import create_backup, prune_backups
from openvitae.config import Settings
from openvitae.db import create_db_engine
from openvitae.ids import uuid7
from openvitae.migrate import alembic_config, upgrade_database
from openvitae.models import Base


def test_migrations_match_the_models(settings: Settings):
    engine = create_db_engine(settings.db_path)
    with engine.connect() as connection:
        diff = compare_metadata(MigrationContext.configure(connection), Base.metadata)
    engine.dispose()
    assert diff == [], "models changed without a migration: run `openvitae makemigrations`"


def test_migrations_form_one_line(settings: Settings):
    """One head and no merge points: every database upgrades through the same steps, in the
    same order (see CONTRIBUTING, Database changes)."""
    engine = create_db_engine(settings.db_path)
    script = ScriptDirectory.from_config(alembic_config(engine))
    engine.dispose()
    assert len(script.get_heads()) == 1, "two migrations follow the same one: rebase yours"
    for revision in script.walk_revisions():
        assert not revision.is_merge_point, f"{revision.revision} merges branches"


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


def test_existing_libraries_learn_what_the_starter_exercises_train(tmp_path: Path):
    import json

    from alembic import command
    from sqlalchemy import text

    from openvitae.migrate import alembic_config

    from .conftest import make_settings

    settings = make_settings(tmp_path / "data")
    settings.data_dir.mkdir()
    engine = create_db_engine(settings.db_path)
    command.upgrade(alembic_config(engine), "86b9a88e1dff")  # before exercises had muscles
    user = uuid7().hex
    with engine.begin() as db:
        stamp = "2026-10-01 07:00:00"
        db.execute(
            text(
                "INSERT INTO users (id, username, display_name, password_hash, is_owner,"
                " created_at, updated_at) VALUES (:id, 'u', 'U', 'x', 1, :t, :t)"
            ),
            {"id": user, "t": stamp},
        )
        for name in ("Bench press", "lat pulldown", "Sled push"):  # any case; one of your own
            db.execute(
                text(
                    "INSERT INTO exercises (id, user_id, name, category, equipment, load, counts,"
                    " per_side, implements, archived, created_at, updated_at)"
                    " VALUES (:id, :user, :name, 'other', 'other', 'weight', 'reps', 0, 1, 0,"
                    " :t, :t)"
                ),
                {"id": uuid7().hex, "user": user, "name": name, "t": stamp},
            )

    upgrade_database(engine, settings)
    with engine.connect() as db:
        rows = db.execute(text("SELECT name, muscles, secondary_muscles FROM exercises")).all()
    found = {name: (json.loads(main), json.loads(helping)) for name, main, helping in rows}
    assert found == {
        "Bench press": (["chest"], ["front_delts", "triceps"]),
        "lat pulldown": (["lats"], ["biceps", "upper_back"]),
        "Sled push": ([], []),
    }
    engine.dispose()


def test_streams_already_kept_get_their_heart_rate_summary(tmp_path: Path):
    import json

    from alembic import command
    from sqlalchemy import text

    from openvitae.analysis import MAX_SAMPLE_SPAN_S
    from openvitae.migrate import alembic_config
    from openvitae.services import streams

    from .conftest import make_settings

    settings = make_settings(tmp_path / "data")
    settings.data_dir.mkdir()
    engine = create_db_engine(settings.db_path)
    command.upgrade(alembic_config(engine), "2834ed2b3938")  # before streams kept heart rates
    user, run, walk, lean = uuid7().hex, uuid7().hex, uuid7().hex, uuid7().hex
    with_hr = {"t": [0, 1, 2, 3, 5, 65], "hr": [118, 121, 121, None, 140, 150]}
    without_hr = {"t": [0, 1, 2], "dist": [0.0, 1.5, 3.1]}
    with engine.begin() as db:
        stamp = "2026-10-01 07:00:00"
        db.execute(
            text(
                "INSERT INTO users (id, username, display_name, password_hash, is_owner,"
                " created_at, updated_at) VALUES (:id, 'u', 'U', 'x', 1, :t, :t)"
            ),
            {"id": user, "t": stamp},
        )
        # The last as restored from a lean backup: its samples are rebuilt from the file later.
        for activity, samples in ((run, with_hr), (walk, without_hr), (lean, None)):
            db.execute(
                text(
                    "INSERT INTO activities (id, user_id, type, local_date, extra, source,"
                    " created_at, updated_at) VALUES (:id, :user, 'run', '2026-10-01', '{}',"
                    " 'upload', :t, :t)"
                ),
                {"id": activity, "user": user, "t": stamp},
            )
            db.execute(
                text(
                    "INSERT INTO activity_streams (activity_id, point_count, has_route, channels,"
                    " data, created_at, updated_at) VALUES (:id, :n, 0, :channels, :data, :t, :t)"
                ),
                {
                    "id": activity,
                    "n": len(samples["t"]) if samples else 2,
                    "channels": json.dumps(list(samples or with_hr)),
                    "data": streams.encode(samples) if samples else b"",
                    "t": stamp,
                },
            )

    upgrade_database(engine, settings)
    with engine.connect() as db:
        rows = dict(db.execute(text("SELECT activity_id, hr_seconds FROM activity_streams")).all())
    assert (
        json.loads(rows[run])
        == streams.hr_seconds(with_hr)
        == {
            "118": 1.0,
            "121": 2.0,
            "140": float(MAX_SAMPLE_SPAN_S),  # a longer gap counts as a pause
        }
    )
    assert rows[walk] is None and rows[lean] is None
    engine.dispose()


def test_background_work_waits_longer_for_a_write_to_finish(client):
    """A request gives up after a few seconds; a sync or an import from the folder waits out a
    long write, such as an import's preview."""
    from sqlalchemy import text

    from openvitae.db import BACKGROUND_WAIT_MS, REQUEST_WAIT_MS

    state = client.app.state
    with state.session_factory() as db:
        assert db.execute(text("PRAGMA busy_timeout")).scalar() == REQUEST_WAIT_MS
    with state.background_sessions() as db:
        assert db.execute(text("PRAGMA busy_timeout")).scalar() == BACKGROUND_WAIT_MS


def test_recovery_codes_kept_before_are_signed_with_the_server_key(tmp_path: Path):
    import hashlib

    from alembic import command
    from sqlalchemy import text

    from openvitae.migrate import alembic_config
    from openvitae.services.accounts import hash_recovery_code

    from .conftest import make_settings

    settings = make_settings(tmp_path / "data")
    settings.data_dir.mkdir()
    engine = create_db_engine(settings.db_path)
    command.upgrade(alembic_config(engine), "4ca1010f4e33")  # before codes were signed
    user = uuid7().hex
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
                "INSERT INTO recovery_codes (id, user_id, code_hash, created_at)"
                " VALUES (:id, :user, :hash, :t)"
            ),
            {
                "id": uuid7().hex,
                "user": user,
                "hash": hashlib.sha256(b"abcdefghjk").hexdigest(),
                "t": stamp,
            },
        )

    upgrade_database(engine, settings)
    with engine.connect() as db:
        stored = db.scalar(text("SELECT code_hash FROM recovery_codes"))
    engine.dispose()
    # The same code still works, typed as it was given out; the plain hash alone is no use.
    assert stored == hash_recovery_code(settings, "ABCDE-FGHJK")
    assert stored != hashlib.sha256(b"abcdefghjk").hexdigest()
