import logging

from fastapi import APIRouter, Depends, Request
from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from app.core import events
from app.core.errors import ApiError
from app.core.permissions import REPORT_CREATE, REPORT_SHARE, REPORT_VIEW, has_permission, require_permission
from app.domain.access import get_visible_incident, sees_all_incidents
from app.infrastructure.database.models import Report, ReportShare, User
from app.infrastructure.database.session import get_db
from app.schemas.requests import ReportCreate, ReportShareBody
from app.services.audit import write_audit
from app.services.reporting import build_report, report_out

router = APIRouter()
logger = logging.getLogger("app.reports")


def _shared_with_user(db: Session, user: User, report_id: str) -> bool:
    return db.scalar(select(ReportShare.id).where(ReportShare.report_id == report_id, ReportShare.shared_with == user.id).limit(1)) is not None


def _visible_report(db: Session, user: User, report_id: str) -> Report:
    """Field officers (scoped roles) only see reports explicitly shared with them; 404 otherwise."""
    report = db.get(Report, report_id)
    if report is None or (not sees_all_incidents(user) and not _shared_with_user(db, user, report_id)):
        raise ApiError("RESOURCE_NOT_FOUND", "Report not found.", 404)
    return report


@router.post("/incidents/{incident_id}/reports", status_code=201)
def create_report(incident_id: str, request: Request, body: ReportCreate | None = None,
                  user: User = Depends(require_permission(REPORT_CREATE)), db: Session = Depends(get_db)):
    incident = get_visible_incident(db, user, incident_id)
    rid = request.state.request_id
    scenario = (body.scenario if body and body.scenario else None) or incident.scenario
    if scenario is None:
        raise ApiError("SCENARIO_NOT_ELIGIBLE", "Confirm the incident scenario before generating a report.", 409)
    try:
        report = build_report(db, incident, scenario, user.id)
        write_audit(db, action="report.create", result="success", actor=user, target_type="report", target_id=report.id,
                    incident_id=incident.id, correlation_id=rid, metadata={"scenario": scenario})
        db.commit()
    except Exception as exc:
        # Nothing is lost: incident, inputs and estimates are untouched; the caller can retry.
        db.rollback()
        logger.exception("report generation failed", extra={"incident_id": incident_id})
        write_audit(db, action="report.create", result="failure", actor=user, target_type="incident", target_id=incident.id,
                    incident_id=incident.id, correlation_id=rid, metadata={"error": type(exc).__name__})
        db.commit()
        raise ApiError("ANALYSIS_FAILED", "Report generation failed; records are unchanged. Retry the request.", 500) from exc
    events.publish_event(events.REPORT_CREATED, incident.id, {"report_id": report.id, "scenario": scenario}, rid)
    return report_out(report)


@router.get("/incidents/{incident_id}/reports")
def list_reports(incident_id: str, user: User = Depends(require_permission(REPORT_VIEW)), db: Session = Depends(get_db)):
    incident = get_visible_incident(db, user, incident_id)
    q = select(Report).where(Report.incident_id == incident.id)
    if not sees_all_incidents(user):
        q = q.where(Report.id.in_(select(ReportShare.report_id).where(ReportShare.shared_with == user.id)))
    rows = db.scalars(q.order_by(Report.created_at.desc())).all()
    return {"incident_id": incident.id, "reports": [report_out(r) for r in rows]}


@router.get("/reports/{report_id}")
def get_report(report_id: str, user: User = Depends(require_permission(REPORT_VIEW)), db: Session = Depends(get_db)):
    return report_out(_visible_report(db, user, report_id))


@router.post("/reports/{report_id}/share")
def share_report(report_id: str, body: ReportShareBody, request: Request,
                 user: User = Depends(require_permission(REPORT_SHARE)), db: Session = Depends(get_db)):
    report = db.get(Report, report_id)
    if report is None:
        raise ApiError("RESOURCE_NOT_FOUND", "Report not found.", 404)
    get_visible_incident(db, user, report.incident_id)
    targets: list[User] = []
    for ref in dict.fromkeys(body.shared_with):
        target = db.scalar(select(User).where(or_(User.id == ref, User.external_subject == ref)))
        if target is None or not target.is_active or target.role != "field_officer":
            raise ApiError("VALIDATION_ERROR", "Reports can only be shared with existing field officers.", 422, {"shared_with": ref[:64]})
        targets.append(target)
    rid = request.state.request_id
    for t in targets:
        if not _shared_with_user(db, t, report.id):
            db.add(ReportShare(report_id=report.id, incident_id=report.incident_id, shared_with=t.id, shared_by=user.id))
        write_audit(db, action="report.share", result="success", actor=user, target_type="report", target_id=report.id,
                    incident_id=report.incident_id, correlation_id=rid, metadata={"shared_with": t.id})
    db.commit()
    return {"report_id": report.id, "incident_id": report.incident_id, "shared_with": [t.id for t in targets]}
