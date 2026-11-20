import re
from typing import Any

from sqlalchemy.orm import Session

from app.infrastructure.database.models import AuditEvent, User

_SENSITIVE = re.compile(r"(?i)password|token|secret|authorization|stream|uri|credential|embedding|template")


def _clean(metadata: dict[str, Any] | None) -> dict[str, Any]:
    out: dict[str, Any] = {}
    for k, v in (metadata or {}).items():
        if _SENSITIVE.search(k):
            continue
        out[k] = v if isinstance(v, (int, float, bool, type(None))) else str(v)[:300]
    return out


def write_audit(
    db: Session,
    *,
    action: str,
    result: str,
    actor: User | str | None = None,
    target_type: str | None = None,
    target_id: str | None = None,
    incident_id: str | None = None,
    reason: str | None = None,
    correlation_id: str | None = None,
    metadata: dict[str, Any] | None = None,
) -> AuditEvent:
    """Add an audit row to the caller's session. The caller commits, so the audit row and the
    business change are persisted in one transaction."""
    actor_id = actor.id if isinstance(actor, User) else actor
    event = AuditEvent(
        actor_user_id=actor_id,
        action=action,
        result=result,
        target_type=target_type,
        target_id=target_id,
        incident_id=incident_id,
        reason=(reason or None) and reason[:500],
        correlation_id=correlation_id,
        event_metadata=_clean(metadata),
    )
    db.add(event)
    return event
