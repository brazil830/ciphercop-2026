import hashlib
import json
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, Header, Request, Response
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core import events
from app.core.errors import ApiError
from app.core.permissions import DISPATCH_INITIATE, DISPATCH_VIEW, require_permission
from app.domain.access import get_visible_incident
from app.domain.constants import DISPATCH_TERMINAL
from app.infrastructure.database.models import Dispatch, IdempotencyKey, Incident, User
from app.infrastructure.database.session import get_db
from app.schemas.requests import DispatchCreate
from app.schemas.serializers import dispatch_out, telemetry_out
from app.services.drone.simulator import telemetry_for
from app.services.ingestion.pipeline import record_dispatch_created
from app.services.audit import write_audit
from app.services.drone import start_simulation
from app.services.geospatial import h3_cell

router = APIRouter()


def _reject(db: Session, request: Request, user: User, incident: Incident, code: str, message: str, status: int, reason: str) -> ApiError:
    write_audit(db, action="dispatch.requested", result="denied", actor=user, target_type="incident", target_id=incident.id,
                incident_id=incident.id, reason=reason, correlation_id=request.state.request_id, metadata={"code": code})
    db.commit()
    return ApiError(code, message, status)


def _create_response(d: Dispatch) -> dict:
    return {"dispatch_id": d.id, "status": d.status, "mode": d.mode, "incident_id": d.incident_id, "is_simulated": True}


def _replay(existing: IdempotencyKey, request_hash: str) -> Response:
    if existing.request_hash != request_hash:
        raise ApiError("IDEMPOTENCY_CONFLICT", "Idempotency-Key was already used with a different request.", 409)
    return Response(content=json.dumps(existing.response), status_code=existing.status_code, media_type="application/json",
                    headers={"Idempotent-Replay": "true"})


@router.post("/incidents/{incident_id}/dispatches", status_code=202)
def create_dispatch(
    incident_id: str,
    body: DispatchCreate,
    request: Request,
    idempotency_key: str | None = Header(default=None, alias="Idempotency-Key", max_length=128),
    user: User = Depends(require_permission(DISPATCH_INITIATE)),
    db: Session = Depends(get_db),
):
    incident = get_visible_incident(db, user, incident_id)
    scope = f"dispatch:{incident.id}"
    request_hash = hashlib.sha256(json.dumps(body.model_dump(), sort_keys=True).encode()).hexdigest()

    if idempotency_key:
        existing = db.scalar(select(IdempotencyKey).where(
            IdempotencyKey.key == idempotency_key, IdempotencyKey.user_id == user.id, IdempotencyKey.scope == scope))
        if existing:
            return _replay(existing, request_hash)

    if body.mode != "simulation":
        raise _reject(db, request, user, incident, "DISPATCH_NOT_ALLOWED", "Only simulation mode is available.", 409, "mode not allowed")
    if incident.location_status == "ambiguous":
        raise _reject(db, request, user, incident, "LOCATION_AMBIGUOUS", "The reported location needs operator confirmation.", 409, "location ambiguous")
    if incident.location_status not in ("resolved", "operator_confirmed") or incident.latitude is None:
        raise _reject(db, request, user, incident, "LOCATION_UNRESOLVED", "The incident location is not resolved.", 409, "location unresolved")
    if body.operator_confirmed is not True:
        raise _reject(db, request, user, incident, "DISPATCH_NOT_ALLOWED", "Operator confirmation is required.", 409, "operator confirmation missing")
    if incident.status in ("completed", "cancelled", "failed"):
        raise _reject(db, request, user, incident, "DISPATCH_NOT_ALLOWED", "Incident is closed.", 409, "incident closed")

    lat = body.target.latitude if body.target else incident.latitude
    lon = body.target.longitude if body.target else incident.longitude
    now = datetime.now(timezone.utc)
    dispatch = Dispatch(incident_id=incident.id, requested_by=user.id, mode="simulation", status="queued",
                        target_latitude=lat, target_longitude=lon, target_h3_cell=h3_cell(lat, lon), operator_confirmed_at=now)
    db.add(dispatch)
    db.flush()
    incident.status = "dispatched"
    record_dispatch_created(db, incident.id, now)
    response = _create_response(dispatch)
    if idempotency_key:
        db.add(IdempotencyKey(key=idempotency_key, user_id=user.id, scope=scope, request_hash=request_hash,
                              response=response, status_code=202))
    write_audit(db, action="dispatch.requested", result="success", actor=user, target_type="dispatch", target_id=dispatch.id,
                incident_id=incident.id, correlation_id=request.state.request_id, metadata={"mode": "simulation"})
    try:
        db.commit()  # dispatch + idempotency key + audit in one transaction; failure => 503, never success
    except IntegrityError:
        db.rollback()
        existing = db.scalar(select(IdempotencyKey).where(
            IdempotencyKey.key == idempotency_key, IdempotencyKey.user_id == user.id, IdempotencyKey.scope == scope)) if idempotency_key else None
        if existing:
            return _replay(existing, request_hash)
        raise
    events.publish_event(events.DISPATCH_REQUESTED, incident.id, {"dispatch_id": dispatch.id, "status": dispatch.status, "mode": "simulation"},
                         request.state.request_id)
    start_simulation(dispatch.id)
    return response


@router.get("/dispatches/{dispatch_id}")
def get_dispatch(dispatch_id: str, user: User = Depends(require_permission(DISPATCH_VIEW)), db: Session = Depends(get_db)):
    dispatch = db.get(Dispatch, dispatch_id)
    if dispatch is None:
        raise ApiError("RESOURCE_NOT_FOUND", "Dispatch not found.", 404)
    get_visible_incident(db, user, dispatch.incident_id)
    return dispatch_out(dispatch)


@router.get("/dispatches/{dispatch_id}/telemetry")
def get_telemetry(dispatch_id: str, user: User = Depends(require_permission(DISPATCH_VIEW)), db: Session = Depends(get_db)):
    dispatch = db.get(Dispatch, dispatch_id)
    if dispatch is None:
        raise ApiError("RESOURCE_NOT_FOUND", "Dispatch not found.", 404)
    get_visible_incident(db, user, dispatch.incident_id)
    return {"dispatch_id": dispatch.id, "is_simulated": True, "telemetry": [telemetry_out(t) for t in telemetry_for(db, dispatch.id)]}


@router.post("/dispatches/{dispatch_id}/cancel")
def cancel_dispatch(dispatch_id: str, request: Request, user: User = Depends(require_permission(DISPATCH_INITIATE)), db: Session = Depends(get_db)):
    dispatch = db.get(Dispatch, dispatch_id)
    if dispatch is None:
        raise ApiError("RESOURCE_NOT_FOUND", "Dispatch not found.", 404)
    get_visible_incident(db, user, dispatch.incident_id)
    if dispatch.status in DISPATCH_TERMINAL:
        raise ApiError("DISPATCH_NOT_ALLOWED", f"Dispatch is already {dispatch.status}.", 409)
    dispatch.status = "cancelled"
    dispatch.completed_at = datetime.now(timezone.utc)
    write_audit(db, action="dispatch.cancelled", result="success", actor=user, target_type="dispatch", target_id=dispatch.id,
                incident_id=dispatch.incident_id, correlation_id=request.state.request_id)
    db.commit()
    events.publish_event(events.DISPATCH_STATUS_CHANGED, dispatch.incident_id, {"dispatch_id": dispatch.id, "status": "cancelled"},
                         request.state.request_id)
    return dispatch_out(dispatch)


@router.get("/incidents/{incident_id}/dispatches")
def list_dispatches(incident_id: str, user: User = Depends(require_permission(DISPATCH_VIEW)), db: Session = Depends(get_db)):
    incident = get_visible_incident(db, user, incident_id)
    rows = db.scalars(select(Dispatch).where(Dispatch.incident_id == incident.id).order_by(Dispatch.created_at.desc())).all()
    return {"incident_id": incident.id, "dispatches": [dispatch_out(d) for d in rows]}
