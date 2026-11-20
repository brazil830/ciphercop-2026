from pathlib import Path

from sqlalchemy import create_engine, event
from sqlalchemy.engine import Engine, make_url
from sqlalchemy.orm import Session, sessionmaker

from app.core.config import Settings, get_settings
from app.infrastructure.database.models import Base

_engine: Engine | None = None
_SessionLocal: sessionmaker | None = None


def ensure_sqlite_dir(url: str) -> None:
    parsed = make_url(url)
    if parsed.get_backend_name() == "sqlite" and parsed.database and parsed.database != ":memory:":
        Path(parsed.database).resolve().parent.mkdir(parents=True, exist_ok=True)


def init_engine(url: str | None = None) -> Engine:
    global _engine, _SessionLocal
    url = url or get_settings().database_url
    if _engine is not None:
        _engine.dispose()
    ensure_sqlite_dir(url)
    kwargs = {"connect_args": {"check_same_thread": False}} if url.startswith("sqlite") else {"pool_pre_ping": True}
    _engine = create_engine(url, **kwargs)
    if url.startswith("sqlite"):

        @event.listens_for(_engine, "connect")
        def _fk_on(dbapi_conn, _):
            cur = dbapi_conn.cursor()
            cur.execute("PRAGMA foreign_keys=ON")
            cur.close()

    _SessionLocal = sessionmaker(bind=_engine, autoflush=False, expire_on_commit=False)
    return _engine


def get_engine() -> Engine:
    return _engine if _engine is not None else init_engine()


def new_session() -> Session:
    if _SessionLocal is None:
        init_engine()
    return _SessionLocal()  # type: ignore[misc]


def get_db():
    """Request-scoped session. Routes commit explicitly; any DB error surfaces as 503 (fail closed)."""
    db = new_session()
    try:
        yield db
    finally:
        db.close()


def create_schema(engine: Engine, settings: Settings | None = None) -> None:
    """Create tables directly (tests / quick dev). Production uses Alembic migrations."""
    settings = settings or get_settings()
    tables = [t for t in Base.metadata.sorted_tables if t.name != "face_match_jobs" or settings.face_match_enabled]
    Base.metadata.create_all(engine, tables=tables)
