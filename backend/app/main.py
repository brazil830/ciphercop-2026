import logging
from contextlib import asynccontextmanager
from pathlib import Path

from alembic import command
from alembic.config import Config
from fastapi import APIRouter, FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api import websocket
from app.api.routes import analysis, approvals, audit, auth, dispatches, health, incidents, inputs, reports
from app.core.config import BACKEND_DIR, get_settings
from app.core.errors import install_error_handlers
from app.core.logging import configure_logging
from app.core.middleware import RequestIdMiddleware
from app.infrastructure.database.seed import seed_demo_users
from app.infrastructure.database.session import init_engine, new_session
from app.services.drone import set_runner
from app.services.drone.simulator import run_simulation
from app.workers import runner

API_PREFIX = "/api/v1"
logger = logging.getLogger("app.main")


def run_migrations(url: str) -> None:
    cfg = Config(str(BACKEND_DIR / "alembic.ini"))
    cfg.set_main_option("script_location", str(BACKEND_DIR / "migrations"))
    cfg.set_main_option("sqlalchemy.url", url.replace("%", "%%"))
    command.upgrade(cfg, "head")


@asynccontextmanager
async def lifespan(app: FastAPI):
    settings = get_settings()
    configure_logging(settings.log_level)
    settings.validate_for_runtime()
    init_engine(settings.database_url)
    if settings.auto_migrate and settings.database_url.startswith("sqlite"):
        run_migrations(settings.database_url)
    db = new_session()
    try:
        seed_demo_users(db, settings)
    finally:
        db.close()
    Path(settings.media_dir).mkdir(parents=True, exist_ok=True)
    logger.info("startup complete", extra={"demo_mode": settings.demo_mode, "face_match_enabled": settings.face_match_enabled})
    yield


def create_app() -> FastAPI:
    settings = get_settings()
    app = FastAPI(
        title="CipherCop Smart Public Safety Drone Platform",
        version="0.1.0",
        lifespan=lifespan,
        docs_url=f"{API_PREFIX}/docs",
        openapi_url=f"{API_PREFIX}/openapi.json",
    )
    install_error_handlers(app)
    set_runner(lambda dispatch_id: runner.submit(run_simulation, dispatch_id))
    app.add_middleware(RequestIdMiddleware)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origin_list,
        allow_credentials=False,
        allow_methods=["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
        allow_headers=["Authorization", "Content-Type", "Idempotency-Key", "X-Request-ID"],
        expose_headers=["X-Request-ID"],
    )

    api = APIRouter(prefix=API_PREFIX)
    for module in (health, auth, incidents, inputs, dispatches, audit, reports, analysis):
        api.include_router(module.router)
    if settings.face_match_enabled:  # P2: not mounted at all by default
        api.include_router(approvals.router)
    api.include_router(websocket.router)
    app.include_router(api)
    return app


app = create_app()
