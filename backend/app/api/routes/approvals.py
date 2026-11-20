"""P2: supervisor approvals and crime-scene-only face-match jobs.

Mounted only when FACE_MATCH_ENABLED. Every handler re-checks the flag (kill switch), so flipping it off
denies requests even on an already-running app. No face-identification pipeline exists in this build:
a job is only recorded as 'queued'.
"""
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, Request
from sqlalchemy.orm import Session

from app.core import events
from app.core.config import get_settings
from app.core.errors import ApiError
from app.core.permissions import APPROVAL_DECIDE, APPROVAL_REQUEST, has_permission, require_permission
from app.domain.access import get_visible_incident
from app.domain.constants import FACE_MATCH_ACTION
from app.domain.scenario_policy import scenario_allows_face_match
from app.infrastructure.database.models import Approval, FaceMatchJob, User
from app.infrastructure.database.session import get_db
from app.schemas.common import iso
from app.schemas.requests import ApprovalDecision, ApprovalRequestBody, FaceMatchJobCreate
from app.schemas.serializers import approval_out
from app.services.audit import write_audit

router = APIRouter()


def _enabled() -> None:
    if not get_settings().face_match_enabled:
        raise ApiError("RESOURCE_NOT_FOUND", "Not found.", 404)


def _fail(db: Session, request: Request, user: User, action: str, code: str, message: str, status: int, incident_id: str | None,
          target_type: str | None = None, target_id: str | None = None) -> ApiError:
    write_audit(db, action=action, result="denied", actor=user, target_type=target_type, target_id=target_id, incident_id=incident_id,
                reason=code, correlation_id=request.state.request_id, metadata={"code": code})
    db.commit()
    return ApiError(code, message, status)


def _expire_if_needed(db: Session, a: Approval) -> None:
    if a.status in ("pending", "approved") and a.expires_at <= datetime.now(timezone.utc):
        a.status = "expired"
        db.commit()


@router.post("/incidents/{incident_id}/approvals", status_code=201)
def request_approval(incident_id: str, body: ApprovalRequestBody, request: Request,
                     user: User = Depends(require_permission(APPROVAL_REQUEST)), db: Session = Depends(get_db)):
    _enabled()
    incident = get_visible_incident(db, user, incident_id)
    if not scenario_allows_face_match(incident.scenario):
        raise _fail(db, request, user, "approval.requested", "SCENARIO_NOT_ELIGIBLE", "Only crime_scene incidents are eligible.", 409, incident.id)
    approval = Approval(incident_id=incident.id, action_type=body.action_type, requested_by=user.id, status="pending",
                        reason=body.reason, expires_at=datetime.now(timezone.utc) + timedelta(minutes=body.ttl_minutes))
    db.add(approval)
    db.flush()
    write_audit(db, action="approval.requested", result="success", actor=user, target_type="approval", target_id=approval.id,
                incident_id=incident.id, reason=body.reason, correlation_id=request.state.request_id, metadata={"action_type": body.action_type})
    db.commit()
    events.publish_event(events.APPROVAL_REQUESTED, incident.id, {"approval_id": approval.id, "status": "pending"}, request.state.request_id)
    return approval_out(approval)


@router.get("/approvals/{approval_id}")
def get_approval(approval_id: str, user: User = Depends(require_permission(APPROVAL_REQUEST)), db: Session = Depends(get_db)):
    _enabled()
    approval = db.get(Approval, approval_id)
    if approval is None:
        raise ApiError("RESOURCE_NOT_FOUND", "Approval not found.", 404)
    _expire_if_needed(db, approval)
    return approval_out(approval)


@router.post("/approvals/{approval_id}/decision")
def decide(approval_id: str, body: ApprovalDecision, request: Request,
           user: User = Depends(require_permission(APPROVAL_DECIDE)), db: Session = Depends(get_db)):
    _enabled()
    approval = db.get(Approval, approval_id)
    if approval is None:
        raise ApiError("RESOURCE_NOT_FOUND", "Approval not found.", 404)
    inc = approval.incident_id
    if approval.requested_by == user.id:
        raise _fail(db, request, user, "approval.decided", "FORBIDDEN", "A requester cannot decide their own approval.", 403, inc, "approval", approval.id)
    _expire_if_needed(db, approval)
    if approval.status != "pending":
        raise _fail(db, request, user, "approval.decided", "APPROVAL_INVALID", f"Approval is {approval.status}.", 409, inc, "approval", approval.id)
    approval.status = body.decision
    approval.decided_by = user.id
    approval.decided_at = datetime.now(timezone.utc)
    approval.reason = body.reason
    write_audit(db, action="approval.decided", result="success", actor=user, target_type="approval", target_id=approval.id,
                incident_id=inc, reason=body.reason, correlation_id=request.state.request_id, metadata={"decision": body.decision})
    db.commit()
    events.publish_event(events.APPROVAL_DECIDED, inc, {"approval_id": approval.id, "status": approval.status}, request.state.request_id)
    return approval_out(approval)


@router.post("/incidents/{incident_id}/face-match-jobs", status_code=202)
def create_face_match_job(incident_id: str, body: FaceMatchJobCreate, request: Request,
                          user: User = Depends(require_permission(APPROVAL_REQUEST)), db: Session = Depends(get_db)):
    _enabled()
    action = "face_match.requested"
    incident = get_visible_incident(db, user, incident_id)
    if not scenario_allows_face_match(incident.scenario):
        raise _fail(db, request, user, action, "SCENARIO_NOT_ELIGIBLE", "Face matching is limited to crime_scene incidents.", 409, incident.id)
    approval = db.get(Approval, body.approval_id)
    if approval is None or approval.incident_id != incident.id:
        raise _fail(db, request, user, action, "APPROVAL_REQUIRED", "A supervisor approval for this incident is required.", 409, incident.id)
    _expire_if_needed(db, approval)
    if approval.status != "approved" or approval.action_type != FACE_MATCH_ACTION or approval.requested_by != user.id:
        raise _fail(db, request, user, action, "APPROVAL_INVALID", "Approval is not valid for this action.", 409, incident.id, "approval", approval.id)
    if body.watchlist_reference not in get_settings().authorised_watchlist_list:
        raise _fail(db, request, user, action, "FORBIDDEN", "Watchlist is not authorised.", 403, incident.id, "approval", approval.id)
    job = FaceMatchJob(incident_id=incident.id, approval_id=approval.id, watchlist_reference=body.watchlist_reference,
                       status="queued", created_by=user.id)
    db.add(job)
    db.flush()
    write_audit(db, action=action, result="success", actor=user, target_type="face_match_job", target_id=job.id,
                incident_id=incident.id, correlation_id=request.state.request_id, metadata={"approval_id": approval.id})
    db.commit()
    return {"job_id": job.id, "incident_id": incident.id, "status": job.status, "created_at": iso(job.created_at),
            "note": "Results, if any, are unverified leads for human verification."}
