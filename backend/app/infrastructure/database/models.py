import uuid
from datetime import datetime, timezone

from sqlalchemy import (
    JSON, Boolean, CheckConstraint, DateTime, Float, ForeignKey, Index, Integer, MetaData, SmallInteger,
    String, Text, UniqueConstraint, event, text,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column
from sqlalchemy.types import TypeDecorator

from app.domain import constants as c

NAMING = {
    "ix": "ix_%(column_0_label)s",
    "uq": "uq_%(table_name)s_%(column_0_name)s",
    "ck": "ck_%(table_name)s_%(constraint_name)s",
    "fk": "fk_%(table_name)s_%(column_0_name)s_%(referred_table_name)s",
    "pk": "pk_%(table_name)s",
}


class Base(DeclarativeBase):
    metadata = MetaData(naming_convention=NAMING)


class UTCDateTime(TypeDecorator):
    """Timezone-aware UTC datetimes on every dialect (SQLite drops tzinfo)."""

    impl = DateTime(timezone=True)
    cache_ok = True

    def process_bind_param(self, value, dialect):
        if value is None:
            return None
        if value.tzinfo is None:
            raise ValueError("naive datetime not allowed; use timezone-aware UTC")
        return value.astimezone(timezone.utc)

    def process_result_value(self, value, dialect):
        if value is not None and value.tzinfo is None:
            return value.replace(tzinfo=timezone.utc)
        return value


JSONType = JSON().with_variant(JSONB(), "postgresql")


def _uuid() -> str:
    return str(uuid.uuid4())


def now_utc() -> datetime:
    return datetime.now(timezone.utc)


def _in(column: str, values) -> str:
    return f"{column} IN ({', '.join(repr(v) for v in values)})"


def _pk():
    return mapped_column(String(36), primary_key=True, default=_uuid)


def _fk(target: str, nullable: bool = True, **kw):
    return mapped_column(String(36), ForeignKey(target), nullable=nullable, **kw)


def _coord_checks(lat: str = "latitude", lon: str = "longitude"):
    return (
        CheckConstraint(f"{lat} IS NULL OR ({lat} >= -90 AND {lat} <= 90)", name=f"{lat}_range"),
        CheckConstraint(f"{lon} IS NULL OR ({lon} >= -180 AND {lon} <= 180)", name=f"{lon}_range"),
    )


class User(Base):
    __tablename__ = "users"
    id: Mapped[str] = _pk()
    external_subject: Mapped[str] = mapped_column(Text, unique=True)
    display_name: Mapped[str] = mapped_column(Text)
    role: Mapped[str] = mapped_column(String(32))
    password_hash: Mapped[str | None] = mapped_column(Text, nullable=True)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=now_utc)
    __table_args__ = (CheckConstraint(_in("role", c.ROLES), name="role_enum"),)


class RevokedToken(Base):
    __tablename__ = "revoked_tokens"
    jti: Mapped[str] = mapped_column(String(64), primary_key=True)
    expires_at: Mapped[datetime] = mapped_column(UTCDateTime)


class Incident(Base):
    __tablename__ = "incidents"
    id: Mapped[str] = _pk()
    scenario: Mapped[str | None] = mapped_column(String(32), nullable=True)
    status: Mapped[str] = mapped_column(String(32), default="received")
    reported_location_text: Mapped[str | None] = mapped_column(Text, nullable=True)
    latitude: Mapped[float | None] = mapped_column(Float, nullable=True)
    longitude: Mapped[float | None] = mapped_column(Float, nullable=True)
    h3_cell: Mapped[str | None] = mapped_column(String(32), nullable=True)
    location_status: Mapped[str] = mapped_column(String(32), default="unresolved")
    location_source: Mapped[str | None] = mapped_column(String(32), nullable=True)
    # Plain reference (no FK) to avoid an incidents<->inputs circular constraint.
    location_source_input_id: Mapped[str | None] = mapped_column(String(36), nullable=True)
    location_confirmed_by: Mapped[str | None] = _fk("users.id")
    location_confirmed_at: Mapped[datetime | None] = mapped_column(UTCDateTime, nullable=True)
    created_by: Mapped[str | None] = _fk("users.id")
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=now_utc)
    updated_at: Mapped[datetime] = mapped_column(UTCDateTime, default=now_utc, onupdate=now_utc)
    __table_args__ = (
        CheckConstraint("scenario IS NULL OR " + _in("scenario", c.SCENARIOS), name="scenario_enum"),
        CheckConstraint(_in("status", c.INCIDENT_STATUSES), name="status_enum"),
        CheckConstraint(_in("location_status", c.LOCATION_STATUSES), name="location_status_enum"),
        *_coord_checks(),
        Index("incidents_status_created_idx", "status", text("created_at DESC")),
    )


class Input(Base):
    __tablename__ = "inputs"
    id: Mapped[str] = _pk()
    incident_id: Mapped[str | None] = _fk("incidents.id")
    source_type: Mapped[str] = mapped_column(String(32))
    source_priority: Mapped[int | None] = mapped_column(SmallInteger, nullable=True)
    source_id: Mapped[str | None] = mapped_column(Text, nullable=True)
    submitted_by: Mapped[str | None] = _fk("users.id")
    storage_ref: Mapped[str | None] = mapped_column(Text, nullable=True)
    transcript: Mapped[str | None] = mapped_column(Text, nullable=True)
    reported_text: Mapped[str | None] = mapped_column(Text, nullable=True)
    reported_at: Mapped[datetime | None] = mapped_column(UTCDateTime, nullable=True)
    received_at: Mapped[datetime] = mapped_column(UTCDateTime, default=now_utc)
    processing_status: Mapped[str] = mapped_column(String(32), default="queued")
    provenance: Mapped[dict] = mapped_column(JSONType, default=dict)
    __table_args__ = (
        CheckConstraint(_in("source_type", c.SOURCE_TYPES), name="source_type_enum"),
        CheckConstraint(_in("processing_status", c.PROCESSING_STATUSES), name="processing_status_enum"),
        CheckConstraint("source_priority IS NULL OR source_priority IN (1, 2, 3)", name="priority_range"),
        Index("inputs_incident_received_idx", "incident_id", text("received_at DESC")),
    )


class Observation(Base):
    __tablename__ = "observations"
    id: Mapped[str] = _pk()
    incident_id: Mapped[str] = _fk("incidents.id", nullable=False)
    input_id: Mapped[str | None] = _fk("inputs.id")
    observation_type: Mapped[str] = mapped_column(String(48))
    value: Mapped[dict] = mapped_column(JSONType, default=dict)
    confidence: Mapped[float | None] = mapped_column(Float, nullable=True)
    observed_at: Mapped[datetime] = mapped_column(UTCDateTime, default=now_utc)
    model_name: Mapped[str | None] = mapped_column(Text, nullable=True)
    source: Mapped[str | None] = mapped_column(String(32), nullable=True)
    is_simulated: Mapped[bool] = mapped_column(Boolean, default=False)
    review_status: Mapped[str] = mapped_column(String(32), default="unreviewed")
    reviewed_by: Mapped[str | None] = _fk("users.id")
    reviewed_at: Mapped[datetime | None] = mapped_column(UTCDateTime, nullable=True)
    __table_args__ = (
        CheckConstraint("confidence IS NULL OR (confidence >= 0 AND confidence <= 1)", name="confidence_range"),
        CheckConstraint(_in("review_status", c.REVIEW_STATUSES), name="review_status_enum"),
        Index("observations_incident_observed_idx", "incident_id", text("observed_at DESC")),
    )


class DensityEstimate(Base):
    __tablename__ = "density_estimates"
    id: Mapped[str] = _pk()
    incident_id: Mapped[str] = _fk("incidents.id", nullable=False)
    input_id: Mapped[str | None] = _fk("inputs.id")
    source_type: Mapped[str] = mapped_column(String(32))
    people_count_estimate: Mapped[int | None] = mapped_column(Integer, nullable=True)
    density_level: Mapped[str | None] = mapped_column(String(32), nullable=True)
    confidence: Mapped[float | None] = mapped_column(Float, nullable=True)
    h3_cell: Mapped[str | None] = mapped_column(String(32), nullable=True)
    h3_resolution: Mapped[int | None] = mapped_column(SmallInteger, nullable=True)
    observed_at: Mapped[datetime] = mapped_column(UTCDateTime, default=now_utc)
    model_name: Mapped[str | None] = mapped_column(Text, nullable=True)
    is_simulated: Mapped[bool] = mapped_column(Boolean, default=False)
    __table_args__ = (
        CheckConstraint(_in("source_type", c.DENSITY_SOURCES), name="source_type_enum"),
        CheckConstraint("confidence IS NULL OR (confidence >= 0 AND confidence <= 1)", name="confidence_range"),
        CheckConstraint("density_level IS NULL OR " + _in("density_level", c.DENSITY_LEVELS), name="density_level_enum"),
        CheckConstraint("source_type != 'cell_tower' OR is_simulated", name="cell_tower_simulated"),
        Index("density_incident_observed_idx", "incident_id", text("observed_at DESC")),
    )


class Dispatch(Base):
    __tablename__ = "dispatches"
    id: Mapped[str] = _pk()
    incident_id: Mapped[str] = _fk("incidents.id", nullable=False)
    requested_by: Mapped[str] = _fk("users.id", nullable=False)
    mode: Mapped[str] = mapped_column(String(32), default="simulation")
    status: Mapped[str] = mapped_column(String(32), default="queued")
    target_latitude: Mapped[float] = mapped_column(Float)
    target_longitude: Mapped[float] = mapped_column(Float)
    target_h3_cell: Mapped[str | None] = mapped_column(String(32), nullable=True)
    operator_confirmed_at: Mapped[datetime | None] = mapped_column(UTCDateTime, nullable=True)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=now_utc)
    started_at: Mapped[datetime | None] = mapped_column(UTCDateTime, nullable=True)
    completed_at: Mapped[datetime | None] = mapped_column(UTCDateTime, nullable=True)
    failure_reason: Mapped[str | None] = mapped_column(Text, nullable=True)
    __table_args__ = (
        CheckConstraint(_in("status", c.DISPATCH_STATUSES), name="status_enum"),
        CheckConstraint("mode IN ('simulation')", name="mode_enum"),
        *_coord_checks("target_latitude", "target_longitude"),
        Index("dispatches_incident_created_idx", "incident_id", text("created_at DESC")),
    )


class TelemetryPoint(Base):
    __tablename__ = "telemetry_points"
    id: Mapped[str] = _pk()
    dispatch_id: Mapped[str] = _fk("dispatches.id", nullable=False)
    latitude: Mapped[float] = mapped_column(Float)
    longitude: Mapped[float] = mapped_column(Float)
    altitude_m: Mapped[float | None] = mapped_column(Float, nullable=True)
    speed_mps: Mapped[float | None] = mapped_column(Float, nullable=True)
    heading_deg: Mapped[float | None] = mapped_column(Float, nullable=True)
    east_m: Mapped[float | None] = mapped_column(Float, nullable=True)  # position relative to the launch point
    north_m: Mapped[float | None] = mapped_column(Float, nullable=True)
    climb_rate_mps: Mapped[float | None] = mapped_column(Float, nullable=True)
    camera_pitch_deg: Mapped[float | None] = mapped_column(Float, nullable=True)
    flight_time_s: Mapped[float | None] = mapped_column(Float, nullable=True)
    status: Mapped[str] = mapped_column(String(32))
    recorded_at: Mapped[datetime] = mapped_column(UTCDateTime, default=now_utc)
    is_simulated: Mapped[bool] = mapped_column(Boolean, default=True)
    __table_args__ = (
        CheckConstraint(_in("status", c.DISPATCH_STATUSES), name="status_enum"),
        *_coord_checks(),
        Index("telemetry_dispatch_recorded_idx", "dispatch_id", "recorded_at"),
    )


class Report(Base):
    __tablename__ = "reports"
    id: Mapped[str] = _pk()
    incident_id: Mapped[str] = _fk("incidents.id", nullable=False)
    scenario: Mapped[str] = mapped_column(String(32))
    summary: Mapped[str] = mapped_column(Text)
    findings: Mapped[list] = mapped_column(JSONType, default=list)
    density: Mapped[dict] = mapped_column(JSONType, default=dict)
    suggested_response: Mapped[list] = mapped_column(JSONType, default=list)
    limitations: Mapped[list] = mapped_column(JSONType, default=list)
    created_by: Mapped[str | None] = _fk("users.id")
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=now_utc)
    __table_args__ = (
        CheckConstraint(_in("scenario", c.SCENARIOS), name="scenario_enum"),
        Index("reports_incident_created_idx", "incident_id", text("created_at DESC")),
    )


class ReportShare(Base):
    __tablename__ = "report_shares"
    id: Mapped[str] = _pk()
    report_id: Mapped[str] = _fk("reports.id", nullable=False)
    incident_id: Mapped[str] = _fk("incidents.id", nullable=False)
    shared_with: Mapped[str] = _fk("users.id", nullable=False)
    shared_by: Mapped[str] = _fk("users.id", nullable=False)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=now_utc)
    __table_args__ = (
        UniqueConstraint("report_id", "shared_with", name="uq_report_shares_report_user"),
        Index("report_shares_user_incident_idx", "shared_with", "incident_id"),
    )


class Approval(Base):
    __tablename__ = "approvals"
    id: Mapped[str] = _pk()
    incident_id: Mapped[str] = _fk("incidents.id", nullable=False)
    action_type: Mapped[str] = mapped_column(String(64))
    requested_by: Mapped[str] = _fk("users.id", nullable=False)
    decided_by: Mapped[str | None] = _fk("users.id")
    status: Mapped[str] = mapped_column(String(32), default="pending")
    reason: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=now_utc)
    decided_at: Mapped[datetime | None] = mapped_column(UTCDateTime, nullable=True)
    expires_at: Mapped[datetime] = mapped_column(UTCDateTime)
    __table_args__ = (CheckConstraint(_in("status", c.APPROVAL_STATUSES), name="status_enum"),)


class FaceMatchJob(Base):
    """P2 only. Created in the schema only when FACE_MATCH_ENABLED (see database.session.create_schema)."""

    __tablename__ = "face_match_jobs"
    id: Mapped[str] = _pk()
    incident_id: Mapped[str] = _fk("incidents.id", nullable=False)
    approval_id: Mapped[str] = _fk("approvals.id", nullable=False)
    watchlist_reference: Mapped[str] = mapped_column(Text)
    status: Mapped[str] = mapped_column(String(32), default="queued")
    result_reference: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_by: Mapped[str | None] = _fk("users.id")
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=now_utc)
    completed_at: Mapped[datetime | None] = mapped_column(UTCDateTime, nullable=True)
    __table_args__ = (CheckConstraint(_in("status", c.FACE_MATCH_JOB_STATUSES), name="status_enum"),)


class IdempotencyKey(Base):
    __tablename__ = "idempotency_keys"
    id: Mapped[str] = _pk()
    key: Mapped[str] = mapped_column(String(128))
    user_id: Mapped[str] = _fk("users.id", nullable=False)
    scope: Mapped[str] = mapped_column(String(128))
    request_hash: Mapped[str] = mapped_column(String(64))
    response: Mapped[dict] = mapped_column(JSONType)
    status_code: Mapped[int] = mapped_column(Integer)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=now_utc)
    __table_args__ = (UniqueConstraint("key", "user_id", "scope", name="uq_idempotency_key_user_scope"),)


class AuditEvent(Base):
    __tablename__ = "audit_events"
    id: Mapped[str] = _pk()
    actor_user_id: Mapped[str | None] = _fk("users.id")
    incident_id: Mapped[str | None] = _fk("incidents.id")
    action: Mapped[str] = mapped_column(String(96))
    target_type: Mapped[str | None] = mapped_column(String(48), nullable=True)
    target_id: Mapped[str | None] = mapped_column(String(36), nullable=True)
    result: Mapped[str] = mapped_column(String(16))
    reason: Mapped[str | None] = mapped_column(Text, nullable=True)
    correlation_id: Mapped[str | None] = mapped_column(String(36), nullable=True)
    event_metadata: Mapped[dict] = mapped_column("metadata", JSONType, default=dict)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=now_utc)
    __table_args__ = (
        CheckConstraint(_in("result", c.AUDIT_RESULTS), name="result_enum"),
        Index("audit_incident_created_idx", "incident_id", text("created_at DESC")),
        Index("audit_actor_created_idx", "actor_user_id", text("created_at DESC")),
    )


class AuditImmutableError(RuntimeError):
    pass


@event.listens_for(AuditEvent, "before_update")
def _block_audit_update(mapper, connection, target):
    raise AuditImmutableError("audit_events are append-only")


@event.listens_for(AuditEvent, "before_delete")
def _block_audit_delete(mapper, connection, target):
    raise AuditImmutableError("audit_events are append-only")


class MissionTemplate(Base):
    __tablename__ = "mission_templates"
    id: Mapped[str] = _pk()
    name: Mapped[str] = mapped_column(String(160))
    scenario: Mapped[str] = mapped_column(String(32), default="crowd")
    waypoints: Mapped[list] = mapped_column(JSONType, default=list)
    cruise_speed_mps: Mapped[float] = mapped_column(Float, default=12.0)
    altitude_m: Mapped[float] = mapped_column(Float, default=60.0)
    orbit_radius_m: Mapped[float] = mapped_column(Float, default=25.0)
    status: Mapped[str] = mapped_column(String(32), default="approved")
    created_by: Mapped[str | None] = _fk("users.id")
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=now_utc)


class DroneUnit(Base):
    __tablename__ = "drone_units"
    id: Mapped[str] = _pk()
    callsign: Mapped[str] = mapped_column(String(64), unique=True)
    model_name: Mapped[str] = mapped_column(String(96))
    unit_type: Mapped[str] = mapped_column(String(32), default="simulated")
    status: Mapped[str] = mapped_column(String(32), default="standby")
    battery_pct: Mapped[int] = mapped_column(Integer, default=100)
    gps_hdop: Mapped[float] = mapped_column(Float, default=0.7)
    rf_link_pct: Mapped[int] = mapped_column(Integer, default=100)
    home_latitude: Mapped[float] = mapped_column(Float, default=13.0692)
    home_longitude: Mapped[float] = mapped_column(Float, default=80.2707)
    last_maintenance_at: Mapped[datetime] = mapped_column(UTCDateTime, default=now_utc)
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    is_simulated: Mapped[bool] = mapped_column(Boolean, default=True)


class EmergencyResponder(Base):
    __tablename__ = "emergency_responders"
    id: Mapped[str] = _pk()
    callsign: Mapped[str] = mapped_column(String(64), unique=True)
    unit_name: Mapped[str] = mapped_column(String(120))
    agency_type: Mapped[str] = mapped_column(String(48))
    status: Mapped[str] = mapped_column(String(32), default="available")
    assigned_incident_id: Mapped[str | None] = _fk("incidents.id")
    latitude: Mapped[float] = mapped_column(Float)
    longitude: Mapped[float] = mapped_column(Float)
    sla_target_sec: Mapped[int] = mapped_column(Integer, default=180)
    last_ack_at: Mapped[datetime | None] = mapped_column(UTCDateTime, nullable=True)
    updated_at: Mapped[datetime] = mapped_column(UTCDateTime, default=now_utc)


class AiDetection(Base):
    __tablename__ = "ai_detections"
    id: Mapped[str] = _pk()
    incident_id: Mapped[str] = _fk("incidents.id", nullable=False)
    detector_class: Mapped[str] = mapped_column(String(64))
    label: Mapped[str] = mapped_column(String(160))
    count_estimate: Mapped[int] = mapped_column(Integer, default=1)
    confidence: Mapped[float] = mapped_column(Float, default=0.85)
    model_name: Mapped[str] = mapped_column(String(96), default="yolov8n-multiclass")
    source: Mapped[str] = mapped_column(String(32), default="cctv")
    review_status: Mapped[str] = mapped_column(String(32), default="unreviewed")
    reviewed_by: Mapped[str | None] = _fk("users.id")
    observed_at: Mapped[datetime] = mapped_column(UTCDateTime, default=now_utc)


class GeofenceZone(Base):
    __tablename__ = "geofence_zones"
    id: Mapped[str] = _pk()
    name: Mapped[str] = mapped_column(String(120))
    zone_type: Mapped[str] = mapped_column(String(32), default="corridor")
    center_latitude: Mapped[float] = mapped_column(Float)
    center_longitude: Mapped[float] = mapped_column(Float)
    radius_m: Mapped[float] = mapped_column(Float, default=250.0)
    max_altitude_m: Mapped[float] = mapped_column(Float, default=120.0)
    active: Mapped[bool] = mapped_column(Boolean, default=True)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=now_utc)


class OrganizationProfile(Base):
    __tablename__ = "organization_profiles"
    id: Mapped[str] = _pk()
    agency_name: Mapped[str] = mapped_column(String(160))
    ori_code: Mapped[str] = mapped_column(String(64))
    jurisdiction: Mapped[str] = mapped_column(String(120))
    agency_type: Mapped[str] = mapped_column(String(64))
    verification_status: Mapped[str] = mapped_column(String(32), default="verified")
    contact_unit: Mapped[str] = mapped_column(String(120))
    updated_at: Mapped[datetime] = mapped_column(UTCDateTime, default=now_utc)


class SystemConfigSetting(Base):
    __tablename__ = "system_config_settings"
    key: Mapped[str] = mapped_column(String(64), primary_key=True)
    value: Mapped[dict] = mapped_column(JSONType, default=dict)
    updated_at: Mapped[datetime] = mapped_column(UTCDateTime, default=now_utc)

