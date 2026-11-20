from fastapi import APIRouter, Depends, Query, Request
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.core.auth import get_current_user
from app.core.permissions import AUDIT_VIEW_ALL, AUDIT_VIEW_LIMITED, deny, has_permission
from app.domain.access import get_visible_incident
from app.domain.constants import AUDIT_RESULTS
from app.core.errors import ApiError
from app.infrastructure.database.models import AuditEvent, Incident, User
from app.infrastructure.database.session import get_db
from app.schemas.serializers import audit_out

router = APIRouter()


def _audit_user(request: Request, user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> User:
    if not (has_permission(user, AUDIT_VIEW_ALL) or has_permission(user, AUDIT_VIEW_LIMITED)):
        raise deny(db, request, user, AUDIT_VIEW_ALL)
    return user


def _apply_audit_scope(q, user: User):
    if not has_permission(user, AUDIT_VIEW_ALL):  # limited: own actions and incidents the user created
        own_incidents = select(Incident.id).where(Incident.created_by == user.id)
        q = q.where(or_(AuditEvent.actor_user_id == user.id, AuditEvent.incident_id.in_(own_incidents)))
    return q


def _page(db: Session, q, limit: int, offset: int) -> dict:
    total = db.scalar(select(func.count()).select_from(q.subquery()))
    rows = db.scalars(q.order_by(AuditEvent.created_at.desc()).limit(limit).offset(offset)).all()
    return {"items": [audit_out(a) for a in rows], "total": total, "limit": limit, "offset": offset}


@router.get("/audit-events")
def search_audit(
    incident_id: str | None = None,
    action: str | None = Query(default=None, max_length=96),
    result: str | None = None,
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    user: User = Depends(_audit_user),
    db: Session = Depends(get_db),
):
    if result is not None and result not in AUDIT_RESULTS:
        raise ApiError("VALIDATION_ERROR", "Invalid result filter.", 422, {"allowed": list(AUDIT_RESULTS)})
    q = _apply_audit_scope(select(AuditEvent), user)
    if incident_id:
        q = q.where(AuditEvent.incident_id == incident_id)
    if action:
        q = q.where(AuditEvent.action == action)
    if result:
        q = q.where(AuditEvent.result == result)
    return _page(db, q, limit, offset)


@router.get("/incidents/{incident_id}/audit-events")
def incident_audit(
    incident_id: str,
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    user: User = Depends(_audit_user),
    db: Session = Depends(get_db),
):
    incident = get_visible_incident(db, user, incident_id)
    q = _apply_audit_scope(select(AuditEvent).where(AuditEvent.incident_id == incident.id), user)
    return _page(db, q, limit, offset)
