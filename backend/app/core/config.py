from functools import lru_cache
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict

DEFAULT_SECRET = "dev-only-insecure-secret-key-change-me-0000"
BACKEND_DIR = Path(__file__).resolve().parents[2]
REPO_DIR = BACKEND_DIR.parent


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
    seed_demo_data: bool = True
    auto_migrate: bool = True
    log_level: str = "INFO"

    # Pipelines. Defaults are the real models (extra [ml]); "mock"/"fixture" remain selectable for legacy tests only.
    speech_backend: str = "whisper"  # whisper | mock
    geocoder: str = "fixture"
    density_backend: str = "yolo"  # yolo | fixture
    models_dir: str = str(REPO_DIR / "models")  # model weights: whisper <name>.pt, yolo weights file
    samples_dir: str = str(REPO_DIR / "media" / "samples")  # real sample audio/video/images (see README there)
    whisper_model: str = "base"
    yolo_weights: str = "yolov8n.pt"
    yolo_conf: float = 0.25
    yolo_imgsz: int = 960
    density_medium_min: int = 10  # count >= this -> medium
    density_high_min: int = 30  # count >= this -> high
    video_sample_every: int = 3  # analyse every Nth frame
    video_max_frames: int = 30
    density_smoothing_window: int = 5
    density_max_plausible: int = 5000
    density_window_seconds: int = 300  # time alignment window for source comparison
    comparison_close_ratio: float = 0.25
    feed_proximity_m: float = 1000.0
    max_audio_seconds: int = 120
    stream_timeout_ms: int = 3000
    service_area_lat: float = 13.0827
    service_area_lon: float = 80.2707
    service_area_radius_km: float = 200.0
    workers_inline: bool = False  # tests: run background work synchronously
    drone_sim_step_seconds: float = 1.0  # wall-clock pause between mission phases (the flight engine itself runs faster than real time)
    drone_home_lat: float | None = None  # launch point; default 1.5 km south of the service area centre
    drone_home_lon: float | None = None
    drone_max_range_m: float = 25000.0  # targets farther than this from home are refused
    drone_cruise_alt_m: float = 60.0
    drone_station_alt_m: float = 35.0
    drone_orbit_radius_m: float = 25.0
    drone_telemetry_period_s: float = 2.0  # flight-time interval between stored telemetry points
    drone_scene_video: str = "vtest.avi"  # real footage (in samples_dir) projected onto the ground under the drone camera
    perimeter_radius_m: float = 75.0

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
    def drone_home(self) -> tuple[float, float]:
        lat = self.drone_home_lat if self.drone_home_lat is not None else self.service_area_lat - 1500.0 / 111320.0
        lon = self.drone_home_lon if self.drone_home_lon is not None else self.service_area_lon
        return lat, lon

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
