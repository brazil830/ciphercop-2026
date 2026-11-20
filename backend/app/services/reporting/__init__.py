"""Scenario report generation (docs/ai-video-pipeline.md section 8). Reports contain evidence-linked findings,
the density comparison, advisory suggestions and ALWAYS a limitations list. No identity, affiliation or intent
is inferred, and any perimeter is a suggested annotation for officer review, not an instruction."""
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.infrastructure.database.models import Dispatch, Incident, Input, Observation, Report, TelemetryPoint
from app.schemas.common import iso
from app.services.density import density_view
from app.services.geospatial import circle_polygon

BASE_LIMITATIONS = [
    "Density is an estimate and requires field verification.",
    "Suggested responses are for operator consideration only; they are not instructions.",
    "This report does not identify individuals or infer identity, affiliation, beliefs or intent.",
]
PERIMETER_NOTE = "Suggested map annotation for officer review. It is not a cordon and not an instruction to restrict movement."


def _has_pin(i: Incident) -> bool:
    return i.location_status in ("resolved", "operator_confirmed") and i.latitude is not None


def _suggest(text: str) -> dict:
    return {"text": text, "advisory": True, "requires_operator_decision": True}


def perimeter_finding(incident: Incident) -> dict:
    if not _has_pin(incident):
        return {"type": "perimeter_suggestion", "text": "No perimeter proposed: the incident location is not resolved.",
                "evidence": [{"kind": "incident", "id": incident.id}], "geojson": None, "for_officer_review": True}
    radius = get_settings().perimeter_radius_m
    return {
        "type": "perimeter_suggestion",
        "text": f"Suggested {radius:g} m circular perimeter around the incident point, for officer review.",
        "evidence": [{"kind": "incident", "id": incident.id}],
        "for_officer_review": True,
        "geojson": {
            "type": "Feature",
            "geometry": {"type": "Polygon", "coordinates": [circle_polygon(incident.latitude, incident.longitude, radius)]},  # [lon, lat]
            "properties": {"source": "suggested_from_incident_location", "location_source": incident.location_source,
                           "radius_m": radius, "for_officer_review": True, "is_enforcement_instruction": False, "note": PERIMETER_NOTE},
        },
    }


def build_report(db: Session, incident: Incident, scenario: str, user_id: str | None) -> Report:
    inputs = db.scalars(select(Input).where(Input.incident_id == incident.id).order_by(Input.received_at)).all()
    dens = density_view(db, incident)
    dispatches = db.scalars(select(Dispatch).where(Dispatch.incident_id == incident.id).order_by(Dispatch.created_at.desc())).all()
    obs = db.scalars(select(Observation).where(Observation.incident_id == incident.id, Observation.observation_type == "classification")
                     .order_by(Observation.observed_at)).all()

    findings: list[dict] = []
    resolved = _has_pin(incident)
    findings.append({
        "type": "location",
        "text": (f"Incident location is {incident.location_status} (source: {incident.location_source})."
                 if resolved else f"Incident location is {incident.location_status}; no confirmed coordinate is available."),
        "evidence": [{"kind": "incident", "id": incident.id}],
        "reported_location": incident.reported_location_text,
        "location": {"latitude": incident.latitude, "longitude": incident.longitude} if resolved else None,
        "resolution_status": incident.location_status,
    })
    findings.append({
        "type": "source_timeline", "text": "Inputs received for this incident, in order.",
        "evidence": [{"kind": "input", "id": i.id} for i in inputs],
        "items": [{"input_id": i.id, "source_type": i.source_type, "priority": i.source_priority, "received_at": iso(i.received_at),
                   "excerpt": ((i.transcript or i.reported_text or "")[:200]) or None} for i in inputs],
    })
    latest = {}
    for e in dens["estimates"]:
        latest.setdefault(e["source"], e)  # estimates are newest first
    for e in latest.values():
        findings.append({
            "type": "density", "evidence": [{"kind": "density_estimate", "id": e["id"]}], "is_simulated": e["is_simulated"],
            "text": f"{e['source']} estimate: {e['density_level']} density (about {e['people_count_estimate']} people), "
                    f"confidence {e['confidence']}, model {e['model_name']}{' (simulated)' if e['is_simulated'] else ''}."})
    if not latest:
        findings.append({"type": "density", "text": "No density estimate is available.", "evidence": []})
    if dispatches:
        d = dispatches[0]
        n = len(db.scalars(select(TelemetryPoint.id).where(TelemetryPoint.dispatch_id == d.id)).all())
        findings.append({"type": "drone_mission", "is_simulated": True, "evidence": [{"kind": "dispatch", "id": d.id}],
                         "text": f"Simulated drone mission is {d.status} with {n} simulated telemetry points."
                                 + (f" Failure reason: {d.failure_reason}." if d.failure_reason else "")})
    else:
        findings.append({"type": "drone_mission", "text": "No drone mission has been dispatched.", "evidence": [], "is_simulated": True})

    suggested: list[dict] = []
    top = dens["selected_source"]
    level = latest[top]["density_level"] if top else None
    if scenario == "crowd":
        summary = f"Crowd density estimate is {level or 'unavailable'} near the reported location."
        findings.append({"type": "observed_conditions", "evidence": [{"kind": "observation", "id": o.id} for o in obs],
                         "text": "Conditions reported by the radio source: " + ((inputs[0].transcript or inputs[0].reported_text or "none recorded")[:200] if inputs else "none recorded")})
        suggested += [_suggest("Consider continued monitoring of the density trend."),
                      _suggest("Consider confirming conditions through a field officer at the location.")]
        if level == "high":
            suggested.append(_suggest("Consider additional crowd-management resources for operator review."))
    elif scenario == "protest":
        summary = f"Protest-related gathering reported; density estimate is {level or 'unavailable'}."
        findings.append({"type": "protest_context", "evidence": [{"kind": "input", "id": i.id} for i in inputs],
                         "text": "Context is limited to what the input sources state. No individuals are identified and no beliefs, "
                                 "affiliations or intent are inferred."})
        suggested += [_suggest("Consider monitoring for changes in density and access routes."),
                      _suggest("Consider field verification before any resource decision.")]
    else:
        summary = "Crime-scene report with a suggested perimeter annotation for officer review."
        findings.append(perimeter_finding(incident))
        findings.append({"type": "scene_observations", "evidence": [{"kind": "input", "id": i.id} for i in inputs],
                         "text": "Scene observations are limited to the radio report and the video density estimate; no individuals are identified."})
        findings.append({"type": "unresolved_details", "evidence": [],
                         "text": "Unresolved: exact scene extent, access routes and any witnesses require field confirmation."})
        suggested += [_suggest("Consider having an officer review the suggested perimeter against ground conditions."),
                      _suggest("Consider preserving the scene pending officer assessment.")]

    limitations = list(BASE_LIMITATIONS)
    if any(e["is_simulated"] for e in latest.values()) or dispatches:
        limitations.append("Simulated data (software-drone flight and telemetry, simulated cell-tower data, and any output of a fixture backend) "
                           "is labelled and does not represent a real aircraft. Drone-camera frames are a computed view of recorded footage.")
    if not resolved:
        limitations.append("The incident location is not resolved; nothing here is a confirmed position.")
    if not latest:
        limitations.append("No density estimate was available when this report was generated.")
    if scenario == "crime_scene":
        limitations.append("Any perimeter is a suggestion for officer review, not an enforcement instruction.")

    report = Report(incident_id=incident.id, scenario=scenario, summary=summary, findings=findings, density=dens,
                    suggested_response=suggested, limitations=limitations, created_by=user_id)
    db.add(report)
    db.flush()
    return report


def report_out(r: Report) -> dict:
    return {
        "report_id": r.id, "incident_id": r.incident_id, "scenario": r.scenario, "summary": r.summary, "findings": r.findings,
        "density": r.density, "suggested_response": r.suggested_response, "limitations": r.limitations,
        "annotations": [f["geojson"] for f in r.findings if f.get("type") == "perimeter_suggestion" and f.get("geojson")],
        "created_by": r.created_by, "created_at": iso(r.created_at),
    }
