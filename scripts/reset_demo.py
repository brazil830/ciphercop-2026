"""Reset the DEMO database and media, then reseed demo users and one clearly marked demo audit record.

Run from the backend directory (reset_demo.ps1 does this) so relative DATABASE_URL / MEDIA_DIR resolve the same
way as the server. Refuses to run unless DEMO_MODE is true and the database is a local SQLite file.
Stop the backend first: the SQLite file is deleted.
"""
import shutil
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))

from sqlalchemy.engine import make_url  # noqa: E402

from app.core.config import get_settings  # noqa: E402
from app.infrastructure.database.seed import seed_demo_dataset, seed_demo_users  # noqa: E402
from app.infrastructure.database.session import create_schema, init_engine, new_session  # noqa: E402
from app.main import run_migrations  # noqa: E402
from app.services.audit import write_audit  # noqa: E402


def main() -> int:
    s = get_settings()
    if not s.demo_mode:
        print("Refusing to reset: DEMO_MODE is not true.")
        return 2
    url = make_url(s.database_url)
    if url.get_backend_name() != "sqlite" or not url.database:
        print("Refusing to reset: only the local SQLite demo database is reset by this script (drop PostgreSQL volumes via docker compose down -v).")
        return 2
    db_file = Path(url.database).resolve()
    for suffix in ("", "-wal", "-shm"):
        p = Path(str(db_file) + suffix)
        if p.exists():
            p.unlink()
    media = Path(s.media_dir).resolve()
    if media.exists():
        shutil.rmtree(media)
    media.mkdir(parents=True, exist_ok=True)

    engine = init_engine(s.database_url)
    run_migrations(s.database_url)
    create_schema(engine, s)
    db = new_session()
    try:
        created = seed_demo_users(db, s)
        seeded = seed_demo_dataset(db, s)
        write_audit(db, action="demo.reset", result="success", actor=None, target_type="system",
                    reason="DEMO DATA: database reset and demo dataset reseeded",
                    metadata={"demo": True, "users": ",".join(created), "incidents": seeded.get("incidents", 0)})
        db.commit()
    finally:
        db.close()
    print(f"Demo reset complete: database {db_file.name} recreated, media cleared, users seeded: {', '.join(created) or 'none'}, incidents seeded: {seeded.get('incidents', 0)}.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
