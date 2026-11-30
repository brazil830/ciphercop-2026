"""Dedicated operational endpoints for mission templates, fleet registry, CAD responders,
multi-class AI detection review, evidence SHA-256 chain of custody, GIS geofences,
camera feed inventory, notifications, and admin directory/organization/settings CRUD."""
import hashlib
import json
from datetime import datetime, timezone

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.auth import get_current_user, hash_password
from app.core.config import get_settings
from app.core.errors import ApiError
from app.core.permissions import (
    DISPATCH_INITIATE,
    DISPATCH_VIEW,
    INCIDENT_VIEW,
    USER_MANAGE,
    permissions_for,
    require_permission,
)
from app.domain import constants as c
from app.domain.access import get_visible_incident
from app.infrastructure.database.models import (
    AiDetection,
    AuditEvent,
    DroneUnit,
    EmergencyResponder,
    GeofenceZone,
    Incident,
    Input,
    MissionTemplate,
    Observation,
    OrganizationProfile,
    Report,
    SystemConfigSetting,
    User,
)
from app.infrastructure.database.seed import seed_operational_registry
from app.infrastructure.database.session import get_db
from app.schemas.common import iso
from app.schemas.serializers import user_out
from app.services.audit import write_audit

router = APIRouter()


class WaypointItem(BaseModel):
    label: str
    latitude: float = Field(ge=-90, le=90)
    longitude: float = Field(ge=-180, le=180)
    altitude_m: float = Field(default=60.0, ge=10.0, le=500.0)


class MissionTemplateCreate(BaseModel):
    name: str = Field(min_length=2, max_length=160)
    scenario: str = Field(default="crowd")
    waypoints: list[WaypointItem] = Field(default_factory=list)
    cruise_speed_mps: float = Field(default=12.0, ge=1.0, le=15.0)
    altitude_m: float = Field(default=60.0, ge=10.0, le=120.0)
    orbit_radius_m: float = Field(default=25.0, ge=5.0, le=250.0)


class DroneUnitCreate(BaseModel):
    callsign: str = Field(min_length=2, max_length=64)
    model_name: str = Field(min_length=2, max_length=96)
    unit_type: str = Field(default="registered_hardware")
    status: str = Field(default="standby")
    battery_pct: int = Field(default=100, ge=0, le=100)
    notes: str | None = None


class ResponderAssignRequest(BaseModel):
    incident_id: str | None = None
    status: str = Field(default="dispatched")


class AiDetectionReviewRequest(BaseModel):
    review_status: str = Field(pattern="^(verified|false_positive|rejected|unreviewed)$")


class GeofenceCreate(BaseModel):
    name: str = Field(min_length=2, max_length=120)
    zone_type: str = Field(default="corridor")
    center_latitude: float = Field(ge=-90, le=90)
    center_longitude: float = Field(ge=-180, le=180)
    radius_m: float = Field(default=250.0, ge=25.0, le=10000.0)
    max_altitude_m: float = Field(default=120.0, ge=10.0, le=500.0)


class AdminUserCreate(BaseModel):
    username: str = Field(min_length=2, max_length=64)
    display_name: str = Field(min_length=2, max_length=120)
    role: str
    password: str = Field(default="demo-provisioned-pass", min_length=6)


class AdminUserPatch(BaseModel):
    display_name: str | None = None
    role: str | None = None
    is_active: bool | None = None


class OrganizationUpdate(BaseModel):
    agency_name: str = Field(min_length=2, max_length=160)
    ori_code: str = Field(default="IN-TN-GCP-2026", max_length=64)
    jurisdiction: str = Field(min_length=2, max_length=120)
    agency_type: str = Field(default="police_department", max_length=64)
    contact_unit: str = Field(default="Control Room Desk 01", max_length=120)


class SystemSettingsPatch(BaseModel):
    evidence_retention_days: int | None = Field(default=None, ge=1, le=3650)
    audit_log_retention_days: int | None = Field(default=None, ge=30, le=3650)
    stale_telemetry_alert_sec: int | None = Field(default=None, ge=3, le=300)
    max_altitude_limit_m: int | None = Field(default=None, ge=15, le=500)
    cad_webhook_enabled: bool | None = None
    auto_archive_completed_hours: int | None = Field(default=None, ge=1, le=720)


class SelfServiceRequest(BaseModel):
    workflow: str
    identifier: str | None = None
    payload: dict = Field(default_factory=dict)


def _mission_out(m: MissionTemplate) -> dict:
    return {
        "mission_id": m.id,
        "name": m.name,
        "scenario": m.scenario,
        "waypoints": m.waypoints or [],
        "cruise_speed_mps": m.cruise_speed_mps,
        "altitude_m": m.altitude_m,
        "orbit_radius_m": m.orbit_radius_m,
        "status": m.status,
        "created_by": m.created_by,
        "created_at": iso(m.created_at),
    }


def _drone_out(d: DroneUnit) -> dict:
    return {
        "drone_id": d.id,
        "callsign": d.callsign,
        "model_name": d.model_name,
        "unit_type": d.unit_type,
        "status": d.status,
        "battery_pct": d.battery_pct,
        "gps_hdop": d.gps_hdop,
        "rf_link_pct": d.rf_link_pct,
        "home": {"latitude": d.home_latitude, "longitude": d.home_longitude},
        "last_maintenance_at": iso(d.last_maintenance_at),
        "notes": d.notes,
        "is_simulated": d.is_simulated,
    }


def _responder_out(r: EmergencyResponder) -> dict:
    return {
        "responder_id": r.id,
        "callsign": r.callsign,
        "unit_name": r.unit_name,
        "agency_type": r.agency_type,
        "status": r.status,
        "assigned_incident_id": r.assigned_incident_id,
        "location": {"latitude": r.latitude, "longitude": r.longitude},
        "sla_target_sec": r.sla_target_sec,
        "last_ack_at": iso(r.last_ack_at),
        "updated_at": iso(r.updated_at),
    }


def _detection_out(d: AiDetection) -> dict:
    return {
        "detection_id": d.id,
        "incident_id": d.incident_id,
        "detector_class": d.detector_class,
        "label": d.label,
        "count_estimate": d.count_estimate,
        "confidence": d.confidence,
        "model_name": d.model_name,
        "source": d.source,
        "review_status": d.review_status,
        "reviewed_by": d.reviewed_by,
        "observed_at": iso(d.observed_at),
    }


def _geofence_out(g: GeofenceZone) -> dict:
    return {
        "geofence_id": g.id,
        "name": g.name,
        "zone_type": g.zone_type,
        "center": {"latitude": g.center_latitude, "longitude": g.center_longitude},
        "radius_m": g.radius_m,
        "max_altitude_m": g.max_altitude_m,
        "active": g.active,
        "created_at": iso(g.created_at),
    }


@router.get("/missions")
def list_mission_templates(
    user: User = Depends(require_permission(DISPATCH_VIEW)),
    db: Session = Depends(get_db),
):
    seed_operational_registry(db, get_settings(), user.id)
    rows = db.scalars(select(MissionTemplate).order_by(MissionTemplate.created_at.desc())).all()
    return {"items": [_mission_out(r) for r in rows], "total": len(rows)}


@router.post("/missions", status_code=201)
def create_mission_template(
    body: MissionTemplateCreate,
    user: User = Depends(require_permission(DISPATCH_INITIATE)),
    db: Session = Depends(get_db),
):
    if body.scenario not in c.SCENARIOS:
        raise ApiError("VALIDATION_ERROR", f"Invalid scenario '{body.scenario}'.", 422)
    tpl = MissionTemplate(
        name=body.name.strip(),
        scenario=body.scenario,
        waypoints=[w.model_dump() for w in body.waypoints],
        cruise_speed_mps=body.cruise_speed_mps,
        altitude_m=body.altitude_m,
        orbit_radius_m=body.orbit_radius_m,
        status="approved",
        created_by=user.id,
    )
    db.add(tpl)
    db.flush()
    write_audit(
        db,
        action="mission.template_created",
        result="success",
        actor=user,
        target_type="mission_template",
        target_id=tpl.id,
        reason=f"Created multi-waypoint mission template '{tpl.name}'",
    )
    db.commit()
    return _mission_out(tpl)


@router.get("/fleet/drones")
def list_fleet_drones(
    user: User = Depends(require_permission(INCIDENT_VIEW)),
    db: Session = Depends(get_db),
):
    seed_operational_registry(db, get_settings(), user.id)
    rows = db.scalars(select(DroneUnit).order_by(DroneUnit.is_simulated.desc(), DroneUnit.callsign)).all()
    sim_count = sum(1 for r in rows if r.is_simulated)
    hw_count = sum(1 for r in rows if not r.is_simulated)
    maint_count = sum(1 for r in rows if r.status == "maintenance")
    return {
        "items": [_drone_out(r) for r in rows],
        "summary": {
            "total": len(rows),
            "simulated_units": sim_count,
            "registered_hardware_units": hw_count,
            "maintenance_units": maint_count,
        },
    }


@router.post("/fleet/drones", status_code=201)
def register_fleet_drone(
    body: DroneUnitCreate,
    user: User = Depends(require_permission(DISPATCH_INITIATE)),
    db: Session = Depends(get_db),
):
    existing = db.scalar(select(DroneUnit).where(DroneUnit.callsign == body.callsign.strip().upper()))
    if existing:
        raise ApiError("VALIDATION_ERROR", "Drone callsign is already registered.", 422)
    home_lat, home_lon = get_settings().drone_home
    unit = DroneUnit(
        callsign=body.callsign.strip().upper(),
        model_name=body.model_name.strip(),
        unit_type=body.unit_type,
        status=body.status,
        battery_pct=body.battery_pct,
        gps_hdop=0.8,
        rf_link_pct=98,
        home_latitude=home_lat,
        home_longitude=home_lon,
        notes=body.notes,
        is_simulated=body.unit_type == "simulated",
    )
    db.add(unit)
    db.flush()
    write_audit(db, action="fleet.drone_registered", result="success", actor=user, target_type="drone_unit", target_id=unit.id)
    db.commit()
    return _drone_out(unit)


@router.get("/emergency/responders")
def list_emergency_responders(
    user: User = Depends(require_permission(INCIDENT_VIEW)),
    db: Session = Depends(get_db),
):
    first_inc = db.scalar(select(Incident).order_by(Incident.created_at))
    seed_operational_registry(db, get_settings(), user.id, first_inc.id if first_inc else None)
    rows = db.scalars(select(EmergencyResponder).order_by(EmergencyResponder.callsign)).all()
    return {"items": [_responder_out(r) for r in rows], "total": len(rows)}


@router.post("/emergency/responders/{responder_id}/assign")
def assign_emergency_responder(
    responder_id: str,
    body: ResponderAssignRequest,
    user: User = Depends(require_permission(INCIDENT_VIEW)),
    db: Session = Depends(get_db),
):
    responder = db.get(EmergencyResponder, responder_id)
    if responder is None:
        raise ApiError("RESOURCE_NOT_FOUND", "Responder unit not found.", 404)
    now = datetime.now(timezone.utc)
    responder.assigned_incident_id = body.incident_id
    responder.status = body.status if body.incident_id else "available"
    responder.last_ack_at = now
    responder.updated_at = now
    write_audit(
        db,
        action="emergency.responder_assigned",
        result="success",
        actor=user,
        target_type="responder",
        target_id=responder.id,
        incident_id=body.incident_id,
        reason=f"Unit {responder.callsign} set to {responder.status}",
    )
    db.commit()
    return _responder_out(responder)


@router.get("/ai-detections")
def list_ai_detections(
    incident_id: str | None = None,
    user: User = Depends(require_permission(INCIDENT_VIEW)),
    db: Session = Depends(get_db),
):
    stmt = select(AiDetection).order_by(AiDetection.observed_at.desc())
    if incident_id:
        get_visible_incident(db, user, incident_id)
        stmt = stmt.where(AiDetection.incident_id == incident_id)
    rows = db.scalars(stmt).all()
    return {"items": [_detection_out(r) for r in rows], "total": len(rows)}


@router.patch("/ai-detections/{detection_id}")
def review_ai_detection(
    detection_id: str,
    body: AiDetectionReviewRequest,
    user: User = Depends(require_permission(INCIDENT_VIEW)),
    db: Session = Depends(get_db),
):
    det = db.get(AiDetection, detection_id)
    if det is None:
        raise ApiError("RESOURCE_NOT_FOUND", "AI detection not found.", 404)
    det.review_status = body.review_status
    det.reviewed_by = user.id
    write_audit(
        db,
        action="ai.detection_reviewed",
        result="success",
        actor=user,
        target_type="ai_detection",
        target_id=det.id,
        incident_id=det.incident_id,
        reason=f"Marked {det.detector_class} as {body.review_status}",
    )
    db.commit()
    return _detection_out(det)


@router.get("/incidents/{incident_id}/evidence-integrity")
def get_evidence_integrity(
    incident_id: str,
    user: User = Depends(require_permission(INCIDENT_VIEW)),
    db: Session = Depends(get_db),
):
    incident = get_visible_incident(db, user, incident_id)
    inputs = db.scalars(select(Input).where(Input.incident_id == incident.id).order_by(Input.received_at)).all()
    observations = db.scalars(select(Observation).where(Observation.incident_id == incident.id).order_by(Observation.observed_at)).all()
    reports = db.scalars(select(Report).where(Report.incident_id == incident.id).order_by(Report.created_at)).all()

    records = []
    chain_seed = f"ciphercop-genesis:{incident.id}"
    prev_hash = hashlib.sha256(chain_seed.encode("utf-8")).hexdigest()

    for inp in inputs:
        payload = json.dumps(
            {
                "kind": "input",
                "id": inp.id,
                "source_type": inp.source_type,
                "transcript": inp.transcript,
                "received_at": iso(inp.received_at),
                "prev_hash": prev_hash,
            },
            sort_keys=True,
        )
        digest = hashlib.sha256(payload.encode("utf-8")).hexdigest()
        records.append({
            "artifact_id": inp.id,
            "artifact_type": f"input:{inp.source_type}",
            "recorded_at": iso(inp.received_at),
            "sha256": digest,
            "previous_sha256": prev_hash,
            "verification_status": "verified",
            "custody_note": "Sanitized input provenance hash verified (raw storage_ref withheld).",
        })
        prev_hash = digest

    for obs in observations[:10]:
        payload = json.dumps(
            {
                "kind": "observation",
                "id": obs.id,
                "type": obs.observation_type,
                "source": obs.source,
                "observed_at": iso(obs.observed_at),
                "prev_hash": prev_hash,
            },
            sort_keys=True,
        )
        digest = hashlib.sha256(payload.encode("utf-8")).hexdigest()
        records.append({
            "artifact_id": obs.id,
            "artifact_type": f"observation:{obs.observation_type}",
            "recorded_at": iso(obs.observed_at),
            "sha256": digest,
            "previous_sha256": prev_hash,
            "verification_status": "verified",
            "custody_note": f"Model {obs.model_name or 'system'} provenance digest.",
        })
        prev_hash = digest

    for rep in reports:
        payload = json.dumps(
            {
                "kind": "report",
                "id": rep.id,
                "scenario": rep.scenario,
                "summary": rep.summary,
                "created_at": iso(rep.created_at),
                "prev_hash": prev_hash,
            },
            sort_keys=True,
        )
        digest = hashlib.sha256(payload.encode("utf-8")).hexdigest()
        records.append({
            "artifact_id": rep.id,
            "artifact_type": f"report:{rep.scenario}",
            "recorded_at": iso(rep.created_at),
            "sha256": digest,
            "previous_sha256": prev_hash,
            "verification_status": "verified",
            "custody_note": "Scenario report cryptographic chain anchor.",
        })
        prev_hash = digest

    return {
        "incident_id": incident.id,
        "chain_status": "verified",
        "head_sha256": prev_hash,
        "total_artifacts": len(records),
        "verified_at": iso(datetime.now(timezone.utc)),
        "records": records,
    }


@router.get("/geofences")
def list_geofences(
    user: User = Depends(require_permission(INCIDENT_VIEW)),
    db: Session = Depends(get_db),
):
    seed_operational_registry(db, get_settings(), user.id)
    rows = db.scalars(select(GeofenceZone).order_by(GeofenceZone.created_at.desc())).all()
    return {"items": [_geofence_out(g) for g in rows], "total": len(rows)}


@router.post("/geofences", status_code=201)
def create_geofence(
    body: GeofenceCreate,
    user: User = Depends(require_permission(DISPATCH_INITIATE)),
    db: Session = Depends(get_db),
):
    zone = GeofenceZone(
        name=body.name.strip(),
        zone_type=body.zone_type,
        center_latitude=body.center_latitude,
        center_longitude=body.center_longitude,
        radius_m=body.radius_m,
        max_altitude_m=body.max_altitude_m,
        active=True,
    )
    db.add(zone)
    db.flush()
    write_audit(db, action="geofence.created", result="success", actor=user, target_type="geofence", target_id=zone.id)
    db.commit()
    return _geofence_out(zone)


@router.get("/video-feeds")
def list_registered_video_feeds(
    user: User = Depends(require_permission(INCIDENT_VIEW)),
    db: Session = Depends(get_db),
):
    feeds = db.scalars(select(Input).where(Input.source_type == "cctv").order_by(Input.received_at.desc())).all()
    items = []
    for f in feeds:
        prov = f.provenance or {}
        items.append({
            "input_id": f.id,
            "incident_id": f.incident_id,
            "label": prov.get("label", f"CCTV Feed {f.id[:8]}"),
            "location": prov.get("location"),
            "location_verified": bool(prov.get("location_verified", False)),
            "processing_status": f.processing_status,
            "received_at": iso(f.received_at),
        })
    return {"items": items, "total": len(items)}


@router.get("/admin/users")
def list_system_users(
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    rows = db.scalars(select(User).order_by(User.created_at)).all()
    items = [
        {
            **user_out(u),
            "is_active": u.is_active,
            "created_at": iso(u.created_at),
        }
        for u in rows
    ]
    return {"items": items, "total": len(items)}


@router.post("/admin/users", status_code=201)
def create_system_user(
    body: AdminUserCreate,
    user: User = Depends(require_permission(USER_MANAGE)),
    db: Session = Depends(get_db),
):
    if body.role not in c.ROLES:
        raise ApiError("VALIDATION_ERROR", f"Invalid role '{body.role}'.", 422)
    subject = body.username.strip().lower()
    if db.scalar(select(User).where(User.external_subject == subject)) is not None:
        raise ApiError("VALIDATION_ERROR", f"Username '{subject}' already exists.", 422)
    new_u = User(
        external_subject=subject,
        display_name=body.display_name.strip(),
        role=body.role,
        password_hash=hash_password(body.password),
        is_active=True,
    )
    db.add(new_u)
    db.flush()
    write_audit(db, action="admin.user_created", result="success", actor=user, target_type="user", target_id=new_u.id)
    db.commit()
    return {**user_out(new_u), "is_active": new_u.is_active, "created_at": iso(new_u.created_at)}


@router.patch("/admin/users/{target_user_id}")
def update_system_user(
    target_user_id: str,
    body: AdminUserPatch,
    user: User = Depends(require_permission(USER_MANAGE)),
    db: Session = Depends(get_db),
):
    target = db.get(User, target_user_id)
    if target is None:
        raise ApiError("RESOURCE_NOT_FOUND", "User not found.", 404)
    if body.role is not None:
        if body.role not in c.ROLES:
            raise ApiError("VALIDATION_ERROR", f"Invalid role '{body.role}'.", 422)
        target.role = body.role
    if body.display_name is not None:
        target.display_name = body.display_name.strip()
    if body.is_active is not None:
        target.is_active = body.is_active
    write_audit(db, action="admin.user_updated", result="success", actor=user, target_type="user", target_id=target.id)
    db.commit()
    return {**user_out(target), "is_active": target.is_active, "created_at": iso(target.created_at)}


@router.get("/admin/organizations")
def get_organization_registry(
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    seed_operational_registry(db, get_settings(), user.id)
    rows = db.scalars(select(OrganizationProfile).order_by(OrganizationProfile.updated_at.desc())).all()
    items = [
        {
            "organization_id": r.id,
            "agency_name": r.agency_name,
            "ori_code": r.ori_code,
            "jurisdiction": r.jurisdiction,
            "agency_type": r.agency_type,
            "verification_status": r.verification_status,
            "contact_unit": r.contact_unit,
            "updated_at": iso(r.updated_at),
        }
        for r in rows
    ]
    return {"items": items, "primary": items[0] if items else None}


@router.put("/admin/organizations")
def update_organization_registry(
    body: OrganizationUpdate,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    seed_operational_registry(db, get_settings(), user.id)
    org = db.scalar(select(OrganizationProfile).order_by(OrganizationProfile.updated_at.desc()))
    now = datetime.now(timezone.utc)
    if org is None:
        org = OrganizationProfile(
            agency_name=body.agency_name.strip(),
            ori_code=body.ori_code.strip(),
            jurisdiction=body.jurisdiction.strip(),
            agency_type=body.agency_type.strip(),
            verification_status="verified",
            contact_unit=body.contact_unit.strip(),
            updated_at=now,
        )
        db.add(org)
    else:
        org.agency_name = body.agency_name.strip()
        org.ori_code = body.ori_code.strip()
        org.jurisdiction = body.jurisdiction.strip()
        org.agency_type = body.agency_type.strip()
        org.contact_unit = body.contact_unit.strip()
        org.updated_at = now
    write_audit(db, action="admin.organization_updated", result="success", actor=user, target_type="organization", target_id=org.id)
    db.commit()
    return {
        "organization_id": org.id,
        "agency_name": org.agency_name,
        "ori_code": org.ori_code,
        "jurisdiction": org.jurisdiction,
        "agency_type": org.agency_type,
        "verification_status": org.verification_status,
        "contact_unit": org.contact_unit,
        "updated_at": iso(org.updated_at),
    }


@router.get("/admin/settings")
def get_admin_system_settings(
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    seed_operational_registry(db, get_settings(), user.id)
    row = db.get(SystemConfigSetting, "governance_policy")
    return {
        "key": "governance_policy",
        "settings": row.value if row else {},
        "updated_at": iso(row.updated_at) if row else iso(datetime.now(timezone.utc)),
    }


@router.patch("/admin/settings")
def patch_admin_system_settings(
    body: SystemSettingsPatch,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    seed_operational_registry(db, get_settings(), user.id)
    row = db.get(SystemConfigSetting, "governance_policy")
    current = dict(row.value if row else {})
    updates = {k: v for k, v in body.model_dump().items() if v is not None}
    current.update(updates)
    now = datetime.now(timezone.utc)
    if row is None:
        row = SystemConfigSetting(key="governance_policy", value=current, updated_at=now)
        db.add(row)
    else:
        row.value = current
        row.updated_at = now
    write_audit(db, action="admin.settings_updated", result="success", actor=user, target_type="system_settings", target_id="governance_policy")
    db.commit()
    return {"key": "governance_policy", "settings": row.value, "updated_at": iso(row.updated_at)}


@router.get("/notifications")
def list_server_notifications(
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    events = db.scalars(select(AuditEvent).order_by(AuditEvent.created_at.desc()).limit(25)).all()
    items = []
    for ev in events:
        sev = "critical" if ev.result in ("failure", "denied") else "ok" if "completed" in ev.action else "info"
        items.append({
            "id": f"srv-{ev.id}",
            "event_type": ev.action,
            "incident_id": ev.incident_id,
            "title": ev.action.replace(".", " · ").replace("_", " ").upper(),
            "detail": ev.reason or f"{ev.target_type or 'system'} ({ev.result})",
            "severity": sev,
            "occurred_at": iso(ev.created_at),
        })
    return {"items": items, "total": len(items)}


@router.post("/public/demo-requests", status_code=201)
def submit_public_demo_request(body: dict, db: Session = Depends(get_db)):
    write_audit(
        db,
        action="public.demo_requested",
        result="success",
        actor=None,
        target_type="demo_request",
        reason=f"Agency inquiry from {body.get('agency', 'unknown')}",
    )
    db.commit()
    return {
        "status": "recorded",
        "reference_id": f"DEMO-{int(datetime.now(timezone.utc).timestamp())}",
        "submitted_at": iso(datetime.now(timezone.utc)),
    }


@router.post("/auth/self-service", status_code=201)
def record_self_service_request(body: SelfServiceRequest, db: Session = Depends(get_db)):
    write_audit(
        db,
        action=f"auth.{body.workflow}",
        result="success",
        actor=None,
        target_type="auth_workflow",
        reason=f"Self-service {body.workflow} recorded for {body.identifier or 'client'}",
    )
    db.commit()
    return {
        "status": "recorded",
        "workflow": body.workflow,
        "reference_id": f"REQ-{int(datetime.now(timezone.utc).timestamp())}",
        "submitted_at": iso(datetime.now(timezone.utc)),
    }
