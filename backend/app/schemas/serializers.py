from app.core.permissions import permissions_for
from app.infrastructure.database import models as m
from app.schemas.common import iso


def user_out(u: m.User) -> dict:
    return {
        "id": u.id,
        "username": u.external_subject,
        "display_name": u.display_name,
        "role": u.role,
        "permissions": sorted(permissions_for(u)),
    }


def incident_out(i: m.Incident) -> dict:
    # An unresolved/ambiguous place is never shown as a precise pin.
    has_pin = i.location_status in ("resolved", "operator_confirmed") and i.latitude is not None
    return {
        "id": i.id,
        "status": i.status,
        "scenario": i.scenario,
        "reported_location": i.reported_location_text,
        "location": {
            "latitude": i.latitude if has_pin else None,
            "longitude": i.longitude if has_pin else None,
            "resolution_status": i.location_status,
            "source": i.location_source,
        },
        "geometry": {"type": "Point", "coordinates": [i.longitude, i.latitude]} if has_pin else None,  # GeoJSON [lon, lat]
        "h3_cell": i.h3_cell if has_pin else None,
        "created_by": i.created_by,
        "created_at": iso(i.created_at),
        "updated_at": iso(i.updated_at),
    }


def observation_out(o: m.Observation) -> dict:
    return {
        "id": o.id,
        "incident_id": o.incident_id,
        "input_id": o.input_id,
        "observation_type": o.observation_type,
        "value": o.value,
        "source": o.source,
        "confidence": o.confidence,
        "observed_at": iso(o.observed_at),
        "model_name": o.model_name,
        "is_simulated": o.is_simulated,
        "review_status": o.review_status,
    }


def dispatch_out(d: m.Dispatch) -> dict:
    return {
        "dispatch_id": d.id,
        "incident_id": d.incident_id,
        "status": d.status,
        "mode": d.mode,
        "is_simulated": d.mode == "simulation",
        "model_name": "drone-flight-engine-v1",
        "target": {"latitude": d.target_latitude, "longitude": d.target_longitude},
        "requested_by": d.requested_by,
        "operator_confirmed_at": iso(d.operator_confirmed_at),
        "created_at": iso(d.created_at),
        "started_at": iso(d.started_at),
        "completed_at": iso(d.completed_at),
        "failure_reason": d.failure_reason,
    }


def audit_out(a: m.AuditEvent) -> dict:
    return {
        "id": a.id,
        "actor_user_id": a.actor_user_id,
        "incident_id": a.incident_id,
        "action": a.action,
        "target_type": a.target_type,
        "target_id": a.target_id,
        "result": a.result,
        "reason": a.reason,
        "correlation_id": a.correlation_id,
        "metadata": a.event_metadata,
        "created_at": iso(a.created_at),
    }


def approval_out(a: m.Approval) -> dict:
    return {
        "approval_id": a.id,
        "incident_id": a.incident_id,
        "action_type": a.action_type,
        "status": a.status,
        "requested_by": a.requested_by,
        "decided_by": a.decided_by,
        "reason": a.reason,
        "created_at": iso(a.created_at),
        "decided_at": iso(a.decided_at),
        "expires_at": iso(a.expires_at),
    }


def telemetry_out(t: m.TelemetryPoint) -> dict:
    return {
        "id": t.id,
        "dispatch_id": t.dispatch_id,
        "status": t.status,
        "latitude": t.latitude,
        "longitude": t.longitude,
        "geometry": {"type": "Point", "coordinates": [t.longitude, t.latitude]},  # GeoJSON [lon, lat]
        "altitude_m": t.altitude_m,
        "speed_mps": t.speed_mps,
        "heading_deg": t.heading_deg,
        "position_m": {"east": t.east_m, "north": t.north_m, "up": t.altitude_m},  # local frame, origin at the launch point
        "climb_rate_mps": t.climb_rate_mps,
        "camera_pitch_deg": t.camera_pitch_deg,
        "flight_time_s": t.flight_time_s,
        "recorded_at": iso(t.recorded_at),
        "is_simulated": t.is_simulated,
        "model_name": "drone-flight-engine-v1",
    }
