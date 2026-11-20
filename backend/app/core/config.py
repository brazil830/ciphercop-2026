from functools import lru_cache
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict

DEFAULT_SECRET = "dev-only-insecure-secret-key-change-me-0000"
BACKEND_DIR = Path(__file__).resolve().parents[2]


def _split(value: str) -> list[str]:
    return [v.strip() for v in value.split(",") if v.strip()]


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=("../.env", ".env"), extra="ignore")

    secret_key: str = DEFAULT_SECRET
    database_url: str = "sqlite:///./data/ciphercop.db"
    cors_origins: str = "http://localhost:5173"
    media_dir: str = "./data/media"
    fixtures_dir: str = str(BACKEND_DIR / "fixtures")
    max_upload_mb: int = 25
    allowed_stream_hosts: str = "localhost,127.0.0.1"
    face_match_enabled: bool = False
    authorised_watchlists: str = ""
    h3_resolution: int = 9
    demo_mode: bool = True
    auto_migrate: bool = True
    log_level: str = "INFO"

    demo_operator_password: str = ""
    demo_field_officer_password: str = ""
    demo_supervisor_password: str = ""
    demo_admin_password: str = ""

    access_token_minutes: int = 60
    admin_extra_permissions: str = ""

    rate_limit_auth_per_min: int = 20
    rate_limit_ingest_per_min: int = 60
    rate_limit_analysis_per_min: int = 30

    @property
    def cors_origin_list(self) -> list[str]:
        return _split(self.cors_origins)

    @property
    def allowed_stream_host_list(self) -> list[str]:
        return [h.lower() for h in _split(self.allowed_stream_hosts)]

    @property
    def authorised_watchlist_list(self) -> list[str]:
        return _split(self.authorised_watchlists)

    @property
    def admin_extra_permission_list(self) -> list[str]:
        return _split(self.admin_extra_permissions)

    def validate_for_runtime(self) -> None:
        if not self.demo_mode and (self.secret_key == DEFAULT_SECRET or len(self.secret_key) < 32):
            raise RuntimeError("SECRET_KEY must be set to a random value of 32+ characters when DEMO_MODE is false")


@lru_cache
def get_settings() -> Settings:
    return Settings()
