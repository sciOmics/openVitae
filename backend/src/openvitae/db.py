"""Database engine setup."""

from pathlib import Path

from sqlalchemy import Engine, create_engine, event


def create_db_engine(db_path: Path) -> Engine:
    """Create the SQLite engine. Nothing touches the disk until the first connection."""
    engine = create_engine(f"sqlite:///{db_path}")

    @event.listens_for(engine, "connect")
    def _set_sqlite_pragmas(dbapi_connection, _connection_record):
        cursor = dbapi_connection.cursor()
        cursor.execute("PRAGMA journal_mode=WAL")
        cursor.execute("PRAGMA synchronous=NORMAL")
        cursor.execute("PRAGMA foreign_keys=ON")
        cursor.execute("PRAGMA busy_timeout=5000")
        cursor.close()

    return engine
