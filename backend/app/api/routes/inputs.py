from datetime import datetime

from fastapi import APIRouter, Depends, File, Form, Request, UploadFile
from sqlalchemy.orm import Session

from app.core import events
from app.core.errors import ApiError
from app.domain.access import get_visible_incident
from app.services.ingestion.pipeline import create_incident_for_input, run_input_pipeline
from app.workers import runner

from app.core.config import get_settings
from app.core.middleware import rate_limit_ingest
from app.core.permissions import INPUT_SUBMIT, INPUT_SUBMIT_REPORT, require_permission
from app.domain.constants import SOURCE_PRIORITY
from app.infrastructure.database.models import Input, User
from app.infrastructure.database.session import get_db
from app.infrastructure.storage.media import save_upload
from app.schemas.common import to_utc
from app.schemas.requests import PublicTipInput, ReportInput, VideoFeedInput
from app.services.audit import write_audit
from app.services.ingestion.validation import (
    check_audio_magic, sanitise_filename, validate_audio_upload, validate_stream_reference,
)

router = APIRouter(dependencies=[Depends(rate_limit_ingest)])


def _record(db: Session, request: Request, user: User, inp: Input, action: str, with_incident: bool = False):
    db.add(inp)
    db.flush()
    incident = create_incident_for_input(db, inp, user.id, request.state.request_id) if with_incident else None
    write_audit(db, action=action, result="success", actor=user, target_type="input", target_id=inp.id,
                correlation_id=request.state.request_id, metadata={"source_type": inp.source_type})
    db.commit()
    return incident


def _start_pipeline(request: Request, inp: Input, incident) -> None:
    rid = request.state.request_id
    events.publish_event(events.INCIDENT_CREATED, incident.id, {"status": incident.status, "location_status": incident.location_status}, rid)
    runner.submit(run_input_pipeline, inp.id, rid)


@router.post("/inputs/audio", status_code=202)
def submit_audio(
    request: Request,
    file: UploadFile = File(...),
    source_id: str | None = Form(default=None, max_length=128),
    reported_at: datetime | None = Form(default=None),
    incident_hint: str | None = Form(default=None, max_length=500),
    video_feed_id: str | None = Form(default=None, max_length=36),
    user: User = Depends(require_permission(INPUT_SUBMIT)),
    db: Session = Depends(get_db),
):
    settings = get_settings()
    ext = validate_audio_upload(file.filename, file.content_type)
    if video_feed_id:
        feed = db.get(Input, video_feed_id)
        if feed is None or feed.source_type not in ("cctv", "drone_feed"):
            raise ApiError("RESOURCE_NOT_FOUND", "Video feed not found.", 404)
    ref, size = save_upload(settings, file.file, ext, "audio", validate_head=lambda head: check_audio_magic(ext, head))
    inp = Input(
        source_type="walkie_talkie", source_priority=SOURCE_PRIORITY["walkie_talkie"], source_id=source_id,
        submitted_by=user.id, storage_ref=ref, reported_at=to_utc(reported_at), processing_status="queued",
        provenance={"original_filename": sanitise_filename(file.filename), "size_bytes": size, "incident_hint": incident_hint,
                    **({"video_feed_id": video_feed_id} if video_feed_id else {})},
    )
    try:
        incident = _record(db, request, user, inp, "input.audio", with_incident=True)
    except Exception:
        # remove the stored file if the record could not be persisted
        from app.infrastructure.storage.media import resolve_media
        resolve_media(settings, ref).unlink(missing_ok=True)
        raise
    _start_pipeline(request, inp, incident)
    return {"input_id": inp.id, "incident_id": incident.id, "processing_status": "queued", "correlation_id": request.state.request_id}


@router.post("/inputs/reports", status_code=202)
def submit_report(
    body: ReportInput,
    request: Request,
    user: User = Depends(require_permission(INPUT_SUBMIT_REPORT)),
    db: Session = Depends(get_db),
):
    prov = {"submitted_by": user.id, "manual_report": True}  # actor is the authenticated user, not client-supplied
    if body.video_feed_id:
        feed = db.get(Input, body.video_feed_id)
        if feed is None or feed.source_type not in ("cctv", "drone_feed"):
            raise ApiError("RESOURCE_NOT_FOUND", "Video feed not found.", 404)
        prov["video_feed_id"] = feed.id
    inp = Input(
        source_type=body.source, source_priority=SOURCE_PRIORITY[body.source], submitted_by=user.id,
        transcript=body.transcript, reported_at=to_utc(body.reported_at), processing_status="queued",
        provenance=prov,
    )
    incident = _record(db, request, user, inp, "input.report", with_incident=True)
    _start_pipeline(request, inp, incident)
    return {"input_id": inp.id, "incident_id": incident.id, "processing_status": "queued", "correlation_id": request.state.request_id}


@router.post("/inputs/video-feeds", status_code=201)
def register_video_feed(
    body: VideoFeedInput,
    request: Request,
    user: User = Depends(require_permission(INPUT_SUBMIT)),
    db: Session = Depends(get_db),
):
    ref = validate_stream_reference(body.stream_uri, get_settings())
    provenance = {"label": body.label, "location_verified": bool(body.location and body.location_verified)}
    if body.location:
        provenance["location"] = {"latitude": body.location.latitude, "longitude": body.location.longitude}
    inp = Input(
        source_type=body.source_type, source_priority=SOURCE_PRIORITY[body.source_type], submitted_by=user.id,
        storage_ref=ref, processing_status="queued", provenance=provenance,
    )
    _record(db, request, user, inp, "input.video_feed")
    # The stream reference is deliberately not echoed back.
    return {"input_id": inp.id, "source_type": inp.source_type, "label": body.label, "stream_registered": True,
            "processing_status": inp.processing_status, "correlation_id": request.state.request_id}


@router.post("/inputs/public-tips", status_code=202)
def submit_public_tip(
    body: PublicTipInput,
    request: Request,
    user: User = Depends(require_permission(INPUT_SUBMIT_REPORT)),
    db: Session = Depends(get_db),
):
    incident_id = get_visible_incident(db, user, body.incident_id).id if body.incident_id else None
    inp = Input(
        source_type="public_info", source_priority=SOURCE_PRIORITY["public_info"], submitted_by=user.id, incident_id=incident_id,
        reported_text=body.text, reported_at=to_utc(body.reported_at), processing_status="queued",
        provenance={"verification_status": "unverified", "location_text": body.location_text},
    )
    _record(db, request, user, inp, "input.public_tip")
    if incident_id:  # attached tips are processed for review only: they never overwrite a higher-priority location
        runner.submit(run_input_pipeline, inp.id, request.state.request_id)
    return {"input_id": inp.id, "incident_id": incident_id, "verification_status": "unverified", "source_priority": 3,
            "processing_status": "queued", "correlation_id": request.state.request_id}
