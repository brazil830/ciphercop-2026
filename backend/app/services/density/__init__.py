"""Density analysis: per-source estimates, the seeded cell-tower simulator and source comparison."""
import logging
import random
from datetime import datetime, timezone

import h3
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core import events
from app.core.config import Settings, get_settings
from app.domain.constants import SOURCE_PRIORITY
from app.infrastructure.database.models import DensityEstimate, Incident, Input, Observation
from app.infrastructure.database.session import new_session
from app.infrastructure.model_adapters.density import ModelUnavailable, density_level, get_density_model
from app.schemas.common import iso
from app.services.geospatial import h3_cell, haversine_m
from app.services.geospatial.locations import verified_camera_location
from app.services.video import FeedUnavailable, sample_frames

logger = logging.getLogger("app.density")
SIM_MODEL = "demo-simulator"
LIMITATIONS = [
    "Density values are estimates, not exact counts, and require field verification.",
    "Estimates depend on camera angle, lighting, occlusion and resolution.",
]


def _has_pin(incident: Incident) -> bool:
    return incident.location_status in ("resolved", "operator_confirmed") and incident.latitude is not None


def resolve_feed(db: Session, incident: Incident, input_id: str | None = None, settings: Settings | None = None) -> Input | None:
    """Explicit feed id, else the feed named by the incident's source report, else the nearest feed with a
    verified camera location within FEED_PROXIMITY_M of the incident pin."""
    settings = settings or get_settings()
    feed = None
    if input_id:
        feed = db.get(Input, input_id)
        return feed if feed is not None and feed.source_type in ("cctv", "drone_feed") else None
    for inp in db.scalars(select(Input).where(Input.incident_id == incident.id).order_by(Input.received_at)):
        fid = (inp.provenance or {}).get("video_feed_id")
        if fid:
            feed = db.get(Input, fid)
            if feed is not None and feed.source_type in ("cctv", "drone_feed"):
                return feed
    if _has_pin(incident):
        best, best_d = None, settings.feed_proximity_m
        for cand in db.scalars(select(Input).where(Input.source_type == "cctv")):
            loc = verified_camera_location(cand.provenance)
            if loc:
                d = haversine_m(incident.latitude, incident.longitude, loc[0], loc[1])
                if d <= best_d:
                    best, best_d = cand, d
        return best
    return None


def _record_source_status(db: Session, incident: Incident, feed: Input, state: str, reason: str | None) -> None:
    prov = dict(feed.provenance or {})
    prov.update(source_state=state, source_state_reason=reason, source_state_at=iso(datetime.now(timezone.utc)))
    feed.provenance = prov
    feed.processing_status = "succeeded" if state == "AVAILABLE" else "failed"
    db.add(Observation(incident_id=incident.id, input_id=feed.id, observation_type="source_status", source=feed.source_type,
                       value={"state": state, "reason": reason, "input_id": feed.id}, confidence=None,
                       observed_at=datetime.now(timezone.utc), review_status="unreviewed"))


def analyze_feed(db: Session, incident: Incident, feed: Input, source_type: str, correlation_id: str | None = None) -> dict:
    """Run density analysis on one feed. Unavailable feed -> SOURCE_UNAVAILABLE state and NO estimate row."""
    settings = get_settings()
    try:
        sampled = sample_frames(feed.storage_ref or "", settings)
    except FeedUnavailable as exc:
        _record_source_status(db, incident, feed, "SOURCE_UNAVAILABLE", exc.reason)
        db.commit()
        return {"state": "SOURCE_UNAVAILABLE", "reason": exc.reason, "estimate": None}
    try:
        result = get_density_model(settings).estimate(sampled.frames)
    except (ModelUnavailable, ValueError) as exc:
        _record_source_status(db, incident, feed, "ANALYSIS_FAILED", str(exc)[:80])
        db.commit()
        return {"state": "ANALYSIS_FAILED", "reason": str(exc)[:80], "estimate": None}

    cell = None
    if _has_pin(incident):
        cell = incident.h3_cell or h3_cell(incident.latitude, incident.longitude)
    else:
        cam = verified_camera_location(feed.provenance)
        if cam:
            cell = h3_cell(cam[0], cam[1])
    est = DensityEstimate(
        incident_id=incident.id, input_id=feed.id, source_type=source_type, people_count_estimate=result.count,
        density_level=result.level, confidence=result.confidence, h3_cell=cell,
        h3_resolution=settings.h3_resolution if cell else None, observed_at=datetime.now(timezone.utc),
        model_name=result.model_name, is_simulated=result.is_simulated)
    db.add(est)
    _record_source_status(db, incident, feed, "AVAILABLE", None)
    db.commit()
    events.publish_event(events.DENSITY_UPDATED, incident.id,
                         {"source": source_type, "density_level": est.density_level, "is_simulated": est.is_simulated}, correlation_id)
    return {"state": "AVAILABLE", "reason": None, "estimate": est}


def simulate_cell_tower(db: Session, incident: Incident, scale: float | None = None, correlation_id: str | None = None) -> DensityEstimate:
    """Seeded, always-simulated cell-tower estimate. When a camera estimate exists it is the demo reference."""
    settings = get_settings()
    rng = random.Random(f"cell-tower:{incident.id}")
    ref = latest_by_source(db, incident.id)
    ref = ref.get("cctv") or ref.get("drone_feed")
    factor = scale if scale is not None else 1 + rng.uniform(-0.12, 0.12)
    if ref is not None and ref.people_count_estimate is not None:
        count, observed = max(0, round(ref.people_count_estimate * factor)), ref.observed_at
    else:
        count, observed = rng.randint(15, 60), datetime.now(timezone.utc)
    cell = (incident.h3_cell or h3_cell(incident.latitude, incident.longitude)) if _has_pin(incident) else None
    est = DensityEstimate(
        incident_id=incident.id, source_type="cell_tower", people_count_estimate=count, density_level=density_level(count, settings),
        confidence=round(rng.uniform(0.5, 0.65), 2), h3_cell=cell, h3_resolution=settings.h3_resolution if cell else None,
        observed_at=observed, model_name=SIM_MODEL, is_simulated=True)
    db.add(est)
    db.commit()
    events.publish_event(events.DENSITY_UPDATED, incident.id, {"source": "cell_tower", "density_level": est.density_level, "is_simulated": True},
                         correlation_id)
    return est


def latest_by_source(db: Session, incident_id: str) -> dict[str, DensityEstimate]:
    rows = db.scalars(select(DensityEstimate).where(DensityEstimate.incident_id == incident_id)
                      .order_by(DensityEstimate.observed_at, DensityEstimate.id)).all()
    return {r.source_type: r for r in rows}


def _preferred(latest: dict[str, DensityEstimate]) -> DensityEstimate | None:
    if not latest:
        return None
    return min(latest.values(), key=lambda e: (SOURCE_PRIORITY.get(e.source_type, 9), -e.observed_at.timestamp()))


def _pair_status(a: DensityEstimate, b: DensityEstimate, settings: Settings) -> str:
    if abs((a.observed_at - b.observed_at).total_seconds()) > settings.density_window_seconds:
        return "not_comparable"
    if not a.h3_cell or not b.h3_cell:
        return "not_comparable"
    try:
        if h3.grid_distance(a.h3_cell, b.h3_cell) > 1:
            return "not_comparable"
    except Exception:
        return "not_comparable"
    ca, cb = a.people_count_estimate, b.people_count_estimate
    if ca is None or cb is None:
        return "not_comparable"
    ratio = abs(ca - cb) / max(ca, cb, 1)
    return "close" if ratio <= settings.comparison_close_ratio else "material_difference"


def compare(latest: dict[str, DensityEstimate], settings: Settings | None = None) -> str | None:
    settings = settings or get_settings()
    if not latest:
        return None
    if len(latest) == 1:
        return "one_source_only"
    primary = _preferred(latest)
    statuses = [_pair_status(primary, e, settings) for e in latest.values() if e is not primary]
    for s in ("material_difference", "not_comparable"):
        if s in statuses:
            return s
    return "close"


def estimate_out(e: DensityEstimate, preferred_id: str | None = None) -> dict:
    return {
        "id": e.id, "source": e.source_type, "people_count_estimate": e.people_count_estimate, "density_level": e.density_level,
        "confidence": e.confidence, "observed_at": iso(e.observed_at), "model_name": e.model_name, "is_simulated": e.is_simulated,
        "h3_cell": e.h3_cell, "input_id": e.input_id, "preferred": e.id == preferred_id,
    }


def density_view(db: Session, incident: Incident) -> dict:
    settings = get_settings()
    rows = db.scalars(select(DensityEstimate).where(DensityEstimate.incident_id == incident.id)
                      .order_by(DensityEstimate.observed_at.desc(), DensityEstimate.id)).all()
    latest = latest_by_source(db, incident.id)
    pref = _preferred(latest)
    statuses = db.scalars(select(Observation).where(Observation.incident_id == incident.id, Observation.observation_type == "source_status")
                          .order_by(Observation.observed_at.desc())).all()
    seen: dict[str, dict] = {}
    for o in statuses:
        seen.setdefault((o.value or {}).get("input_id", o.id), {"input_id": (o.value or {}).get("input_id"), "source": o.source,
                                                                  "state": o.value.get("state"), "reason": o.value.get("reason"),
                                                                  "observed_at": iso(o.observed_at)})
    return {
        "incident_id": incident.id,
        "estimates": [estimate_out(e, pref.id if pref else None) for e in rows],
        "comparison_status": compare(latest, settings),
        "selected_source": pref.source_type if pref else None,
        "source_status": list(seen.values()),
        "limitations": LIMITATIONS,
    }


def run_density_job(incident_id: str, feed_id: str | None, sources: list[str], scale: float | None, correlation_id: str | None) -> None:
    """Background job behind POST /incidents/{id}/analysis/density."""
    db = new_session()
    try:
        incident = db.get(Incident, incident_id)
        if incident is None:
            return
        if "cctv" in sources and feed_id:
            feed = db.get(Input, feed_id)
            if feed is not None:
                analyze_feed(db, incident, feed, feed.source_type, correlation_id)
        if "cell_tower" in sources:
            simulate_cell_tower(db, incident, scale, correlation_id)
    finally:
        db.close()
