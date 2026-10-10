"""Alembic environment. Runs with the engine passed in by ``openvitae.migrate``."""

from alembic import context

from openvitae.models import Base
from openvitae.models.base import UTCDateTime

config = context.config


def render_item(type_, obj, autogen_context):
    # Keep migrations independent of app code: UTCDateTime is a plain DATETIME column.
    if type_ == "type" and isinstance(obj, UTCDateTime):
        return "sa.DateTime()"
    return False


def run_migrations() -> None:
    engine = config.attributes["engine"]
    with engine.connect() as connection:
        # SQLite batch migrations rebuild tables (copy, drop, rename). With foreign keys on,
        # dropping a parent table would cascade-delete child rows, so switch them off first.
        # The pragma has no effect inside a transaction, hence the commit before migrating.
        connection.exec_driver_sql("PRAGMA foreign_keys=OFF")
        connection.commit()
        context.configure(
            connection=connection,
            target_metadata=Base.metadata,
            render_as_batch=True,
            render_item=render_item,
        )
        with context.begin_transaction():
            context.run_migrations()
        connection.exec_driver_sql("PRAGMA foreign_keys=ON")


if context.is_offline_mode():
    raise RuntimeError("Offline (SQL script) migrations are not supported")
run_migrations()
