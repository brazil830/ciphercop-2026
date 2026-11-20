"""Role -> permission matrix (docs/security-privacy.md section 2). Deny by default."""
import uuid

from fastapi import Depends, Request
from sqlalchemy.orm import Session

from app.core.auth import get_current_user
from app.core.config import get_settings
from app.core.errors import ApiError
from app.infrastructure.database.models import User
from app.infrastructure.database.session import get_db
from app.services.audit import write_audit

# Permission names
INCIDENT_VIEW = "incident.view"
INCIDENT_CREATE = "incident.create"
INCIDENT_UPDATE = "incident.update"
INCIDENT_CLASSIFY = "incident.classify"
INCIDENT_CORRECT_LOCATION = "incident.correct_location"
DISPATCH_INITIATE = "dispatch.initiate"
DISPATCH_VIEW = "dispatch.view"
REPORT_VIEW = "report.view"
REPORT_CREATE = "report.create"
REPORT_SHARE = "report.share"
INPUT_SUBMIT = "input.submit"
INPUT_SUBMIT_REPORT = "input.submit_report"
ANALYSIS_RUN = "analysis.run"
APPROVAL_REQUEST = "approval.request"
APPROVAL_DECIDE = "approval.decide"
AUDIT_VIEW_LIMITED = "audit.view_limited"
AUDIT_VIEW_ALL = "audit.view_all"
USER_MANAGE = "user.manage"

_OPERATOR = frozenset({
    INCIDENT_VIEW, INCIDENT_CREATE, INCIDENT_UPDATE, INCIDENT_CLASSIFY, INCIDENT_CORRECT_LOCATION,
    DISPATCH_INITIATE, DISPATCH_VIEW, REPORT_VIEW, REPORT_CREATE, REPORT_SHARE, INPUT_SUBMIT,
    INPUT_SUBMIT_REPORT, ANALYSIS_RUN, APPROVAL_REQUEST, AUDIT_VIEW_LIMITED,
})

ROLE_PERMISSIONS: dict[str, frozenset[str]] = {
    "operator": _OPERATOR,
    # Field officers: relevant incidents only (scoped), view shared reports, submit reports.
    "field_officer": frozenset({INCIDENT_VIEW, REPORT_VIEW, INPUT_SUBMIT_REPORT}),
    "supervisor": (_OPERATOR - {AUDIT_VIEW_LIMITED}) | {APPROVAL_DECIDE, AUDIT_VIEW_ALL},
    # Admin is "configurable": minimal default; extend with ADMIN_EXTRA_PERMISSIONS. No approval decisions by default.
    "admin": frozenset({INCIDENT_VIEW, REPORT_VIEW, AUDIT_VIEW_ALL, USER_MANAGE}),
}

SCOPED_ROLES = frozenset({"field_officer"})  # may only see incidents with a report shared to them


def permissions_for(user: User) -> frozenset[str]:
    base = ROLE_PERMISSIONS.get(user.role, frozenset())
    if user.role == "admin":
        base = base | frozenset(get_settings().admin_extra_permission_list)
    return base


def has_permission(user: User, permission: str) -> bool:
    return permission in permissions_for(user)


def deny(db: Session, request: Request, user: User, permission: str, *, reason: str | None = None) -> ApiError:
    """Record a denied audit event (committed immediately) and return the FORBIDDEN error to raise."""
    incident_id = request.path_params.get("incident_id") if request is not None else None
    try:
        incident_id = str(uuid.UUID(str(incident_id))) if incident_id else None
    except ValueError:
        incident_id = None
    write_audit(
        db, action=permission, result="denied", actor=user, incident_id=incident_id,
        reason=reason or f"role '{user.role}' lacks permission",
        correlation_id=getattr(request.state, "request_id", None),
        metadata={"method": request.method, "path": request.url.path, "role": user.role},
    )
    db.commit()
    return ApiError("FORBIDDEN", "You do not have permission to perform this action.", 403)


def require_permission(permission: str):
    def dependency(request: Request, user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> User:
        if not has_permission(user, permission):
            raise deny(db, request, user, permission)
        return user

    dependency.__name__ = f"require_{permission.replace('.', '_')}"
    return dependency
