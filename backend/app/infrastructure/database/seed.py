import logging
from datetime import datetime, timedelta, timezone

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.auth import hash_password
from app.core.config import Settings
from app.infrastructure.database.models import (
    AiDetection,
    DensityEstimate,
    Dispatch,
    DroneUnit,
    EmergencyResponder,
    GeofenceZone,
    Incident,
    Input,
    MissionTemplate,
    Observation,
    OrganizationProfile,
    ReportShare,
    SystemConfigSetting,
    TelemetryPoint,
    User,
)
from app.schemas.common import iso
from app.services.audit import write_audit
from app.services.drone.flight import Limits, fly
from app.services.drone.simulator import _point, to_local
from app.services.geospatial import h3_cell
from app.services.reporting import build_report

logger = logging.getLogger("app.seed")


def seed_demo_users(db: Session, settings: Settings) -> list[str]:
    """Create demo users from env passwords. Only runs when DEMO_MODE is true; skips empty passwords."""
    if not settings.demo_mode:
        return []
    demo = [
        ("operator", "Demo Operator", "operator", settings.demo_operator_password or "operator-demo-pass"),
        ("field_officer", "Demo Field Officer", "field_officer", settings.demo_field_officer_password or "field-demo-pass"),
        ("supervisor", "Demo Supervisor", "supervisor", settings.demo_supervisor_password or "supervisor-demo-pass"),
        ("admin", "Demo Admin", "admin", settings.demo_admin_password or "admin-demo-pass"),
    ]
    created = []
    for subject, name, role, password in demo:
        if not password:
            continue
        if db.scalar(select(User).where(User.external_subject == subject)) is None:
            db.add(User(external_subject=subject, display_name=name, role=role, password_hash=hash_password(password)))
            created.append(subject)
    db.commit()
    if created:
        logger.info("seeded demo users", extra={"users": created})
    return created


def _write_simulated_trajectory(
    db: Session,
    dispatch: Dispatch,
    settings: Settings,
    *,
    up_to_phase: str = "completed",
    base_time: datetime,
) -> int:
    home = settings.drone_home
    target = to_local(home, dispatch.target_latitude, dispatch.target_longitude)
    log = fly(
        target,
        limits=Limits(),
        cruise_alt=settings.drone_cruise_alt_m,
        station_alt=settings.drone_station_alt_m,
        orbit_r=settings.drone_orbit_radius_m,
        telemetry_period_s=settings.drone_telemetry_period_s,
        max_range_m=settings.drone_max_range_m,
    )
    phase_order = ("takeoff", "en_route", "on_station", "returning", "completed")
    count = 0
    all_samples: list[tuple[str, dict]] = []
    for ph in phase_order:
        for sample in log.telemetry.get(ph, []):
            all_samples.append((ph, _point(home, sample)))
        if ph == up_to_phase:
            break

    total = max(1, len(all_samples))
    for idx, (ph, pt) in enumerate(all_samples):
        offset_s = (idx - total + 1) * 1.5
        rec_at = base_time + timedelta(seconds=offset_s)
        db.add(
            TelemetryPoint(
                dispatch_id=dispatch.id,
                status=ph,
                recorded_at=rec_at,
                is_simulated=True,
                **pt,
            )
        )
        count += 1
    return count


def seed_operational_registry(db: Session, settings: Settings, operator_id: str | None = None, active_incident_id: str | None = None) -> None:
    """Ensure fleet drones, mission templates, emergency responders, geofences, org profile, and system settings are seeded."""
    now = datetime.now(timezone.utc)
    home_lat, home_lon = settings.drone_home

    if db.scalar(select(func.count()).select_from(DroneUnit)) == 0:
        db.add_all([
            DroneUnit(
                callsign="SIM-UAS-01",
                model_name="drone-flight-engine-v1",
                unit_type="simulated",
                status="on_station",
                battery_pct=96,
                gps_hdop=0.6,
                rf_link_pct=100,
                home_latitude=home_lat,
                home_longitude=home_lon,
                last_maintenance_at=now - timedelta(days=2),
                notes="3D point-mass software flight simulator unit with YOLOv8n synthetic pose camera.",
                is_simulated=True,
            ),
            DroneUnit(
                callsign="UAS-CHN-01",
                model_name="AetherQuad X4 Patrol",
                unit_type="registered_hardware",
                status="standby",
                battery_pct=98,
                gps_hdop=0.8,
                rf_link_pct=97,
                home_latitude=13.0827,
                home_longitude=80.2707,
                last_maintenance_at=now - timedelta(days=5),
                notes="North Precinct primary tactical quadcopter — pre-flight checklist verified.",
                is_simulated=False,
            ),
            DroneUnit(
                callsign="UAS-CHN-02",
                model_name="VanguardHex H6 Thermal",
                unit_type="registered_hardware",
                status="maintenance",
                battery_pct=84,
                gps_hdop=0.9,
                rf_link_pct=92,
                home_latitude=13.0935,
                home_longitude=80.2915,
                last_maintenance_at=now - timedelta(hours=6),
                notes="Scheduled rotor balance & gimbal calibration at Central Hangar.",
                is_simulated=False,
            ),
        ])

    if db.scalar(select(func.count()).select_from(MissionTemplate)) == 0:
        db.add_all([
            MissionTemplate(
                name="Central Transit Corridor Overwatch",
                scenario="crowd",
                waypoints=[
                    {"label": "Central Bus Stand Gate", "latitude": 13.0827, "longitude": 80.2707, "altitude_m": 60.0},
                    {"label": "Park Station Concourse", "latitude": 13.0805, "longitude": 80.2725, "altitude_m": 55.0},
                    {"label": "Ripon Building Plaza", "latitude": 13.0818, "longitude": 80.2716, "altitude_m": 45.0},
                ],
                cruise_speed_mps=12.5,
                altitude_m=60.0,
                orbit_radius_m=25.0,
                status="approved",
                created_by=operator_id,
                created_at=now - timedelta(hours=4),
            ),
            MissionTemplate(
                name="Chennai Port Perimeter Sweep",
                scenario="crime_scene",
                waypoints=[
                    {"label": "Harbor North Gate", "latitude": 13.0935, "longitude": 80.2915, "altitude_m": 50.0},
                    {"label": "Container Terminal Berth 3", "latitude": 13.0952, "longitude": 80.2938, "altitude_m": 45.0},
                ],
                cruise_speed_mps=10.0,
                altitude_m=50.0,
                orbit_radius_m=30.0,
                status="approved",
                created_by=operator_id,
                created_at=now - timedelta(hours=2),
            ),
            MissionTemplate(
                name="Marina Promenade Traffic & Crowd Grid",
                scenario="protest",
                waypoints=[
                    {"label": "Marina Lighthouse North", "latitude": 13.0450, "longitude": 80.2824, "altitude_m": 65.0},
                    {"label": "Labor Statue Junction", "latitude": 13.0632, "longitude": 80.2838, "altitude_m": 65.0},
                ],
                cruise_speed_mps=14.0,
                altitude_m=65.0,
                orbit_radius_m=35.0,
                status="active",
                created_by=operator_id,
                created_at=now - timedelta(hours=1),
            ),
        ])

    if db.scalar(select(func.count()).select_from(EmergencyResponder)) == 0:
        db.add_all([
            EmergencyResponder(
                callsign="PCR-NORTH-12",
                unit_name="North Precinct Mobile Patrol 12",
                agency_type="police",
                status="dispatched" if active_incident_id else "available",
                assigned_incident_id=active_incident_id,
                latitude=13.0835,
                longitude=80.2712,
                sla_target_sec=180,
                last_ack_at=now - timedelta(minutes=2),
                updated_at=now - timedelta(minutes=2),
            ),
            EmergencyResponder(
                callsign="EMS-MED-04",
                unit_name="Rapid Medical Response Unit 04",
                agency_type="ems",
                status="available",
                assigned_incident_id=None,
                latitude=13.0790,
                longitude=80.2680,
                sla_target_sec=240,
                last_ack_at=now - timedelta(minutes=8),
                updated_at=now - timedelta(minutes=8),
            ),
            EmergencyResponder(
                callsign="TRF-CTRL-07",
                unit_name="Metropolitan Traffic Diversion Unit 07",
                agency_type="traffic_control",
                status="on_scene" if active_incident_id else "available",
                assigned_incident_id=active_incident_id,
                latitude=13.0825,
                longitude=80.2702,
                sla_target_sec=150,
                last_ack_at=now - timedelta(minutes=1),
                updated_at=now - timedelta(minutes=1),
            ),
            EmergencyResponder(
                callsign="FIRE-HAZ-02",
                unit_name="Harbor Fire & Perimeter Safety 02",
                agency_type="fire_rescue",
                status="available",
                assigned_incident_id=None,
                latitude=13.0920,
                longitude=80.2895,
                sla_target_sec=300,
                last_ack_at=now - timedelta(minutes=15),
                updated_at=now - timedelta(minutes=15),
            ),
        ])

    if db.scalar(select(func.count()).select_from(GeofenceZone)) == 0:
        db.add_all([
            GeofenceZone(
                name="Central Transit Aerial Corridor",
                zone_type="corridor",
                center_latitude=13.0827,
                center_longitude=80.2707,
                radius_m=450.0,
                max_altitude_m=120.0,
                active=True,
                created_at=now - timedelta(days=3),
            ),
            GeofenceZone(
                name="Chennai Port Security Zone",
                zone_type="perimeter",
                center_latitude=13.0935,
                center_longitude=80.2915,
                radius_m=300.0,
                max_altitude_m=90.0,
                active=True,
                created_at=now - timedelta(days=2),
            ),
            GeofenceZone(
                name="Secretariat Restricted Buffer",
                zone_type="restricted_airspace",
                center_latitude=13.0796,
                center_longitude=80.2875,
                radius_m=500.0,
                max_altitude_m=60.0,
                active=True,
                created_at=now - timedelta(days=5),
            ),
        ])

    if db.scalar(select(func.count()).select_from(OrganizationProfile)) == 0:
        db.add(
            OrganizationProfile(
                agency_name="Greater Chennai Police — Aerial & Public Safety Command",
                ori_code="IN-TN-GCP-2026",
                jurisdiction="Chennai Metropolitan Area (Central, North & Harbor Sectors)",
                agency_type="police_department",
                verification_status="verified",
                contact_unit="Control Room Desk 01 · Ext 4400",
                updated_at=now,
            )
        )

    if db.scalar(select(func.count()).select_from(SystemConfigSetting)) == 0:
        db.add(
            SystemConfigSetting(
                key="governance_policy",
                value={
                    "evidence_retention_days": 90,
                    "audit_log_retention_days": 365,
                    "stale_telemetry_alert_sec": 10,
                    "max_altitude_limit_m": 120,
                    "cad_webhook_enabled": True,
                    "auto_archive_completed_hours": 48,
                },
                updated_at=now,
            )
        )

    db.commit()


def _refresh_active_telemetry(db: Session) -> None:
    """Keep active seeded dispatches fresh so Live Operations does not show a stale telemetry banner after restart."""
    now = datetime.now(timezone.utc)
    active_dispatches = db.scalars(
        select(Dispatch).where(Dispatch.status.in_(("queued", "takeoff", "en_route", "on_station", "returning")))
    ).all()
    for d in active_dispatches:
        pts = db.scalars(
            select(TelemetryPoint).where(TelemetryPoint.dispatch_id == d.id).order_by(TelemetryPoint.recorded_at)
        ).all()
        total = len(pts)
        for idx, pt in enumerate(pts):
            pt.recorded_at = now - timedelta(seconds=max(0, (total - 1 - idx) * 1.5))
    if active_dispatches:
        db.commit()


def seed_demo_dataset(db: Session, settings: Settings) -> dict:
    """Seed realistic incidents, inputs, observations, density estimates, dispatches, 3D telemetry, reports, and operational entities."""
    if not settings.demo_mode or not getattr(settings, "seed_demo_data", True):
        return {"incidents": 0, "dispatches": 0}

    operator = db.scalar(select(User).where(User.external_subject == "operator"))
    field_officer = db.scalar(select(User).where(User.external_subject == "field_officer"))
    supervisor = db.scalar(select(User).where(User.external_subject == "supervisor"))
    op_id = operator.id if operator else None
    fo_id = field_officer.id if field_officer else None
    sup_id = supervisor.id if supervisor else op_id

    existing_incidents = db.scalar(select(func.count()).select_from(Incident)) or 0
    existing_detections = db.scalar(select(func.count()).select_from(AiDetection)) or 0
    if existing_incidents > 0 and existing_detections > 0:
        _refresh_active_telemetry(db)
        first_inc = db.scalar(select(Incident).order_by(Incident.created_at))
        seed_operational_registry(db, settings, op_id, first_inc.id if first_inc else None)
        return {"incidents": existing_incidents, "dispatches": db.scalar(select(func.count()).select_from(Dispatch)) or 0}

    now = datetime.now(timezone.utc)
    res = settings.h3_resolution

    # --- Incident 1: Crowd Gathering at Central Bus Stand (Active Dispatched Sortie + Completed Sortie) ---
    t1 = now - timedelta(minutes=12)
    inc1 = Incident(
        scenario="crowd",
        status="dispatched",
        reported_location_text="Near Central Bus Stand",
        latitude=13.0827,
        longitude=80.2707,
        h3_cell=h3_cell(13.0827, 80.2707, res),
        location_status="resolved",
        location_source="walkie_talkie",
        location_confirmed_by=op_id,
        location_confirmed_at=t1 + timedelta(seconds=6),
        created_by=op_id,
        created_at=t1,
        updated_at=now - timedelta(seconds=15),
    )
    db.add(inc1)
    db.flush()

    feed1 = Input(
        incident_id=inc1.id,
        source_type="cctv",
        source_priority=2,
        submitted_by=op_id,
        storage_ref="vtest.avi",
        processing_status="succeeded",
        received_at=t1 - timedelta(minutes=2),
        provenance={
            "label": "Central Bus Stand Gate CCTV-01",
            "location": {"latitude": 13.0827, "longitude": 80.2707},
            "location_verified": True,
            "source_state": "AVAILABLE",
            "source_state_at": iso(t1 + timedelta(seconds=5)),
        },
    )
    db.add(feed1)
    db.flush()

    inp1 = Input(
        incident_id=inc1.id,
        source_type="walkie_talkie",
        source_priority=1,
        submitted_by=op_id,
        storage_ref="crowd_report.wav",
        transcript="Control, large crowd gathering near Central Bus Stand terminal entrance, requesting aerial density verification and traffic coordination.",
        processing_status="succeeded",
        received_at=t1,
        provenance={
            "video_feed_id": feed1.id,
            "transcription": {
                "status": "succeeded",
                "model_name": "whisper-base",
                "language": "en",
                "duration_s": 1.38,
                "is_simulated": False,
                "transcribed_at": iso(t1 + timedelta(seconds=1, milliseconds=380)),
            },
            "stages": {
                "input_accepted": iso(t1),
                "transcription_done": iso(t1 + timedelta(seconds=1, milliseconds=380)),
                "extraction_done": iso(t1 + timedelta(seconds=1, milliseconds=850)),
                "location_done": iso(t1 + timedelta(seconds=2, milliseconds=240)),
                "classification_done": iso(t1 + timedelta(seconds=2, milliseconds=500)),
                "density_done": iso(t1 + timedelta(seconds=4, milliseconds=620)),
                "dispatch_created": iso(t1 + timedelta(seconds=11, milliseconds=400)),
            },
            "stage_status": {
                "transcription": {"status": "succeeded"},
                "extraction": {"status": "succeeded"},
                "location": {"status": "succeeded", "resolution_status": "resolved"},
                "classification": {"status": "succeeded", "proposed_scenario": "crowd"},
                "density": {"status": "succeeded"},
            },
        },
    )
    drone_feed1 = Input(
        incident_id=inc1.id,
        source_type="drone_feed",
        source_priority=2,
        submitted_by=op_id,
        storage_ref="vtest.avi",
        processing_status="succeeded",
        received_at=now - timedelta(minutes=1),
        provenance={
            "label": "Software-drone camera feed (rendered from the flight engine pose)",
            "is_simulated": True,
            "model_name": "drone-flight-engine-v1",
            "frames_rendered": 14,
            "source_state": "AVAILABLE",
        },
    )
    db.add_all([inp1, drone_feed1])
    db.flush()
    inc1.location_source_input_id = inp1.id

    db.add_all([
        Observation(
            incident_id=inc1.id,
            input_id=inp1.id,
            observation_type="classification",
            source="walkie_talkie",
            value={
                "incident_type_candidate": "crowd",
                "proposed_scenario": "crowd",
                "location_text": "Near Central Bus Stand",
                "extraction_confidence": 0.94,
                "needs_operator_review": False,
            },
            confidence=0.94,
            observed_at=t1 + timedelta(seconds=2),
            model_name="whisper-base + rule-extractor",
            is_simulated=False,
            review_status="accepted",
            reviewed_by=op_id,
            reviewed_at=t1 + timedelta(seconds=8),
        ),
        Observation(
            incident_id=inc1.id,
            input_id=inp1.id,
            observation_type="location",
            source="walkie_talkie",
            value={
                "location_text": "Near Central Bus Stand",
                "resolution_status": "resolved",
                "applied_to_incident": True,
                "provider": "fixture-gazetteer",
                "candidate_count": 1,
                "candidates": [{"name": "Near Central Bus Stand", "latitude": 13.0827, "longitude": 80.2707}],
            },
            confidence=0.96,
            observed_at=t1 + timedelta(seconds=2),
            model_name="fixture-gazetteer",
            is_simulated=False,
            review_status="accepted",
            reviewed_by=op_id,
            reviewed_at=t1 + timedelta(seconds=8),
        ),
        Observation(
            incident_id=inc1.id,
            input_id=feed1.id,
            observation_type="source_status",
            source="cctv",
            value={"state": "AVAILABLE", "reason": None, "input_id": feed1.id},
            observed_at=t1 + timedelta(seconds=5),
            model_name="yolov8n",
            is_simulated=False,
            review_status="accepted",
        ),
        Observation(
            incident_id=inc1.id,
            input_id=drone_feed1.id,
            observation_type="source_status",
            source="drone_feed",
            value={"state": "AVAILABLE", "reason": None, "input_id": drone_feed1.id},
            observed_at=now - timedelta(seconds=30),
            model_name="yolov8n",
            is_simulated=True,
            review_status="accepted",
        ),
    ])

    obs_time1 = now - timedelta(minutes=2)
    db.add_all([
        DensityEstimate(
            incident_id=inc1.id,
            input_id=feed1.id,
            source_type="cctv",
            people_count_estimate=68,
            density_level="high",
            confidence=0.91,
            h3_cell=inc1.h3_cell,
            h3_resolution=res,
            observed_at=obs_time1,
            model_name="yolov8n",
            is_simulated=False,
        ),
        DensityEstimate(
            incident_id=inc1.id,
            input_id=None,
            source_type="cell_tower",
            people_count_estimate=73,
            density_level="high",
            confidence=0.62,
            h3_cell=inc1.h3_cell,
            h3_resolution=res,
            observed_at=obs_time1 + timedelta(seconds=4),
            model_name="demo-simulator",
            is_simulated=True,
        ),
        DensityEstimate(
            incident_id=inc1.id,
            input_id=drone_feed1.id,
            source_type="drone_feed",
            people_count_estimate=71,
            density_level="high",
            confidence=0.89,
            h3_cell=inc1.h3_cell,
            h3_resolution=res,
            observed_at=obs_time1 + timedelta(seconds=20),
            model_name="yolov8n",
            is_simulated=True,
        ),
    ])

    # Active dispatch on Incident 1 (currently on_station)
    disp_active = Dispatch(
        incident_id=inc1.id,
        requested_by=op_id,
        mode="simulation",
        status="on_station",
        target_latitude=13.0827,
        target_longitude=80.2707,
        target_h3_cell=inc1.h3_cell,
        operator_confirmed_at=now - timedelta(seconds=42),
        created_at=now - timedelta(seconds=42),
        started_at=now - timedelta(seconds=30),
        completed_at=None,
    )
    # Completed historical dispatch on Incident 1
    disp_comp1 = Dispatch(
        incident_id=inc1.id,
        requested_by=op_id,
        mode="simulation",
        status="completed",
        target_latitude=13.0827,
        target_longitude=80.2707,
        target_h3_cell=inc1.h3_cell,
        operator_confirmed_at=t1 + timedelta(seconds=11),
        created_at=t1 + timedelta(seconds=11),
        started_at=t1 + timedelta(seconds=23),
        completed_at=t1 + timedelta(seconds=88),
    )
    db.add_all([disp_active, disp_comp1])
    db.flush()

    _write_simulated_trajectory(db, disp_active, settings, up_to_phase="on_station", base_time=now)
    _write_simulated_trajectory(db, disp_comp1, settings, up_to_phase="completed", base_time=t1 + timedelta(seconds=88))

    # --- Incident 2: Crime Scene at Chennai Port North Perimeter (Critical Triage + Completed Sortie + Perimeter Report) ---
    t2 = now - timedelta(minutes=28)
    inc2 = Incident(
        scenario="crime_scene",
        status="awaiting_review",
        reported_location_text="Chennai Port North Perimeter",
        latitude=13.0935,
        longitude=80.2915,
        h3_cell=h3_cell(13.0935, 80.2915, res),
        location_status="resolved",
        location_source="walkie_talkie",
        location_confirmed_by=op_id,
        location_confirmed_at=t2 + timedelta(seconds=9),
        created_by=op_id,
        created_at=t2,
        updated_at=now - timedelta(minutes=4),
    )
    db.add(inc2)
    db.flush()

    feed2 = Input(
        incident_id=inc2.id,
        source_type="cctv",
        source_priority=2,
        submitted_by=op_id,
        storage_ref="vtest.avi",
        processing_status="succeeded",
        received_at=t2 - timedelta(minutes=1),
        provenance={
            "label": "Harbor Gate CCTV-04",
            "location": {"latitude": 13.0935, "longitude": 80.2915},
            "location_verified": True,
            "source_state": "AVAILABLE",
        },
    )
    db.add(feed2)
    db.flush()

    inp2 = Input(
        incident_id=inc2.id,
        source_type="walkie_talkie",
        source_priority=1,
        submitted_by=op_id,
        storage_ref="crime_scene_report.wav",
        transcript="Control, crime scene reported at Chennai Port North Perimeter cargo gate, requesting 75m perimeter annotation and aerial scene documentation.",
        processing_status="succeeded",
        received_at=t2,
        provenance={
            "video_feed_id": feed2.id,
            "stages": {
                "input_accepted": iso(t2),
                "transcription_done": iso(t2 + timedelta(seconds=1, milliseconds=210)),
                "extraction_done": iso(t2 + timedelta(seconds=1, milliseconds=640)),
                "location_done": iso(t2 + timedelta(seconds=2, milliseconds=110)),
                "classification_done": iso(t2 + timedelta(seconds=2, milliseconds=390)),
                "density_done": iso(t2 + timedelta(seconds=4, milliseconds=150)),
                "dispatch_created": iso(t2 + timedelta(seconds=14, milliseconds=800)),
            },
            "stage_status": {
                "transcription": {"status": "succeeded"},
                "extraction": {"status": "succeeded"},
                "location": {"status": "succeeded", "resolution_status": "resolved"},
                "classification": {"status": "succeeded", "proposed_scenario": "crime_scene"},
                "density": {"status": "succeeded"},
            },
        },
    )
    db.add(inp2)
    db.flush()
    inc2.location_source_input_id = inp2.id

    db.add_all([
        Observation(
            incident_id=inc2.id,
            input_id=inp2.id,
            observation_type="classification",
            source="walkie_talkie",
            value={"incident_type_candidate": "crime_scene", "proposed_scenario": "crime_scene", "extraction_confidence": 0.91},
            confidence=0.91,
            observed_at=t2 + timedelta(seconds=2),
            model_name="whisper-base + rule-extractor",
            is_simulated=False,
            review_status="accepted",
            reviewed_by=op_id,
            reviewed_at=t2 + timedelta(seconds=10),
        ),
        Observation(
            incident_id=inc2.id,
            input_id=inp2.id,
            observation_type="location",
            source="walkie_talkie",
            value={"location_text": "Chennai Port North Perimeter", "resolution_status": "resolved", "applied_to_incident": True},
            confidence=0.93,
            observed_at=t2 + timedelta(seconds=2),
            model_name="fixture-gazetteer",
            is_simulated=False,
            review_status="accepted",
        ),
        DensityEstimate(
            incident_id=inc2.id,
            input_id=feed2.id,
            source_type="cctv",
            people_count_estimate=16,
            density_level="medium",
            confidence=0.88,
            h3_cell=inc2.h3_cell,
            h3_resolution=res,
            observed_at=t2 + timedelta(seconds=5),
            model_name="yolov8n",
            is_simulated=False,
        ),
        DensityEstimate(
            incident_id=inc2.id,
            input_id=None,
            source_type="cell_tower",
            people_count_estimate=18,
            density_level="medium",
            confidence=0.61,
            h3_cell=inc2.h3_cell,
            h3_resolution=res,
            observed_at=t2 + timedelta(seconds=8),
            model_name="demo-simulator",
            is_simulated=True,
        ),
    ])

    disp_comp2 = Dispatch(
        incident_id=inc2.id,
        requested_by=op_id,
        mode="simulation",
        status="completed",
        target_latitude=13.0935,
        target_longitude=80.2915,
        target_h3_cell=inc2.h3_cell,
        operator_confirmed_at=t2 + timedelta(seconds=15),
        created_at=t2 + timedelta(seconds=15),
        started_at=t2 + timedelta(seconds=29),
        completed_at=t2 + timedelta(seconds=101),
    )
    db.add(disp_comp2)
    db.flush()
    _write_simulated_trajectory(db, disp_comp2, settings, up_to_phase="completed", base_time=t2 + timedelta(seconds=101))

    # --- Incident 3: Protest Gathering at Marina Promenade (Ready for Dispatch + Failed Out-of-Corridor Attempt) ---
    t3 = now - timedelta(minutes=19)
    inc3 = Incident(
        scenario="protest",
        status="ready_for_dispatch",
        reported_location_text="Marina Promenade North",
        latitude=13.0580,
        longitude=80.2815,
        h3_cell=h3_cell(13.0580, 80.2815, res),
        location_status="operator_confirmed",
        location_source="walkie_talkie",
        location_confirmed_by=op_id,
        location_confirmed_at=t3 + timedelta(seconds=12),
        created_by=op_id,
        created_at=t3,
        updated_at=now - timedelta(minutes=6),
    )
    db.add(inc3)
    db.flush()

    feed3 = Input(
        incident_id=inc3.id,
        source_type="cctv",
        source_priority=2,
        submitted_by=op_id,
        storage_ref="vtest.avi",
        processing_status="succeeded",
        received_at=t3 - timedelta(minutes=1),
        provenance={
            "label": "Marina Promenade CCTV-02",
            "location": {"latitude": 13.0580, "longitude": 80.2815},
            "location_verified": True,
            "source_state": "AVAILABLE",
        },
    )
    db.add(feed3)
    db.flush()

    inp3 = Input(
        incident_id=inc3.id,
        source_type="walkie_talkie",
        source_priority=1,
        submitted_by=op_id,
        storage_ref="protest_report.wav",
        transcript="Control, protest march assembling along Marina Promenade North service road, requesting crowd density monitoring. Biometric matching strictly prohibited.",
        processing_status="succeeded",
        received_at=t3,
        provenance={
            "video_feed_id": feed3.id,
            "stages": {
                "input_accepted": iso(t3),
                "transcription_done": iso(t3 + timedelta(seconds=1, milliseconds=150)),
                "extraction_done": iso(t3 + timedelta(seconds=1, milliseconds=520)),
                "location_done": iso(t3 + timedelta(seconds=1, milliseconds=980)),
                "classification_done": iso(t3 + timedelta(seconds=2, milliseconds=300)),
                "density_done": iso(t3 + timedelta(seconds=3, milliseconds=900)),
            },
            "stage_status": {
                "transcription": {"status": "succeeded"},
                "extraction": {"status": "succeeded"},
                "location": {"status": "succeeded", "resolution_status": "operator_confirmed"},
                "classification": {"status": "succeeded", "proposed_scenario": "protest"},
                "density": {"status": "succeeded"},
            },
        },
    )
    db.add(inp3)
    db.flush()
    inc3.location_source_input_id = inp3.id

    db.add_all([
        Observation(
            incident_id=inc3.id,
            input_id=inp3.id,
            observation_type="classification",
            source="walkie_talkie",
            value={"incident_type_candidate": "protest", "proposed_scenario": "protest", "extraction_confidence": 0.90},
            confidence=0.90,
            observed_at=t3 + timedelta(seconds=2),
            model_name="whisper-base + rule-extractor",
            is_simulated=False,
            review_status="accepted",
            reviewed_by=op_id,
            reviewed_at=t3 + timedelta(seconds=15),
        ),
        DensityEstimate(
            incident_id=inc3.id,
            input_id=feed3.id,
            source_type="cctv",
            people_count_estimate=44,
            density_level="high",
            confidence=0.87,
            h3_cell=inc3.h3_cell,
            h3_resolution=res,
            observed_at=t3 + timedelta(seconds=4),
            model_name="yolov8n",
            is_simulated=False,
        ),
        DensityEstimate(
            incident_id=inc3.id,
            input_id=None,
            source_type="cell_tower",
            people_count_estimate=48,
            density_level="high",
            confidence=0.59,
            h3_cell=inc3.h3_cell,
            h3_resolution=res,
            observed_at=t3 + timedelta(seconds=7),
            model_name="demo-simulator",
            is_simulated=True,
        ),
    ])

    disp_failed = Dispatch(
        incident_id=inc3.id,
        requested_by=op_id,
        mode="simulation",
        status="failed",
        target_latitude=13.0580,
        target_longitude=80.2815,
        target_h3_cell=inc3.h3_cell,
        operator_confirmed_at=t3 + timedelta(seconds=20),
        created_at=t3 + timedelta(seconds=20),
        started_at=t3 + timedelta(seconds=31),
        completed_at=t3 + timedelta(seconds=36),
        failure_reason="kinematic_refusal: coastal wind gust envelope check exceeded during initial climb",
    )
    db.add(disp_failed)
    db.flush()

    # --- Incident 4: Ambiguous Location Incident (Awaiting Operator Pin Confirmation) ---
    t4 = now - timedelta(minutes=7)
    inc4 = Incident(
        scenario="crowd",
        status="awaiting_review",
        reported_location_text="Market Gate Crossroad (Ambiguous Sector)",
        latitude=None,
        longitude=None,
        h3_cell=None,
        location_status="ambiguous",
        location_source="walkie_talkie",
        created_by=op_id,
        created_at=t4,
        updated_at=t4 + timedelta(seconds=10),
    )
    db.add(inc4)
    db.flush()

    inp4 = Input(
        incident_id=inc4.id,
        source_type="walkie_talkie",
        source_priority=1,
        submitted_by=op_id,
        storage_ref="ambiguous_location.wav",
        transcript="Control, pedestrian congestion reported near Market Gate Crossroad, two matching intersections found in gazetteer.",
        processing_status="needs_review",
        received_at=t4,
        provenance={
            "stages": {
                "input_accepted": iso(t4),
                "transcription_done": iso(t4 + timedelta(seconds=1, milliseconds=100)),
                "extraction_done": iso(t4 + timedelta(seconds=1, milliseconds=490)),
            },
            "stage_status": {
                "transcription": {"status": "succeeded"},
                "extraction": {"status": "succeeded"},
                "location": {"status": "needs_review", "resolution_status": "ambiguous"},
                "classification": {"status": "succeeded", "proposed_scenario": "crowd"},
                "density": {"status": "skipped", "reason": "no_associated_feed"},
            },
        },
    )
    db.add(inp4)
    db.flush()
    inc4.location_source_input_id = inp4.id

    db.add_all([
        Observation(
            incident_id=inc4.id,
            input_id=inp4.id,
            observation_type="location",
            source="walkie_talkie",
            value={
                "location_text": "Market Gate Crossroad",
                "resolution_status": "ambiguous",
                "applied_to_incident": False,
                "candidate_count": 2,
                "candidates": [
                    {"name": "Market Gate North (T. Nagar)", "latitude": 13.0418, "longitude": 80.2341},
                    {"name": "Market Gate South (Mylapore)", "latitude": 13.0339, "longitude": 80.2676},
                ],
            },
            confidence=0.78,
            observed_at=t4 + timedelta(seconds=2),
            model_name="fixture-gazetteer",
            is_simulated=False,
            review_status="unreviewed",
        ),
        Observation(
            incident_id=inc4.id,
            input_id=inp4.id,
            observation_type="classification",
            source="walkie_talkie",
            value={"incident_type_candidate": "crowd", "proposed_scenario": "crowd", "extraction_confidence": 0.84},
            confidence=0.84,
            observed_at=t4 + timedelta(seconds=2),
            model_name="whisper-base + rule-extractor",
            is_simulated=False,
            review_status="unreviewed",
        ),
    ])

    db.flush()

    # Build scenario reports for Incidents 1, 2, 3 and share with field_officer
    rep1 = build_report(db, inc1, "crowd", op_id)
    rep2 = build_report(db, inc2, "crime_scene", op_id)
    rep3 = build_report(db, inc3, "protest", op_id)
    if fo_id and op_id:
        db.add_all([
            ReportShare(report_id=rep1.id, incident_id=inc1.id, shared_with=fo_id, shared_by=op_id),
            ReportShare(report_id=rep2.id, incident_id=inc2.id, shared_with=fo_id, shared_by=op_id),
            ReportShare(report_id=rep3.id, incident_id=inc3.id, shared_with=fo_id, shared_by=op_id),
        ])

    # Seed Multi-Class AI Detections for AI Surveillance
    db.add_all([
        AiDetection(
            incident_id=inc1.id,
            detector_class="person_crowd",
            label="High-density commuter cluster at North Concourse",
            count_estimate=68,
            confidence=0.91,
            model_name="yolov8n",
            source="cctv",
            review_status="verified",
            reviewed_by=op_id,
            observed_at=now - timedelta(minutes=2),
        ),
        AiDetection(
            incident_id=inc1.id,
            detector_class="emergency_access",
            label="Transit bay emergency lane clear for responder ingress",
            count_estimate=2,
            confidence=0.87,
            model_name="yolov8n-multiclass",
            source="drone_feed",
            review_status="verified",
            reviewed_by=op_id,
            observed_at=now - timedelta(minutes=1),
        ),
        AiDetection(
            incident_id=inc2.id,
            detector_class="perimeter_activity",
            label="Cargo gate perimeter boundary markers & security vehicles",
            count_estimate=4,
            confidence=0.89,
            model_name="yolov8n-multiclass",
            source="cctv",
            review_status="verified",
            reviewed_by=sup_id,
            observed_at=now - timedelta(minutes=15),
        ),
        AiDetection(
            incident_id=inc3.id,
            detector_class="barricade_line",
            label="Temporary crowd-control barricade line along promenade",
            count_estimate=12,
            confidence=0.84,
            model_name="yolov8n-multiclass",
            source="cctv",
            review_status="unreviewed",
            reviewed_by=None,
            observed_at=now - timedelta(minutes=10),
        ),
    ])

    # Audit events
    write_audit(db, action="incident.create", result="success", actor=op_id, target_type="incident", target_id=inc1.id, incident_id=inc1.id, reason="Walkie-talkie audio intake processed")
    write_audit(db, action="incident.classified", result="success", actor=op_id, target_type="incident", target_id=inc1.id, incident_id=inc1.id, reason="Operator confirmed crowd scenario")
    write_audit(db, action="dispatch.requested", result="success", actor=op_id, target_type="dispatch", target_id=disp_active.id, incident_id=inc1.id, reason="Simulated aerial overwatch dispatched")
    write_audit(db, action="dispatch.completed", result="success", actor=op_id, target_type="dispatch", target_id=disp_comp1.id, incident_id=inc1.id, reason="Initial reconnaissance sortie landed")
    write_audit(db, action="dispatch.completed", result="success", actor=op_id, target_type="dispatch", target_id=disp_comp2.id, incident_id=inc2.id, reason="Crime-scene perimeter overflight completed")
    write_audit(db, action="dispatch.failed", result="failure", actor=op_id, target_type="dispatch", target_id=disp_failed.id, incident_id=inc3.id, reason=disp_failed.failure_reason)
    write_audit(db, action="report.created", result="success", actor=op_id, target_type="report", target_id=rep2.id, incident_id=inc2.id, reason="75m perimeter report generated")
    write_audit(db, action="report.shared", result="success", actor=op_id, target_type="report", target_id=rep2.id, incident_id=inc2.id, reason="Shared crime-scene report with field_officer")

    db.commit()
    seed_operational_registry(db, settings, op_id, inc1.id)
    logger.info("seeded realistic demo dataset", extra={"incidents": 4, "dispatches": 4})
    return {"incidents": 4, "dispatches": 4}
