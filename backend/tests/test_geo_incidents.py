import pytest
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError

from app.infrastructure.database.models import AuditEvent, Incident, Observation


@pytest.mark.parametrize("lat,lon", [(91, 10), (-91, 10), (10, 181), (10, -181)])
def test_create_rejects_out_of_range(api, lat, lon):
    r = api.call("POST", "/incidents", "operator", json={"latitude": lat, "longitude": lon})
    assert r.status_code == 422 and r.json()["error"]["code"] == "VALIDATION_ERROR"


def test_create_requires_both_coordinates(api):
    assert api.call("POST", "/incidents", "operator", json={"latitude": 10}).status_code == 422


def test_geojson_order_and_h3(api):
    inc = api.resolved_incident()
    assert inc["location"]["resolution_status"] == "resolved"
    assert inc["geometry"] == {"type": "Point", "coordinates": [80.2707, 13.0827]}  # [lon, lat]
    assert inc["location"]["latitude"] == 13.0827 and inc["h3_cell"]


def test_unresolved_is_not_a_pin(api):
    inc = api.incident()
    assert inc["location"]["resolution_status"] == "unresolved"
    assert inc["location"]["latitude"] is None and inc["geometry"] is None
    amb = api.incident(location_status="ambiguous")
    assert amb["location"]["resolution_status"] == "ambiguous" and amb["geometry"] is None


def test_client_cannot_claim_resolved_without_coordinates(api):
    assert api.call("POST", "/incidents", "operator", json={"location_status": "resolved"}).status_code == 422


@pytest.mark.parametrize("lat,lon", [(91, 0), (0, 181)])
def test_resolve_location_validates_ranges(api, lat, lon):
    inc = api.incident()
    r = api.call("POST", f"/incidents/{inc['id']}/resolve-location", "operator", json={"latitude": lat, "longitude": lon, "operator_confirmed": True})
    assert r.status_code == 422


def test_resolve_location_requires_confirmation_and_audits(api, db):
    inc = api.incident(location_status="ambiguous")
    url = f"/incidents/{inc['id']}/resolve-location"
    body = {"latitude": 13.08, "longitude": 80.27, "reason": "landmark"}
    assert api.call("POST", url, "operator", json={**body, "operator_confirmed": False}).status_code == 422
    r = api.call("POST", url, "operator", json={**body, "operator_confirmed": True})
    assert r.status_code == 200 and r.json()["location"]["resolution_status"] == "operator_confirmed"
    assert r.json()["geometry"]["coordinates"] == [80.27, 13.08]
    ev = db.scalars(select(AuditEvent).where(AuditEvent.action == "incident.location_resolve")).one()
    assert ev.result == "success" and ev.reason == "landmark" and ev.incident_id == inc["id"]
    assert api.call("POST", url, "field_officer", json={**body, "operator_confirmed": True}).status_code == 403


def test_classify_validates_and_audits(api, db):
    inc = api.incident()
    url = f"/incidents/{inc['id']}/classify"
    assert api.call("POST", url, "operator", json={"scenario": "riot", "operator_confirmed": True}).status_code == 422
    assert api.call("POST", url, "operator", json={"scenario": "crowd", "operator_confirmed": False}).status_code == 422
    r = api.call("POST", url, "operator", json={"scenario": "crowd", "operator_confirmed": True, "reason": "CCTV reviewed"})
    assert r.status_code == 200 and r.json()["scenario"] == "crowd"
    ev = db.scalars(select(AuditEvent).where(AuditEvent.action == "incident.classify")).one()
    assert ev.event_metadata == {"from": None, "to": "crowd"}


def test_list_filters_detail_and_patch(api, db):
    a = api.resolved_incident()
    b = api.incident()
    r = api.call("GET", "/incidents?location_status=resolved", "operator")
    assert [i["id"] for i in r.json()["items"]] == [a["id"]]
    assert api.call("GET", "/incidents?status=bogus", "operator").status_code == 422
    db.add(Observation(incident_id=b["id"], observation_type="location", value={"x": 1}, confidence=0.5, source="walkie_talkie", model_name="rule", is_simulated=False))
    db.commit()
    d = api.call("GET", f"/incidents/{b['id']}", "operator").json()
    assert d["observations"][0]["model_name"] == "rule" and d["observations"][0]["is_simulated"] is False
    p = api.call("PATCH", f"/incidents/{b['id']}", "operator", json={"reported_location_text": "Gate 4"})
    assert p.status_code == 200 and p.json()["reported_location"] == "Gate 4"
    assert api.call("PATCH", f"/incidents/{b['id']}", "operator", json={"status": "dispatched"}).status_code == 422
    assert api.call("PATCH", f"/incidents/{b['id']}", "operator", json={"status": "ready_for_dispatch"}).json()["error"]["code"] == "LOCATION_UNRESOLVED"


def test_field_officer_sees_only_shared_incidents(api, db):
    from app.infrastructure.database.models import Report, ReportShare, User

    a, b = api.resolved_incident(), api.resolved_incident()
    assert api.call("GET", "/incidents", "field_officer").json()["items"] == []
    assert api.call("GET", f"/incidents/{a['id']}", "field_officer").status_code == 404
    fo = db.scalar(select(User).where(User.external_subject == "field_officer"))
    op = db.scalar(select(User).where(User.external_subject == "operator"))
    rep = Report(incident_id=a["id"], scenario="crowd", summary="s")
    db.add(rep)
    db.flush()
    db.add(ReportShare(report_id=rep.id, incident_id=a["id"], shared_with=fo.id, shared_by=op.id))
    db.commit()
    ids = [i["id"] for i in api.call("GET", "/incidents", "field_officer").json()["items"]]
    assert ids == [a["id"]]
    assert api.call("GET", f"/incidents/{b['id']}", "field_officer").status_code == 404


def test_db_check_constraints(db):
    db.add(Incident(status="bogus"))
    with pytest.raises(IntegrityError):
        db.commit()
    db.rollback()
    db.add(Incident(status="received", latitude=100.0, longitude=0.0))
    with pytest.raises(IntegrityError):
        db.commit()
    db.rollback()
    inc = Incident(status="received")
    db.add(inc)
    db.flush()
    db.add(Observation(incident_id=inc.id, observation_type="x", confidence=1.5))
    with pytest.raises(IntegrityError):
        db.commit()
