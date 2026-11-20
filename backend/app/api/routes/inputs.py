from datetime import datetime

from fastapi import APIRouter, Depends, File, Form, Request, UploadFile
from sqlalchemy.orm import Session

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


def _record(db: Session, request: Request, user: User, inp: Input, action: str) -> None:
    db.add(inp)
    db.flush()
    write_audit(db, action=action, result="success", actor=user, target_type="input", target_id=inp.id,
                correlation_id=request.state.request_id, metadata={"source_type": inp.source_type})
    db.commit()


@router.post("/inputs/audio", status_code=202)
def submit_audio(
    request: Request,
    file: UploadFile = File(...),
    source_id: str | None = Form(default=None, max_length=128),
    reported_at: datetime | None = Form(default=None),
    incident_hint: str | None = Form(default=None, max_length=500),
    user: User = Depends(require_permission(INPUT_SUBMIT)),
    db: Session = Depends(get_db),
):
    settings = get_settings()
    ext = validate_audio_upload(file.filename, file.content_type)
    ref, size = save_upload(settings, file.file, ext, "audio", validate_head=lambda head: check_audio_magic(ext, head))
    inp = Input(
        source_type="walkie_talkie", source_priority=SOURCE_PRIORITY["walkie_talkie"], source_id=source_id,
        submitted_by=user.id, storage_ref=ref, reported_at=to_utc(reported_at), processing_status="queued",
        provenance={"original_filename": sanitise_filename(file.filename), "size_bytes": size, "incident_hint": incident_hint},
    )
    try:
        _record(db, request, user, inp, "input.audio")
    except Exception:
        # remove the stored file if the record could not be persisted
        from app.infrastructure.storage.media import resolve_media
        resolve_media(settings, ref).unlink(missing_ok=True)
        raise
    return {"input_id": inp.id, "processing_status": inp.processing_status, "correlation_id": request.state.request_id}


@router.post("/inputs/reports", status_code=202)
def submit_report(
    body: ReportInput,
    request: Request,
    user: User = Depends(require_permission(INPUT_SUBMIT_REPORT)),
    db: Session = Depends(get_db),
):
    inp = Input(
        source_type=body.source, source_priority=SOURCE_PRIORITY[body.source], submitted_by=user.id,
        transcript=body.transcript, reported_at=to_utc(body.reported_at), processing_status="queued",
        provenance={"submitted_by": user.id, "manual_report": True},  # actor is the authenticated user, not client-supplied
    )
    _record(db, request, user, inp, "input.report")
    return {"input_id": inp.id, "processing_status": inp.processing_status, "correlation_id": request.state.request_id}


@router.post("/inputs/video-feeds", status_code=201)
def register_video_feed(
    body: VideoFeedInput,
    request: Request,
    user: User = Depends(require_permission(INPUT_SUBMIT)),
    db: Session = Depends(get_db),
):
    ref = validate_stream_reference(body.stream_uri, get_settings())
    provenance = {"label": body.label}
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
    inp = Input(
        source_type="public_info", source_priority=SOURCE_PRIORITY["public_info"], submitted_by=user.id,
        reported_text=body.text, reported_at=to_utc(body.reported_at), processing_status="queued",
        provenance={"verification_status": "unverified", "location_text": body.location_text},
    )
    _record(db, request, user, inp, "input.public_tip")
    return {"input_id": inp.id, "verification_status": "unverified", "source_priority": 3,
            "processing_status": inp.processing_status, "correlation_id": request.state.request_id}
