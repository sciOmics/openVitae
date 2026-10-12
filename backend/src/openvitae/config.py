"""Runtime configuration, read from OPENVITAE_* environment variables."""

from functools import lru_cache
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_prefix="OPENVITAE_", env_file=".env", extra="ignore")

    data_dir: Path = Path("data")
    # Built web app to serve. When unset, only the API is served (e.g. during development).
    static_dir: Path | None = None
    host: str = "0.0.0.0"
    port: int = 8000
    log_level: str = "info"
    # Proxy addresses whose X-Forwarded-* headers are trusted: comma-separated, or "*".
    forwarded_allow_ips: str = "127.0.0.1"
    # Send the session cookie over HTTPS only. Disable for plain-HTTP local development.
    cookie_secure: bool = True
    session_idle_days: int = 30
    session_max_days: int = 90
    backup_hour: int = 3
    backup_keep: int = 14
    scheduler_enabled: bool = True
    # Minutes between looks in the import folder for new recordings; 0 turns that off.
    import_interval_minutes: int = 5
    # Minutes between syncs with Garmin Connect (for accounts linked to it); 0 turns that off.
    garmin_sync_minutes: int = 60
    # Seconds between requests to Garmin Connect, to stay well within what it tolerates.
    garmin_request_delay_s: float = 1.0
    # Minutes between weather lookups (for people who switched them on); 0 turns them off.
    weather_interval_minutes: int = 15
    # Where barcodes are looked up (Open Food Facts, or a mirror of it).
    food_lookup_url: str = "https://world.openfoodfacts.org"
    # Food search in USDA FoodData Central; DEMO_KEY works without signing up, with low limits.
    usda_url: str = "https://api.nal.usda.gov/fdc/v1"
    usda_api_key: str = "DEMO_KEY"
    # The interactive API docs at /api/docs load Swagger UI from a CDN, on the app's own origin
    # (where a signed-in browser's requests reach your data), so they're off unless wanted.
    api_docs_enabled: bool = False
    # First-run setup asks for this code, so whoever reaches a new server first can't claim it.
    # Without one here, each start makes one and logs it while no account exists.
    setup_code: str | None = None

    @property
    def db_path(self) -> Path:
        return self.data_dir / "openvitae.db"

    @property
    def backups_dir(self) -> Path:
        return self.data_dir / "backups"

    @property
    def secrets_dir(self) -> Path:
        return self.data_dir / "secrets"

    @property
    def files_dir(self) -> Path:
        """Original recordings (FIT, GPX, TCX), kept byte for byte."""
        return self.data_dir / "files"

    @property
    def import_dir(self) -> Path:
        """Recordings put here are imported in the background."""
        return self.data_dir / "import"


@lru_cache
def get_settings() -> Settings:
    return Settings()
