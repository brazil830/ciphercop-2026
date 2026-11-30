import os
from pathlib import Path

os.environ.setdefault("DEMO_MODE", "true")

import pytest
from fastapi.testclient import TestClient

from app.core.config import get_settings
from app.core.middleware import limiter
from app.infrastructure.database.seed import seed_demo_users
from app.infrastructure.database.session import create_schema, init_engine, new_session
from app.main import create_app

PASSWORDS = {
    "operator": "operator-test-pass",
    "field_officer": "field-test-pass",
    "supervisor": "supervisor-test-pass",
    "admin": "admin-test-pass",
}
BASE_ENV = {
    "SECRET_KEY": "test-secret-key-test-secret-key-0123456789",
    "DEMO_MODE": "true",
    "SEED_DEMO_DATA": "false",
    "AUTO_MIGRATE": "false",
    "FACE_MATCH_ENABLED": "false",
    "AUTHORISED_WATCHLISTS": "",
    "ADMIN_EXTRA_PERMISSIONS": "",
    "ALLOWED_STREAM_HOSTS": "localhost,cam.example.test",
    "MAX_UPLOAD_MB": "1",
    "CORS_ORIGINS": "http://localhost:5173",
    "DEMO_OPERATOR_PASSWORD": PASSWORDS["operator"],
    "DEMO_FIELD_OFFICER_PASSWORD": PASSWORDS["field_officer"],
    "DEMO_SUPERVISOR_PASSWORD": PASSWORDS["supervisor"],
    "DEMO_ADMIN_PASSWORD": PASSWORDS["admin"],
    "RATE_LIMIT_AUTH_PER_MIN": "1000",
    "RATE_LIMIT_INGEST_PER_MIN": "1000",
    "RATE_LIMIT_ANALYSIS_PER_MIN": "1000",
    "WORKERS_INLINE": "true",  # run pipelines / drone simulation synchronously for deterministic tests
    "DRONE_SIM_STEP_SECONDS": "0",
    "SPEECH_BACKEND": "mock",  # legacy suites; the real-path tests select whisper/yolo explicitly
    "DENSITY_BACKEND": "fixture",
    "FIXTURES_DIR": str(Path(__file__).resolve().parents[1] / "fixtures"),
}


class Api:
    """Thin helper around TestClient with per-role token caching."""

    def __init__(self, client: TestClient):
        self.client = client
        self._tokens: dict[str, str] = {}

    def token(self, role: str) -> str:
        if role not in self._tokens:
            r = self.client.post("/api/v1/auth/session", json={"username": role, "password": PASSWORDS[role]})
            assert r.status_code == 200, r.text
            self._tokens[role] = r.json()["access_token"]
        return self._tokens[role]

    def h(self, role: str, **extra) -> dict:
        return {"Authorization": f"Bearer {self.token(role)}", **extra}

    def call(self, method: str, path: str, role: str | None = None, **kw):
        headers = kw.pop("headers", {})
        if role:
            headers = {**self.h(role), **headers}
        return self.client.request(method, f"/api/v1{path}", headers=headers, **kw)

    def incident(self, role="operator", **body):
        body.setdefault("reported_location_text", "Near Central Bus Stand")
        r = self.call("POST", "/incidents", role, json=body)
        assert r.status_code == 201, r.text
        return r.json()

    def resolved_incident(self):
        return self.incident(latitude=13.0827, longitude=80.2707, location_source="walkie_talkie")


def build_api(monkeypatch, tmp_path, **env) -> Api:
    for k, v in {**BASE_ENV, **env}.items():
        monkeypatch.setenv(k, str(v))
    monkeypatch.setenv("DATABASE_URL", f"sqlite:///{(tmp_path / 'test.db').as_posix()}")
    monkeypatch.setenv("MEDIA_DIR", str(tmp_path / "media"))
    get_settings.cache_clear()
    settings = get_settings()
    engine = init_engine(settings.database_url)
    create_schema(engine, settings)
    db = new_session()
    try:
        seed_demo_users(db, settings)
    finally:
        db.close()
    limiter.reset()
    return Api(TestClient(create_app()))


@pytest.fixture
def api(monkeypatch, tmp_path):
    yield build_api(monkeypatch, tmp_path)
    get_settings.cache_clear()


@pytest.fixture
def make_api(monkeypatch, tmp_path):
    def factory(**env):
        return build_api(monkeypatch, tmp_path, **env)

    yield factory
    get_settings.cache_clear()


@pytest.fixture
def db():
    session = new_session()
    yield session
    session.close()
