"""Drone mission SIMULATION. Everything it writes is labelled is_simulated=true; no aircraft is involved.

The route is seeded from the target coordinates so a demo is reproducible."""
import logging
import math
import random
import time
from datetime import datetime, timezone
from pathlib import Path

from sqlalchemy import select, update
from sqlalchemy.orm import Session

from app.core import events
from app.core.config import get_settings
from app.domain.constants import DISPATCH_TERMINAL
from app.infrastructure.database.models import Dispatch, Incident, Input, TelemetryPoint
from app.infrastructure.database.session import new_session
from app.services.audit import write_audit
from app.services.density import analyze_feed
from app.services.geospatial import valid_wgs84

logger = logging.getLogger("app.drone.sim")
MODEL_NAME = "drone-simulator-v1"


def _offset(lat: float, lon: float, bearing: float, dist_m: float) -> tuple[float, float]:
    dlat = dist_m * math.cos(bearing) / 111320.0
    dlon = dist_m * math.sin(bearing) / (111320.0 * max(0.01, math.cos(math.radians(lat))))
    return lat + dlat, lon + dlon


def _bearing_deg(a: tuple[float, float], b: tuple[float, float]) -> float:
    dy, dx = b[0] - a[0], (b[1] - a[1]) * math.cos(math.radians(a[0]))
    return (math.degrees(math.atan2(dx, dy)) + 360) % 360


def build_route(lat: float, lon: float) -> dict[str, list[dict]]:
    """Deterministic waypoints per mission phase."""
    rng = random.Random(f"{lat:.5f},{lon:.5f}")
    start = _offset(lat, lon, rng.uniform(0, 2 * math.pi), rng.uniform(1200, 2000))
    cruise = round(rng.uniform(80, 120), 1)
    target = (lat, lon)

    def lerp(f: float, a, b):
        return a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f

    def pt(p, alt, speed, heading):
        return {"latitude": round(p[0], 6), "longitude": round(p[1], 6), "altitude_m": alt, "speed_mps": speed, "heading_deg": round(heading, 1)}

    out_h, back_h = _bearing_deg(start, target), _bearing_deg(target, start)
    return {
        "takeoff": [pt(start, 30.0, 3.0, out_h)],
        "en_route": [pt(lerp(f, start, target), cruise, 15.0, out_h) for f in (0.25, 0.5, 0.75)],
        "on_station": [pt(_offset(lat, lon, a, 40.0), cruise, 5.0, (math.degrees(a) + 90) % 360) for a in (0.0, math.pi)],
        "returning": [pt(lerp(f, target, start), cruise, 15.0, back_h) for f in (1 / 3, 2 / 3)],
        "completed": [pt(start, 0.0, 0.0, back_h)],
    }


def _write_point(db: Session, dispatch: Dispatch, status: str, p: dict) -> TelemetryPoint:
    tp = TelemetryPoint(dispatch_id=dispatch.id, status=status, recorded_at=datetime.now(timezone.utc), is_simulated=True, **p)
    db.add(tp)
    return tp


def _transition(db: Session, dispatch: Dispatch, status: str, *, audit: str | None = None, reason: str | None = None) -> bool:
    """Atomic move to `status` unless the dispatch already reached a terminal state (e.g. cancelled)."""
    values: dict = {"status": status}
    now = datetime.now(timezone.utc)
    if status == "takeoff":
        values["started_at"] = now
    if status in DISPATCH_TERMINAL:
        values["completed_at"] = now
    if status == "failed":
        values["failure_reason"] = reason
    res = db.execute(update(Dispatch).where(Dispatch.id == dispatch.id, Dispatch.status.notin_(DISPATCH_TERMINAL)).values(**values))
    if res.rowcount == 0:
        db.rollback()
        return False
    if audit:
        write_audit(db, action=audit, result="failure" if status == "failed" else "success", actor=None, target_type="dispatch",
                    target_id=dispatch.id, incident_id=dispatch.incident_id, reason=reason, metadata={"simulated": True, "status": status})
    db.commit()
    db.refresh(dispatch)
    events.publish_event(events.DISPATCH_STATUS_CHANGED, dispatch.incident_id,
                         {"dispatch_id": dispatch.id, "status": status, "is_simulated": True, "failure_reason": reason})
    return True


def _pause(db: Session, dispatch: Dispatch) -> bool:
    """Wait one step; False if the mission was cancelled meanwhile."""
    delay = get_settings().drone_sim_step_seconds
    end = time.monotonic() + delay
    while delay > 0 and time.monotonic() < end:
        time.sleep(min(0.1, max(0.0, end - time.monotonic())))
    db.refresh(dispatch)
    return dispatch.status not in DISPATCH_TERMINAL


def _attach_aerial_feed(db: Session, dispatch: Dispatch, incident: Incident) -> None:
    settings = get_settings()
    name = f"aerial_{incident.scenario or 'crowd'}.avi"
    if not (Path(settings.fixtures_dir) / name).is_file():
        name = "aerial_crowd.avi"
    feed = Input(source_type="drone_feed", source_priority=2, incident_id=incident.id, storage_ref=name, processing_status="queued",
                 provenance={"label": "Simulated aerial feed", "is_simulated": True, "mission_id": dispatch.id, "model_name": MODEL_NAME})
    db.add(feed)
    db.commit()
    analyze_feed(db, incident, feed, "drone_feed", correlation_id=dispatch.id)


def _fail(dispatch_id: str, reason: str) -> None:
    db = new_session()
    try:
        d = db.get(Dispatch, dispatch_id)
        if d is not None:
            _transition(db, d, "failed", audit="dispatch.failed", reason=reason)
    except Exception:
        logger.exception("could not record simulation failure")
    finally:
        db.close()


def run_simulation(dispatch_id: str) -> None:
    db = new_session()
    try:
        dispatch = db.get(Dispatch, dispatch_id)
        if dispatch is None or dispatch.status != "queued":
            return
        if not valid_wgs84(dispatch.target_latitude, dispatch.target_longitude):
            _transition(db, dispatch, "failed", audit="dispatch.failed", reason="invalid_destination")
            return
        route = build_route(dispatch.target_latitude, dispatch.target_longitude)
        incident = db.get(Incident, dispatch.incident_id)
        for phase in ("takeoff", "en_route", "on_station", "returning", "completed"):
            if not _transition(db, dispatch, phase, audit={"takeoff": "dispatch.started", "completed": "dispatch.completed"}.get(phase)):
                return  # cancelled
            for p in route[phase]:
                _write_point(db, dispatch, phase, p)
                db.commit()
                events.publish_event(events.DRONE_TELEMETRY_UPDATED, dispatch.incident_id,
                                     {"dispatch_id": dispatch.id, "status": phase, "is_simulated": True, "latitude": p["latitude"],
                                      "longitude": p["longitude"], "altitude_m": p["altitude_m"]})
            if phase == "on_station":
                _attach_aerial_feed(db, dispatch, incident)
            if phase != "completed" and not _pause(db, dispatch):
                return
    except Exception as exc:
        logger.exception("simulation failed", extra={"dispatch_id": dispatch_id})
        db.rollback()
        _fail(dispatch_id, f"simulation_error:{type(exc).__name__}")
    finally:
        db.close()


def telemetry_for(db: Session, dispatch_id: str) -> list[TelemetryPoint]:
    return list(db.scalars(select(TelemetryPoint).where(TelemetryPoint.dispatch_id == dispatch_id).order_by(TelemetryPoint.recorded_at, TelemetryPoint.id)))
