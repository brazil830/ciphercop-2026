"""Applying a location candidate to an incident under the source priority rule
(walkie_talkie > cctv > public_info). All observations are kept; conflicts are flagged, not hidden."""
from datetime import datetime, timezone

from sqlalchemy.orm import Session

from app.core import events
from app.domain.constants import SOURCE_PRIORITY
from app.infrastructure.database.models import Incident, Observation
from app.services.geospatial import h3_cell, haversine_m, valid_wgs84

CONFLICT_METERS = 100.0


def current_priority(incident: Incident) -> int:
    if incident.location_status == "operator_confirmed" or incident.location_source == "operator":
        return 0
    return SOURCE_PRIORITY.get(incident.location_source or "", 9)


def verified_camera_location(feed_provenance: dict | None) -> tuple[float, float] | None:
    """A camera position is usable only when it was explicitly marked verified."""
    loc = (feed_provenance or {}).get("location")
    if loc and (feed_provenance or {}).get("location_verified") is True and valid_wgs84(loc.get("latitude"), loc.get("longitude")):
        return loc["latitude"], loc["longitude"]
    return None


def apply_location_candidate(
    db: Session, incident: Incident, *, source: str, geo_status: str, latitude: float | None, longitude: float | None,
    input_id: str | None, correlation_id: str | None = None,
) -> dict:
    """Returns {"applied": bool, "reason": str, "conflict": bool}. Does not commit."""
    new_p = SOURCE_PRIORITY[source]
    has_loc = incident.location_status in ("resolved", "operator_confirmed") and incident.latitude is not None
    out = {"applied": False, "reason": "unchanged", "conflict": False}

    if geo_status != "resolved" or not valid_wgs84(latitude, longitude):
        if not has_loc:
            incident.location_status = "ambiguous" if geo_status == "ambiguous" else "unresolved"
            incident.location_source = source
            incident.location_source_input_id = input_id
            incident.latitude = incident.longitude = incident.h3_cell = None
            out["reason"] = geo_status
        return out

    if has_loc:
        if haversine_m(incident.latitude, incident.longitude, latitude, longitude) <= CONFLICT_METERS:
            out["reason"] = "consistent_with_existing"
            return out
        out["conflict"] = True
        db.add(Observation(
            incident_id=incident.id, input_id=input_id, observation_type="location_conflict", source=source,
            value={"proposed": {"latitude": latitude, "longitude": longitude}, "kept_source": incident.location_source,
                   "kept_status": incident.location_status, "needs_review": True},
            confidence=None, observed_at=datetime.now(timezone.utc), review_status="unreviewed"))
        if incident.location_status == "operator_confirmed" or new_p >= current_priority(incident):
            out["reason"] = "lower_or_equal_priority_requires_review"
            return out
        # strictly higher priority source replaces the pin; the earlier observations stay on record
    elif source == "public_info":
        out["reason"] = "public_info_requires_review"  # unverified tips never set the dispatch location on their own
        return out

    incident.latitude, incident.longitude = latitude, longitude
    incident.h3_cell = h3_cell(latitude, longitude)
    incident.location_status = "resolved"
    incident.location_source = source
    incident.location_source_input_id = input_id
    out.update(applied=True, reason="applied")
    return out


def publish_resolved(incident: Incident, correlation_id: str | None) -> None:
    events.publish_event(events.INCIDENT_LOCATION_RESOLVED, incident.id,
                         {"location_status": incident.location_status, "source": incident.location_source}, correlation_id)
