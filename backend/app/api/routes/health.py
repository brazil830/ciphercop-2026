from fastapi import APIRouter, Depends
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.infrastructure.database.session import get_db

router = APIRouter()


@router.get("/health")
def health(db: Session = Depends(get_db)):
    db.execute(text("SELECT 1"))
    return {"status": "ok"}


@router.get("/features")
def features():
    """Non-sensitive capability flags so the dashboard only renders the P2 approval UI when it is enabled."""
    s = get_settings()
    return {"face_match_enabled": s.face_match_enabled, "demo_mode": s.demo_mode, "drone_mode": "simulation"}
