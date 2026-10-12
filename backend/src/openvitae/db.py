"""Database engine setup."""

from pathlib import Path

from sqlalchemy import Engine, create_engine, event

# How long a connection waits for another's write to finish before giving up (ms). A request
# shouldn't keep someone waiting long; background work can wait for a long write, such as an
# import's preview, to finish.
REQUEST_WAIT_MS = 5000
BACKGROUND_WAIT_MS = 60_000


def create_db_engine(db_path: Path, wait_ms: int = REQUEST_WAIT_MS) -> Engine:
    """Create the SQLite engine. Nothing touches the disk until the first connection."""
    engine = create_engine(f"sqlite:///{db_path}")

    @event.listens_for(engine, "connect")
    def _set_sqlite_pragmas(dbapi_connection, _connection_record):
        cursor = dbapi_connection.cursor()
        cursor.execute("PRAGMA journal_mode=WAL")
        cursor.execute("PRAGMA synchronous=NORMAL")
        cursor.execute("PRAGMA foreign_keys=ON")
        cursor.execute(f"PRAGMA busy_timeout={int(wait_ms)}")
        cursor.close()

    return engine
