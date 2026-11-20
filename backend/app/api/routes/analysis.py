"""Density analysis, processing metrics, input status and manual transcript entry."""
from fastapi import APIRouter, Depends, Request
from sqlalchemy.orm import Session

from app.core.errors import ApiError
from app.core.middleware import rate_limit_analysis
from app.core.permissions import ANALYSIS_RUN, INCIDENT_UPDATE, INCIDENT_VIEW, has_permission, require_permission
from app.domain.access import get_visible_incident, sees_all_incidents
from app.infrastructure.database.models import Input, User
from app.infrastructure.database.session import get_db
from app.schemas.common import iso
from app.schemas.requests import DensityAnalysisRequest, TranscriptEntry
from app.services.audit import write_audit
from app.services.density import density_view, resolve_feed, run_density_job
from app.services.ingestion.pipeline import init_stages, metrics_for, run_input_pipeline
from app.workers import runner

router = APIRouter()


@router.post("/incidents/{incident_id}/analysis/density", status_code=202, dependencies=[Depends(rate_limit_analysis)])
def start_density_analysis(incident_id: str, request: Request, body: DensityAnalysisRequest | None = None,
                           user: User = Depends(require_permission(ANALYSIS_RUN)), db: Session = Depends(get_db)):
    incident = get_visible_incident(db, user, incident_id)
    body = body or DensityAnalysisRequest()
    rid = request.state.request_id
    feed_id = None
    if "cctv" in body.sources:
        feed = resolve_feed(db, incident, body.input_id)
        if feed is None:
            write_audit(db, action="analysis.density", result="failure", actor=user, target_type="incident", target_id=incident.id,
                        incident_id=incident.id, reason="SOURCE_UNAVAILABLE", correlation_id=rid)
            db.commit()
            raise ApiError("SOURCE_UNAVAILABLE", "No video feed is associated with this incident.", 409,
                           {"state": "SOURCE_UNAVAILABLE"})
        feed_id = feed.id
    write_audit(db, action="analysis.density", result="success", actor=user, target_type="incident", target_id=incident.id,
                incident_id=incident.id, correlation_id=rid, metadata={"sources": ",".join(body.sources)})
    db.commit()
    runner.submit(run_density_job, incident.id, feed_id, list(body.sources), body.cell_tower_scale, rid)
    return {"incident_id": incident.id, "status": "queued", "feed_input_id": feed_id, "correlation_id": rid}


@router.get("/incidents/{incident_id}/density")
def get_density(incident_id: str, user: User = Depends(require_permission(INCIDENT_VIEW)), db: Session = Depends(get_db)):
    return density_view(db, get_visible_incident(db, user, incident_id))


@router.get("/incidents/{incident_id}/metrics")
def get_metrics(incident_id: str, user: User = Depends(require_permission(INCIDENT_VIEW)), db: Session = Depends(get_db)):
    return metrics_for(db, get_visible_incident(db, user, incident_id).id)


@router.get("/inputs/{input_id}")
def get_input(input_id: str, user: User = Depends(require_permission(INCIDENT_VIEW)), db: Session = Depends(get_db)):
    inp = db.get(Input, input_id)
    if inp is None or (inp.incident_id is None and not sees_all_incidents(user)):
        raise ApiError("RESOURCE_NOT_FOUND", "Input not found.", 404)
    if inp.incident_id:
        get_visible_incident(db, user, inp.incident_id)
    prov = {k: v for k, v in (inp.provenance or {}).items() if k != "original_filename"}
    return {"input_id": inp.id, "incident_id": inp.incident_id, "source_type": inp.source_type, "source_priority": inp.source_priority,
            "processing_status": inp.processing_status, "transcript": inp.transcript, "received_at": iso(inp.received_at),
            "provenance": prov}


@router.post("/incidents/{incident_id}/transcript", status_code=202)
def enter_transcript(incident_id: str, body: TranscriptEntry, request: Request,
                     user: User = Depends(require_permission(INCIDENT_UPDATE)), db: Session = Depends(get_db)):
    """Operator manual transcript entry (e.g. after unclear audio). Re-runs extraction, geocoding and proposal."""
    incident = get_visible_incident(db, user, incident_id)
    rid = request.state.request_id
    inp = Input(source_type="walkie_talkie", source_priority=1, incident_id=incident.id, submitted_by=user.id, transcript=body.transcript,
                processing_status="queued", provenance={"manual_entry": True, "entered_by": user.id})
    db.add(inp)
    db.flush()
    init_stages(inp)
    incident.status = "processing"
    write_audit(db, action="incident.transcript_entered", result="success", actor=user, target_type="input", target_id=inp.id,
                incident_id=incident.id, correlation_id=rid)
    db.commit()
    runner.submit(run_input_pipeline, inp.id, rid)
    return {"input_id": inp.id, "incident_id": incident.id, "processing_status": "queued", "correlation_id": rid}
