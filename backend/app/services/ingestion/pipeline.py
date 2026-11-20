"""Input -> incident pipeline: transcribe -> extract -> geocode -> classification proposal -> density.

Runs in the background worker. Stage timestamps and statuses are kept in inputs.provenance so
GET /incidents/{id}/metrics can report durations and failed stages. A failed stage never fabricates data:
the input is marked needs_review/failed and the operator can enter a transcript or location manually."""
import logging
from datetime import datetime, timezone

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core import events
from app.core.config import get_settings
from app.domain.constants import SOURCE_PRIORITY
from app.infrastructure.database.models import Incident, Input, Observation
from app.infrastructure.database.session import new_session
from app.infrastructure.storage.media import resolve_media
from app.schemas.common import iso
from app.services.audit import write_audit
from app.services.density import analyze_feed, resolve_feed
from app.services.extraction import MODEL_NAME as EXTRACTOR, extract
from app.services.geospatial.geocoder import get_geocoder
from app.services.geospatial.locations import apply_location_candidate, publish_resolved
from app.services.speech import transcribe_audio

logger = logging.getLogger("app.pipeline")
INCIDENT_CLASSIFICATION_PROPOSED = events.INCIDENT_CLASSIFICATION_PROPOSED


def _now() -> datetime:
    return datetime.now(timezone.utc)


def init_stages(inp: Input) -> None:
    prov = dict(inp.provenance or {})
    prov["stages"] = {"input_accepted": iso(inp.received_at)}
    prov["stage_status"] = {}
    inp.provenance = prov


def create_incident_for_input(db: Session, inp: Input, user_id: str | None, correlation_id: str | None) -> Incident:
    """Create the incident synchronously (so the caller can return its id) and stamp 'input accepted'."""
    incident = Incident(status="processing", created_by=user_id, location_status="unresolved")
    db.add(incident)
    db.flush()
    inp.incident_id = incident.id
    init_stages(inp)
    write_audit(db, action="incident.create", result="success", actor=user_id, target_type="incident", target_id=incident.id,
                incident_id=incident.id, correlation_id=correlation_id, metadata={"origin_input": inp.id})
    return incident


def _settle(incident: Incident) -> None:
    """Move a freshly processed incident to operator review without regressing a dispatched/closed one."""
    if incident.status in ("received", "processing"):
        incident.status = "awaiting_review"


def _stage(inp: Input, name: str, status: str, stamp: bool | None = None, **extra) -> None:
    prov = dict(inp.provenance or {})
    stages = dict(prov.get("stages", {}))
    states = dict(prov.get("stage_status", {}))
    states[name] = {"status": status, **extra}
    if stamp if stamp is not None else status in ("succeeded", "needs_review"):
        stages[f"{name}_done"] = iso(_now())
    prov["stages"], prov["stage_status"] = stages, states
    inp.provenance = prov


def run_input_pipeline(input_id: str, correlation_id: str | None = None) -> None:
    db = new_session()
    try:
        inp = db.get(Input, input_id)
        if inp is None or inp.incident_id is None:
            return
        try:
            _run(db, inp, correlation_id)
        except Exception as exc:
            logger.exception("pipeline crashed", extra={"input_id": input_id})
            db.rollback()
            inp = db.get(Input, input_id)
            _stage(inp, "pipeline", "failed", error=type(exc).__name__)
            inp.processing_status = "failed"
            incident = db.get(Incident, inp.incident_id)
            _settle(incident)
            write_audit(db, action="input.pipeline", result="failure", actor=None, target_type="input", target_id=inp.id,
                        incident_id=inp.incident_id, correlation_id=correlation_id, metadata={"error": type(exc).__name__})
            db.commit()
    finally:
        db.close()


def _run(db: Session, inp: Input, correlation_id: str | None) -> None:
    settings = get_settings()
    incident = db.get(Incident, inp.incident_id)
    inp.processing_status = "running"
    db.commit()
    failed: list[str] = []
    review: list[str] = []
    is_sim = False

    # 1. transcription (audio only)
    text = inp.transcript or inp.reported_text
    if inp.storage_ref and inp.source_type == "walkie_talkie" and not inp.transcript:
        result = transcribe_audio(resolve_media(settings, inp.storage_ref), settings)
        prov = dict(inp.provenance or {})
        prov["transcription"] = {"status": result.status, "model_name": result.model_name, "language": result.language,
                                 "duration_s": result.duration_s, "is_simulated": result.is_simulated, "failure_reason": result.failure_reason,
                                 "transcribed_at": iso(_now())}
        inp.provenance = prov
        is_sim = result.is_simulated
        if result.status != "succeeded":
            _stage(inp, "transcription", "failed", reason=result.failure_reason)
            inp.processing_status = "needs_review" if result.status == "failed" else "failed"
            _settle(incident)
            write_audit(db, action="input.pipeline", result="failure", actor=None, target_type="input", target_id=inp.id,
                        incident_id=incident.id, reason=result.failure_reason, correlation_id=correlation_id,
                        metadata={"stage": "transcription"})
            db.commit()
            events.publish_event(events.INCIDENT_UPDATED, incident.id, {"status": incident.status, "processing_status": inp.processing_status}, correlation_id)
            return
        inp.transcript = text = result.transcript
        _stage(inp, "transcription", "succeeded")
    else:
        _stage(inp, "transcription", "skipped", reason="transcript_provided")
    db.commit()

    # 2. extraction
    prov = inp.provenance or {}
    hint = prov.get("location_text") or None
    ex = extract(text, hint)
    if ex["location_text"] and (inp.source_type == "walkie_talkie" or not incident.reported_location_text):
        incident.reported_location_text = ex["location_text"]
    db.add(Observation(incident_id=incident.id, input_id=inp.id, observation_type="classification", source=inp.source_type,
                       value={**ex, "proposed_scenario": ex["incident_type_candidate"]}, confidence=ex["extraction_confidence"],
                       observed_at=_now(), model_name=EXTRACTOR, is_simulated=is_sim, review_status="unreviewed"))
    _stage(inp, "extraction", "needs_review" if ex["needs_operator_review"] else "succeeded")
    if ex["needs_operator_review"]:
        review.append("extraction")
    db.commit()

    # 3. geocoding / location resolution
    geo = None
    applied = {"applied": False, "reason": "no_location_text", "conflict": False}
    if ex["location_text"]:
        geo = get_geocoder(settings).geocode(ex["location_text"], ex["locality_hint"])
        applied = apply_location_candidate(db, incident, source=inp.source_type, geo_status=geo.status, latitude=geo.latitude,
                                           longitude=geo.longitude, input_id=inp.id, correlation_id=correlation_id)
    else:
        apply_location_candidate(db, incident, source=inp.source_type, geo_status="unresolved", latitude=None, longitude=None, input_id=inp.id)
    value = {"location_text": ex["location_text"], "locality_hint": ex["locality_hint"],
             "resolution_status": geo.status if geo else "unresolved", "applied_to_incident": applied["applied"],
             "apply_reason": applied["reason"], "conflict": applied["conflict"],
             "extraction_confidence": ex["extraction_confidence"]}  # extraction confidence, not geocoding accuracy
    if geo:
        value.update(provider=geo.provider, resolved_at=iso(geo.resolved_at), candidate_count=len(geo.candidates),
                     candidates=geo.candidates if geo.status != "unresolved" else [])
    db.add(Observation(incident_id=incident.id, input_id=inp.id, observation_type="location", source=inp.source_type, value=value,
                       confidence=ex["extraction_confidence"], observed_at=_now(), model_name=(geo.provider if geo else None),
                       is_simulated=is_sim or bool(geo), review_status="unreviewed"))
    location_ok = applied["applied"] or incident.location_status in ("resolved", "operator_confirmed")
    _stage(inp, "location", "succeeded" if location_ok else "needs_review", stamp=location_ok, resolution_status=incident.location_status)
    if not location_ok:
        review.append("location")
    db.commit()
    if applied["applied"]:
        publish_resolved(incident, correlation_id)

    # 4. classification proposal (reviewable; never sets incident.scenario)
    if ex["incident_type_candidate"]:
        events.publish_event(INCIDENT_CLASSIFICATION_PROPOSED, incident.id,
                             {"proposed_scenario": ex["incident_type_candidate"], "confidence": ex["extraction_confidence"]}, correlation_id)
        _stage(inp, "classification", "succeeded", proposed_scenario=ex["incident_type_candidate"])
    else:
        _stage(inp, "classification", "needs_review")
        review.append("classification")
    db.commit()

    # 5. density from the associated feed (skipped when none is associated)
    feed = resolve_feed(db, incident, prov.get("video_feed_id"), settings)
    if inp.source_type == "public_info":
        feed = None  # tips are context only; density runs from the primary report
    if feed is None:
        _stage(inp, "density", "skipped", reason="no_associated_feed")
    else:
        out = analyze_feed(db, incident, feed, feed.source_type, correlation_id)
        if out["state"] == "AVAILABLE":
            _stage(inp, "density", "succeeded")
        else:
            _stage(inp, "density", "failed", reason=out["state"])
            failed.append("density")
    # final status
    inp.processing_status = "needs_review" if (failed or review) else "succeeded"
    _settle(incident)
    write_audit(db, action="input.pipeline", result="success" if not failed else "failure", actor=None, target_type="input",
                target_id=inp.id, incident_id=incident.id, correlation_id=correlation_id,
                metadata={"processing_status": inp.processing_status, "failed_stages": ",".join(failed), "needs_review": ",".join(review)})
    db.commit()
    events.publish_event(events.INCIDENT_UPDATED, incident.id, {"status": incident.status, "processing_status": inp.processing_status}, correlation_id)


def origin_input(db: Session, incident_id: str) -> Input | None:
    for inp in db.scalars(select(Input).where(Input.incident_id == incident_id).order_by(Input.received_at)):
        if "stages" in (inp.provenance or {}) and inp.source_type in SOURCE_PRIORITY and inp.source_type != "drone_feed":
            return inp
    return None


def record_dispatch_created(db: Session, incident_id: str, when: datetime) -> None:
    inp = origin_input(db, incident_id)
    if inp is None:
        return
    prov = dict(inp.provenance)
    stages = dict(prov["stages"])
    stages.setdefault("dispatch_created", iso(when))
    prov["stages"] = stages
    inp.provenance = prov


def _dur(stages: dict, key: str) -> float | None:
    a, b = stages.get("input_accepted"), stages.get(key)
    if not a or not b:
        return None
    return round((datetime.fromisoformat(b.replace("Z", "+00:00")) - datetime.fromisoformat(a.replace("Z", "+00:00"))).total_seconds(), 3)


def metrics_for(db: Session, incident_id: str) -> dict:
    items, failed = [], []
    for inp in db.scalars(select(Input).where(Input.incident_id == incident_id).order_by(Input.received_at)):
        prov = inp.provenance or {}
        if "stages" not in prov:
            continue
        stages, states = prov["stages"], prov.get("stage_status", {})
        bad = sorted(k for k, v in states.items() if v.get("status") == "failed")
        failed.extend(f"{k}" for k in bad)
        items.append({
            "input_id": inp.id, "source_type": inp.source_type, "processing_status": inp.processing_status,
            "stages": stages, "stage_status": states, "failed_stages": bad,
            "durations_s": {"transcript_extraction": _dur(stages, "extraction_done"), "location_resolved": _dur(stages, "location_done"),
                            "density": _dur(stages, "density_done"), "dispatch_created": _dur(stages, "dispatch_created"),
                            "total_input_to_dispatch": _dur(stages, "dispatch_created")},
        })
    origin = items[0] if items else None
    return {"incident_id": incident_id, "inputs": items, "failed_stages": sorted(set(failed)),
            "total_input_to_dispatch_s": origin["durations_s"]["total_input_to_dispatch"] if origin else None}
