import logging

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.auth import hash_password
from app.core.config import Settings
from app.infrastructure.database.models import User

logger = logging.getLogger("app.seed")


def seed_demo_users(db: Session, settings: Settings) -> list[str]:
    """Create demo users from env passwords. Only runs when DEMO_MODE is true; skips empty passwords."""
    if not settings.demo_mode:
        return []
    demo = [
        ("operator", "Demo Operator", "operator", settings.demo_operator_password),
        ("field_officer", "Demo Field Officer", "field_officer", settings.demo_field_officer_password),
        ("supervisor", "Demo Supervisor", "supervisor", settings.demo_supervisor_password),
        ("admin", "Demo Admin", "admin", settings.demo_admin_password),
    ]
    created = []
    for subject, name, role, password in demo:
        if not password:
            continue
        if db.scalar(select(User).where(User.external_subject == subject)) is None:
            db.add(User(external_subject=subject, display_name=name, role=role, password_hash=hash_password(password)))
            created.append(subject)
    db.commit()
    if created:
        logger.info("seeded demo users", extra={"users": created})
    return created
