from collections.abc import Iterator
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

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


@pytest.fixture
def settings(tmp_path: Path) -> Settings:
    return migrated(make_settings(tmp_path / "data"))


@pytest.fixture
def client(settings: Settings) -> Iterator[TestClient]:
    with TestClient(create_app(settings), base_url="https://testserver", headers=CSRF_HEADER) as c:
        yield c


@pytest.fixture
def owner_client(client: TestClient) -> TestClient:
    """A client that has completed first-run setup and is signed in as the owner."""
    response = client.post("/api/v1/auth/setup", json=OWNER)
    assert response.status_code == 201, response.text
    return client
