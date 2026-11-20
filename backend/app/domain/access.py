"""Incident visibility policy shared by REST routes and WebSocket subscriptions."""
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.errors import ApiError
from app.core.permissions import INCIDENT_VIEW, SCOPED_ROLES, has_permission
from app.infrastructure.database.models import Incident, ReportShare, User


def sees_all_incidents(user: User) -> bool:
    return has_permission(user, INCIDENT_VIEW) and user.role not in SCOPED_ROLES


def shared_incident_ids(db: Session, user: User):
    return select(ReportShare.incident_id).where(ReportShare.shared_with == user.id)


def can_view_incident(db: Session, user: User, incident_id: str) -> bool:
    if not has_permission(user, INCIDENT_VIEW):
        return False
    if sees_all_incidents(user):
        return db.get(Incident, incident_id) is not None
    return db.scalar(shared_incident_ids(db, user).where(ReportShare.incident_id == incident_id).limit(1)) is not None


def get_visible_incident(db: Session, user: User, incident_id: str) -> Incident:
    """404 (not 403) when invisible so incident existence is not leaked to scoped roles."""
    incident = db.get(Incident, incident_id) if incident_id else None
    if incident is None or not can_view_incident(db, user, incident_id):
        raise ApiError("RESOURCE_NOT_FOUND", "Incident not found.", 404)
    return incident
