"""Database migrations: applied at startup, with a backup first when the schema will change."""

import logging
from pathlib import Path

from alembic import command
from alembic.config import Config
from alembic.runtime.migration import MigrationContext
from alembic.script import ScriptDirectory
from sqlalchemy import Engine

from openvitae.backup import create_backup
from openvitae.config import Settings

logger = logging.getLogger(__name__)

MIGRATIONS_DIR = Path(__file__).parent / "migrations"


def alembic_config(engine: Engine) -> Config:
    config = Config()
    config.set_main_option("script_location", str(MIGRATIONS_DIR))
    config.set_main_option("file_template", "%%(year)d%%(month).2d%%(day).2d_%%(rev)s_%%(slug)s")
    # Tidy generated migrations so they pass the linters (development only).
    config.set_section_option("post_write_hooks", "hooks", "ruff_fix, ruff_format")
    config.set_section_option("post_write_hooks", "ruff_fix.type", "module")
    config.set_section_option("post_write_hooks", "ruff_fix.module", "ruff")
    config.set_section_option(
        "post_write_hooks", "ruff_fix.options", "check --fix --quiet REVISION_SCRIPT_FILENAME"
    )
    config.set_section_option("post_write_hooks", "ruff_format.type", "module")
    config.set_section_option("post_write_hooks", "ruff_format.module", "ruff")
    config.set_section_option(
        "post_write_hooks", "ruff_format.options", "format REVISION_SCRIPT_FILENAME"
    )
    config.attributes["engine"] = engine
    return config


def _revision_state(config: Config, engine: Engine) -> tuple[set[str], set[str]]:
    heads = set(ScriptDirectory.from_config(config).get_heads())
    with engine.connect() as connection:
        current = set(MigrationContext.configure(connection).get_current_heads())
    return current, heads


def upgrade_database(engine: Engine, settings: Settings) -> Path | None:
    """Bring the schema up to date. Returns the pre-migration backup, if one was taken."""
    config = alembic_config(engine)
    current, heads = _revision_state(config, engine)
    if current == heads:
        return None
    backup = None
    if current:  # an existing database (not a fresh install): keep a copy before changing it
        backup = create_backup(settings.db_path, settings.backups_dir, label="pre-migration")
    logger.info("Applying database migrations")
    # Some migrations need the server key (in the data folder) as well as the database.
    config.attributes["settings"] = settings
    command.upgrade(config, "head")
    return backup


def make_migration(engine: Engine, settings: Settings, message: str) -> None:
    """Autogenerate a migration from model changes (development helper)."""
    upgrade_database(engine, settings)
    command.revision(alembic_config(engine), message=message, autogenerate=True)
