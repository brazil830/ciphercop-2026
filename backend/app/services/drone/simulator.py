"""Drone mission run by the 3D flight engine (flight.py). The telemetry is computed from the vehicle dynamics and the
on-station camera frames are rendered from the computed poses (camera.py) and analysed by YOLO. No aircraft is
involved, so everything written here stays labelled is_simulated=true."""
import logging
import math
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
from app.services.drone.camera import SceneRenderer, SceneUnavailable, write_feed
from app.services.drone.flight import FlightLog, Limits, MissionRefused, Sample, fly
from app.services.geospatial import valid_wgs84
logger = logging.getLogger("app.drone.sim")
MODEL_NAME = "drone-flight-engine-v1"


def to_local(home: tuple[float, float], lat: float, lon: float) -> tuple[float, float]:
    """(east, north) metres of a WGS84 point relative to home (equirectangular, accurate over tens of km)."""
    return ((lon - home[1]) * 111320.0 * math.cos(math.radians(home[0])), (lat - home[0]) * 111320.0)


def to_geo(home: tuple[float, float], east: float, north: float) -> tuple[float, float]:
    return home[0] + north / 111320.0, home[1] + east / (111320.0 * math.cos(math.radians(home[0])))


def _point(home: tuple[float, float], s: Sample) -> dict:
    lat, lon = to_geo(home, s.x, s.y)
    return {"latitude": round(lat, 7), "longitude": round(lon, 7), "altitude_m": round(s.z, 2), "speed_mps": round(s.ground_speed, 2),
            "heading_deg": round(s.heading, 1), "east_m": round(s.x, 2), "north_m": round(s.y, 2),
            "climb_rate_mps": round(s.climb_rate, 2), "camera_pitch_deg": round(s.camera_pitch, 1), "flight_time_s": s.t}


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


def _pause_for(db: Session, dispatch: Dispatch, seconds: float) -> bool:
    """Wait up to `seconds` in short slices; return False immediately if the mission reached a terminal state."""
    if seconds > 0:
        end = time.monotonic() + seconds
        while time.monotonic() < end:
            time.sleep(min(0.05, max(0.0, end - time.monotonic())))
            db.refresh(dispatch)
            if dispatch.status in DISPATCH_TERMINAL:
                return False
    db.refresh(dispatch)
    return dispatch.status not in DISPATCH_TERMINAL


def _pause(db: Session, dispatch: Dispatch) -> bool:
    """Wait one step; False if the mission was cancelled meanwhile."""
    return _pause_for(db, dispatch, get_settings().drone_sim_step_seconds)


def _attach_aerial_feed(db: Session, dispatch: Dispatch, incident: Incident, log: FlightLog, home: tuple[float, float]) -> None:
    """Render the camera frames of the on-station orbit, record them, and run the normal density analysis on them."""
    settings = get_settings()
    target = to_local(home, dispatch.target_latitude, dispatch.target_longitude)
    prov = {"label": "Software-drone camera feed (rendered from the flight engine pose)", "is_simulated": True, "mission_id": dispatch.id,
            "model_name": MODEL_NAME, "scene_footage": settings.drone_scene_video, "frames_rendered": 0}
    ref = ""
    try:
        renderer = SceneRenderer(Path(settings.samples_dir) / settings.drone_scene_video, target)
        try:
            frames = [renderer.render(s) for s in log.camera]
        finally:
            renderer.close()
        if not frames:
            raise SceneUnavailable("no_camera_frames")
        ref = f"{dispatch.id}.avi"
        write_feed(frames, Path(settings.media_dir) / "drone" / ref)
        prov["frames_rendered"] = len(frames)
    except SceneUnavailable as exc:
        prov["render_error"] = exc.reason  # the feed is recorded with no source, so the UI shows SOURCE_UNAVAILABLE
        ref = ""
    feed = Input(source_type="drone_feed", source_priority=2, incident_id=incident.id, storage_ref=ref, processing_status="queued",
                 provenance=prov)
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
        s = get_settings()
        home = s.drone_home
        try:
            log = fly(to_local(home, dispatch.target_latitude, dispatch.target_longitude), limits=Limits(), cruise_alt=s.drone_cruise_alt_m,
                      station_alt=s.drone_station_alt_m, orbit_r=s.drone_orbit_radius_m, telemetry_period_s=s.drone_telemetry_period_s,
                      max_range_m=s.drone_max_range_m)
        except MissionRefused as exc:
            _transition(db, dispatch, "failed", audit="dispatch.failed", reason=exc.reason)
            return
        incident = db.get(Incident, dispatch.incident_id)
        step_delay = s.drone_sim_step_seconds
        for phase in ("takeoff", "en_route", "on_station", "returning", "completed"):
            if not _transition(db, dispatch, phase, audit={"takeoff": "dispatch.started", "completed": "dispatch.completed"}.get(phase)):
                return  # cancelled
            samples = log.telemetry[phase]
            sample_delay = 0.0
            if step_delay > 0 and phase != "completed" and len(samples) > 0:
                phase_target_s = max(step_delay * 2.5, 2.0)
                sample_delay = min(0.35, phase_target_s / len(samples))
            for sample in samples:
                p = _point(home, sample)
                _write_point(db, dispatch, phase, p)
                db.commit()
                events.publish_event(events.DRONE_TELEMETRY_UPDATED, dispatch.incident_id,
                                     {"dispatch_id": dispatch.id, "status": phase, "is_simulated": True, "latitude": p["latitude"],
                                      "longitude": p["longitude"], "altitude_m": p["altitude_m"], "east_m": p["east_m"],
                                      "north_m": p["north_m"], "heading_deg": p["heading_deg"]})
                if sample_delay > 0 and not _pause_for(db, dispatch, sample_delay):
                    return
            if phase == "on_station":
                _attach_aerial_feed(db, dispatch, incident, log, home)
            if phase != "completed" and step_delay > 0:
                if not _pause_for(db, dispatch, min(0.5, step_delay * 0.4)):
                    return
            elif phase != "completed" and not _pause(db, dispatch):
                return
    except Exception as exc:
        logger.exception("simulation failed", extra={"dispatch_id": dispatch_id})
        db.rollback()
        _fail(dispatch_id, f"simulation_error:{type(exc).__name__}")
    finally:
        db.close()

def telemetry_for(db: Session, dispatch_id: str) -> list[TelemetryPoint]:
    return list(db.scalars(select(TelemetryPoint).where(TelemetryPoint.dispatch_id == dispatch_id).order_by(TelemetryPoint.recorded_at, TelemetryPoint.id)))
