import sqlite3
from collections.abc import Iterator
from pathlib import Path

import pytest
from argon2 import PasswordHasher
from fastapi.testclient import TestClient

from openvitae import security
from openvitae.config import Settings
from openvitae.db import create_db_engine
from openvitae.main import create_app
from openvitae.migrate import upgrade_database

SETUP_CODE = "test5-setup"
OWNER = {
    "setup_code": SETUP_CODE,
    "username": "owner",
    "display_name": "Owner",
    "password": "correct horse battery",
}
CSRF_HEADER = {"X-Requested-With": "openvitae"}


def make_settings(data_dir: Path, **overrides) -> Settings:
    overrides = {"setup_code": SETUP_CODE, **overrides}
    return Settings(data_dir=data_dir, scheduler_enabled=False, _env_file=None, **overrides)


def migrated(settings: Settings) -> Settings:
    settings.data_dir.mkdir(parents=True, exist_ok=True)
    engine = create_db_engine(settings.db_path)
    upgrade_database(engine, settings)
    engine.dispose()
    return settings


@pytest.fixture(scope="session", autouse=True)
def quick_password_hashing() -> Iterator[None]:
    """Argon2 at its smallest cost: as set for real use, each hash takes tens of milliseconds,
    and the tests hash passwords hundreds of times. What's tested doesn't depend on the cost."""
    real = security._hasher
    security._hasher = PasswordHasher(time_cost=1, memory_cost=8, parallelism=1)
    yield
    security._hasher = real


@pytest.fixture(scope="session")
def migrated_database(tmp_path_factory: pytest.TempPathFactory) -> Path:
    """A database with every migration applied, made once per run: copying it is far quicker
    than migrating again for each test."""
    return migrated(make_settings(tmp_path_factory.mktemp("migrated") / "data")).db_path


@pytest.fixture
def settings(tmp_path: Path, migrated_database: Path) -> Settings:
    settings = make_settings(tmp_path / "data")
    settings.data_dir.mkdir(parents=True)
    # Through SQLite, so the copy is complete whatever its write-ahead log holds.
    with sqlite3.connect(migrated_database) as source, sqlite3.connect(settings.db_path) as copy:
        source.backup(copy)
    return settings


@pytest.fixture
def client(settings: Settings) -> Iterator[TestClient]:
    with TestClient(create_app(settings), base_url="https://testserver", headers=CSRF_HEADER) as c:
        yield c


@pytest.fixture
def owner_client(client: TestClient) -> TestClient:
    """A client that has completed first-run setup and is signed in as the owner."""
    response = client.post("/api/v1/auth/setup", json=OWNER)
    assert response.status_code == 201, response.text
    # A new account starts with only a few parts shown; the tests start from all of them.
    response = client.patch("/api/v1/profile", json={"hidden_features": [], "hidden_metrics": []})
    assert response.status_code == 200, response.text
    return client
