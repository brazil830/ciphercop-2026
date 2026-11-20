from datetime import datetime, timezone

from fastapi import APIRouter, Depends, Query, Request
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core import events
from app.core.errors import ApiError
from app.core.permissions import (
    INCIDENT_CLASSIFY, INCIDENT_CORRECT_LOCATION, INCIDENT_CREATE, INCIDENT_UPDATE, INCIDENT_VIEW, require_permission,
)
from app.domain.access import get_visible_incident, shared_incident_ids, sees_all_incidents
from app.domain.constants import INCIDENT_STATUSES, LOCATION_STATUSES, SCENARIOS
from app.infrastructure.database.models import Incident, Input, Observation, User
from app.infrastructure.database.session import get_db
from app.schemas.requests import ClassifyRequest, IncidentCreate, IncidentPatch, ResolveLocationRequest
from app.schemas.serializers import incident_out, observation_out
from app.services.audit import write_audit
from app.services.geospatial import h3_cell

router = APIRouter()


@router.get("/incidents")
def list_incidents(
    status: str | None = Query(default=None),
    scenario: str | None = Query(default=None),
    location_status: str | None = Query(default=None),
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    user: User = Depends(require_permission(INCIDENT_VIEW)),
    db: Session = Depends(get_db),
):
    for value, allowed, name in ((status, INCIDENT_STATUSES, "status"), (scenario, SCENARIOS, "scenario"), (location_status, LOCATION_STATUSES, "location_status")):
        if value is not None and value not in allowed:
            raise ApiError("VALIDATION_ERROR", f"Invalid {name} filter.", 422, {"allowed": list(allowed)})
    q = select(Incident)
    if not sees_all_incidents(user):
        q = q.where(Incident.id.in_(shared_incident_ids(db, user)))
    if status:
        q = q.where(Incident.status == status)
    if scenario:
        q = q.where(Incident.scenario == scenario)
    if location_status:
        q = q.where(Incident.location_status == location_status)
    total = db.scalar(select(func.count()).select_from(q.subquery()))
    rows = db.scalars(q.order_by(Incident.created_at.desc()).limit(limit).offset(offset)).all()
    return {"items": [incident_out(i) for i in rows], "total": total, "limit": limit, "offset": offset}


@router.post("/incidents", status_code=201)
def create_incident(
    body: IncidentCreate,
    request: Request,
    user: User = Depends(require_permission(INCIDENT_CREATE)),
    db: Session = Depends(get_db),
):
    incident = Incident(status="awaiting_review", reported_location_text=body.reported_location_text, created_by=user.id,
                        location_source=body.location_source)
    if body.latitude is not None:
        incident.latitude, incident.longitude = body.latitude, body.longitude
        incident.location_status = "resolved"
        incident.h3_cell = h3_cell(body.latitude, body.longitude)
    else:
        incident.location_status = body.location_status or "unresolved"
    db.add(incident)
    db.flush()
    for input_id in body.input_ids:
        inp = db.get(Input, input_id)
        if inp is None:
            raise ApiError("RESOURCE_NOT_FOUND", "Referenced input not found.", 404, {"input_id": input_id})
        inp.incident_id = incident.id
    rid = request.state.request_id
    write_audit(db, action="incident.create", result="success", actor=user, target_type="incident", target_id=incident.id,
                incident_id=incident.id, correlation_id=rid, metadata={"location_status": incident.location_status})
    db.commit()
    events.publish_event(events.INCIDENT_CREATED, incident.id, {"status": incident.status, "location_status": incident.location_status}, rid)
    return incident_out(incident)


@router.get("/incidents/{incident_id}")
def get_incident(incident_id: str, user: User = Depends(require_permission(INCIDENT_VIEW)), db: Session = Depends(get_db)):
    incident = get_visible_incident(db, user, incident_id)
    observations = db.scalars(select(Observation).where(Observation.incident_id == incident.id).order_by(Observation.observed_at.desc())).all()
    out = incident_out(incident)
    out["observations"] = [observation_out(o) for o in observations]
    return out


@router.get("/incidents/{incident_id}/observations")
def list_observations(incident_id: str, user: User = Depends(require_permission(INCIDENT_VIEW)), db: Session = Depends(get_db)):
    incident = get_visible_incident(db, user, incident_id)
    rows = db.scalars(select(Observation).where(Observation.incident_id == incident.id).order_by(Observation.observed_at.desc())).all()
    return {"incident_id": incident.id, "observations": [observation_out(o) for o in rows]}


@router.patch("/incidents/{incident_id}")
def patch_incident(
    incident_id: str,
    body: IncidentPatch,
    request: Request,
    user: User = Depends(require_permission(INCIDENT_UPDATE)),
    db: Session = Depends(get_db),
):
    incident = get_visible_incident(db, user, incident_id)
    changed = {}
    if body.reported_location_text is not None and body.reported_location_text != incident.reported_location_text:
        incident.reported_location_text = body.reported_location_text
        changed["reported_location_text"] = True
    if body.status is not None and body.status != incident.status:
        if incident.status in ("dispatched", "completed", "cancelled") and body.status in ("processing", "awaiting_review", "ready_for_dispatch"):
            raise ApiError("VALIDATION_ERROR", "Status transition not allowed.", 409, {"from": incident.status, "to": body.status})
        if body.status == "ready_for_dispatch" and incident.location_status not in ("resolved", "operator_confirmed"):
            raise ApiError("LOCATION_UNRESOLVED", "Location must be resolved before the incident is ready for dispatch.", 409)
        changed["status"] = f"{incident.status}->{body.status}"
        incident.status = body.status
    rid = request.state.request_id
    write_audit(db, action="incident.update", result="success", actor=user, target_type="incident", target_id=incident.id,
                incident_id=incident.id, correlation_id=rid, metadata=changed)
    db.commit()
    events.publish_event(events.INCIDENT_UPDATED, incident.id, {"status": incident.status}, rid)
    return incident_out(incident)


@router.post("/incidents/{incident_id}/classify")
def classify_incident(
    incident_id: str,
    body: ClassifyRequest,
    request: Request,
    user: User = Depends(require_permission(INCIDENT_CLASSIFY)),
    db: Session = Depends(get_db),
):
    incident = get_visible_incident(db, user, incident_id)
    if not body.operator_confirmed:
        raise ApiError("VALIDATION_ERROR", "Operator confirmation is required to set the scenario.", 422)
    previous = incident.scenario
    incident.scenario = body.scenario
    now = datetime.now(timezone.utc)
    for o in db.scalars(select(Observation).where(Observation.incident_id == incident.id, Observation.observation_type == "classification",
                                                  Observation.review_status == "unreviewed")):
        o.review_status = "accepted" if (o.value or {}).get("proposed_scenario") == body.scenario else "corrected"
        o.reviewed_by, o.reviewed_at = user.id, now
    rid = request.state.request_id
    write_audit(db, action="incident.classify", result="success", actor=user, target_type="incident", target_id=incident.id,
                incident_id=incident.id, reason=body.reason, correlation_id=rid,
                metadata={"from": previous, "to": body.scenario})
    db.commit()
    events.publish_event(events.INCIDENT_UPDATED, incident.id, {"scenario": incident.scenario}, rid)
    return incident_out(incident)


@router.post("/incidents/{incident_id}/resolve-location")
def resolve_location(
    incident_id: str,
    body: ResolveLocationRequest,
    request: Request,
    user: User = Depends(require_permission(INCIDENT_CORRECT_LOCATION)),
    db: Session = Depends(get_db),
):
    incident = get_visible_incident(db, user, incident_id)
    if not body.operator_confirmed:
        raise ApiError("VALIDATION_ERROR", "Operator confirmation is required to correct the location.", 422)
    incident.latitude, incident.longitude = body.latitude, body.longitude
    incident.h3_cell = h3_cell(body.latitude, body.longitude)
    incident.location_status = "operator_confirmed"
    incident.location_source = "operator"
    incident.location_confirmed_by = user.id
    incident.location_confirmed_at = datetime.now(timezone.utc)
    for o in db.scalars(select(Observation).where(Observation.incident_id == incident.id, Observation.observation_type.in_(("location", "location_conflict")),
                                                  Observation.review_status == "unreviewed")):
        o.review_status, o.reviewed_by, o.reviewed_at = "corrected", user.id, incident.location_confirmed_at
    rid = request.state.request_id
    write_audit(db, action="incident.location_resolve", result="success", actor=user, target_type="incident", target_id=incident.id,
                incident_id=incident.id, reason=body.reason, correlation_id=rid,
                metadata={"latitude": body.latitude, "longitude": body.longitude})
    db.commit()
    events.publish_event(events.INCIDENT_LOCATION_RESOLVED, incident.id, {"location_status": incident.location_status}, rid)
    return incident_out(incident)
