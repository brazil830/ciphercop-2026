"""P0-08..P0-12, P1-03..P1-06: simulated drone missions and scenario reports."""
import time

import pytest
from sqlalchemy import func, select

from app.infrastructure.database.models import AuditEvent, Dispatch, Input, Report, ReportShare, TelemetryPoint
from app.infrastructure.database.session import new_session
from app.services.drone.simulator import build_route
from scenario_helpers import confirm, dispatch, register_feed, run_audio, table_count

PHASES = ["takeoff", "en_route", "on_station", "returning", "completed"]


def audits(db, **filt):
    db.expire_all()
    q = select(AuditEvent)
    for k, v in filt.items():
        q = q.where(getattr(AuditEvent, k) == v)
    return db.scalars(q.order_by(AuditEvent.created_at)).all()


# ---- drone simulation ------------------------------------------------------------------------------------------

def test_route_is_deterministic_and_labelled_by_phase():
    a, b = build_route(13.0827, 80.2707), build_route(13.0827, 80.2707)
    assert a == b and list(a) == PHASES and a != build_route(13.1, 80.3)


def test_p0_08_simulated_mission_created_and_status_updates(api, db):
    inc = api.resolved_incident()
    r = dispatch(api, inc["id"])
    assert r.status_code == 202 and r.json()["is_simulated"] is True
    d = api.call("GET", f"/dispatches/{r.json()['dispatch_id']}", "operator").json()
    assert d["status"] == "completed" and d["is_simulated"] is True and d["model_name"] and d["started_at"] and d["completed_at"]
    tel = api.call("GET", f"/dispatches/{d['dispatch_id']}/telemetry", "operator").json()
    assert tel["is_simulated"] is True and [t["status"] for t in tel["telemetry"]][0] == "takeoff"
    assert {t["status"] for t in tel["telemetry"]} == set(PHASES)
    assert all(t["is_simulated"] and t["model_name"] and -180 <= t["geometry"]["coordinates"][0] <= 180 for t in tel["telemetry"])
    names = [a.action for a in audits(db, incident_id=inc["id"])]
    assert {"dispatch.requested", "dispatch.started", "dispatch.completed"} <= set(names)
    assert api.call("GET", f"/incidents/{inc['id']}", "operator").json()["status"] == "dispatched"


def test_p0_11_realtime_events_for_status_and_telemetry(api, monkeypatch):
    from app.core import events

    seen = []
    monkeypatch.setattr(events.bus, "publish", lambda e: seen.append(e))
    inc = api.resolved_incident()
    d = dispatch(api, inc["id"]).json()
    statuses = [e["payload"]["status"] for e in seen if e["event_type"] == "dispatch.status_changed"]
    assert statuses == PHASES
    types = [e["event_type"] for e in seen]
    assert types.count("drone.telemetry_updated") >= 9 and "dispatch.requested" in types and "density.updated" in types
    assert all(e["incident_id"] == inc["id"] and e["event_id"] and e["occurred_at"] for e in seen if e["event_type"].startswith(("dispatch", "drone")))
    assert all(e["payload"]["is_simulated"] for e in seen if e["event_type"] == "drone.telemetry_updated")
    assert d["dispatch_id"]


def test_aerial_feed_associated_and_analysed(api, db):
    inc = run_audio(api, "crowd_report")
    confirm(api, inc["id"], "crowd")
    dispatch(api, inc["id"])
    feeds = db.scalars(select(Input).where(Input.incident_id == inc["id"], Input.source_type == "drone_feed")).all()
    assert len(feeds) == 1 and feeds[0].provenance["is_simulated"] is True and feeds[0].storage_ref == "aerial_crowd.avi"
    est = api.call("GET", f"/incidents/{inc['id']}/density", "operator").json()["estimates"]
    drone = [e for e in est if e["source"] == "drone_feed"]
    assert len(drone) == 1 and drone[0]["is_simulated"] is True and drone[0]["model_name"] and drone[0]["density_level"] == "high"


def test_missing_aerial_fixture_does_not_fail_mission(api, monkeypatch, tmp_path):
    monkeypatch.setenv("FIXTURES_DIR", str(tmp_path))
    from app.core.config import get_settings

    get_settings.cache_clear()
    inc = api.resolved_incident()
    d = dispatch(api, inc["id"]).json()
    assert api.call("GET", f"/dispatches/{d['dispatch_id']}", "operator").json()["status"] == "completed"
    est = api.call("GET", f"/incidents/{inc['id']}/density", "operator").json()
    assert est["estimates"] == [] and est["source_status"][0]["state"] == "SOURCE_UNAVAILABLE"


def test_simulation_failure_sets_failed_with_reason(api, db, monkeypatch):
    import app.services.drone.simulator as sim

    def boom(*a, **k):
        raise RuntimeError("secret internal detail")

    monkeypatch.setattr(sim, "_write_point", boom)
    inc = api.resolved_incident()
    d = dispatch(api, inc["id"]).json()
    got = api.call("GET", f"/dispatches/{d['dispatch_id']}", "operator").json()
    assert got["status"] == "failed" and got["failure_reason"] == "simulation_error:RuntimeError" and "secret" not in got["failure_reason"]
    failed = [a for a in audits(db, incident_id=inc["id"]) if a.action == "dispatch.failed"]
    assert failed and failed[0].result == "failure"


def test_cancel_in_flight_stops_simulation(make_api):
    from app.workers import runner

    api = make_api(WORKERS_INLINE="false", DRONE_SIM_STEP_SECONDS="1.5")
    inc = api.resolved_incident()
    d = dispatch(api, inc["id"]).json()
    deadline = time.time() + 10
    while time.time() < deadline and api.call("GET", f"/dispatches/{d['dispatch_id']}", "operator").json()["status"] == "queued":
        time.sleep(0.05)
    c = api.call("POST", f"/dispatches/{d['dispatch_id']}/cancel", "operator")
    assert c.status_code == 200 and c.json()["status"] == "cancelled"
    assert runner.drain(15)
    final = api.call("GET", f"/dispatches/{d['dispatch_id']}", "operator").json()
    assert final["status"] == "cancelled"
    s = new_session()
    try:
        acts = [a.action for a in s.scalars(select(AuditEvent).where(AuditEvent.incident_id == inc["id"]))]
        assert "dispatch.cancelled" in acts and "dispatch.completed" not in acts
    finally:
        s.close()


def test_p0_09_field_officer_cannot_dispatch(api):
    inc = api.resolved_incident()
    r = dispatch(api, inc["id"], role="field_officer")
    assert r.status_code == 403 and r.json()["error"]["code"] == "FORBIDDEN"
    assert table_count(Dispatch) == 0


def test_p0_12_dispatch_requires_operator_confirmation(api):
    inc = api.resolved_incident()
    r = dispatch(api, inc["id"], operator_confirmed=False)
    assert r.status_code == 409 and r.json()["error"]["code"] == "DISPATCH_NOT_ALLOWED"
    assert api.call("POST", f"/incidents/{inc['id']}/dispatches", "operator", json={"mode": "simulation"}).status_code == 409
    assert table_count(Dispatch) == 0


def test_real_drone_mode_unavailable(api):
    inc = api.resolved_incident()
    r = dispatch(api, inc["id"], mode="real")
    assert r.status_code == 409 and table_count(Dispatch) == 0


# ---- reports ---------------------------------------------------------------------------------------------------

def full_flow(api, audio, scenario, clip="crowd.avi"):
    feed = register_feed(api, clip)
    inc = run_audio(api, audio, video_feed_id=feed)
    confirm(api, inc["id"], scenario)
    assert dispatch(api, inc["id"]).status_code == 202
    return inc


def make_report(api, inc_id, **body):
    r = api.call("POST", f"/incidents/{inc_id}/reports", "operator", json=body)
    assert r.status_code == 201, r.text
    return r.json()


def test_p0_10_crowd_report_findings_density_limitations_suggestions(api):
    inc = full_flow(api, "crowd_report", "crowd")
    rep = make_report(api, inc["id"])
    assert rep["scenario"] == "crowd" and "high" in rep["summary"] and rep["report_id"] and rep["created_at"]
    kinds = {f["type"] for f in rep["findings"]}
    assert {"location", "source_timeline", "density", "drone_mission", "observed_conditions"} <= kinds
    assert rep["density"]["estimates"] and rep["density"]["comparison_status"] is not None
    assert rep["limitations"] and any("estimate" in x for x in rep["limitations"]) and any("Simulated" in x for x in rep["limitations"])
    assert rep["suggested_response"] and all(s["advisory"] for s in rep["suggested_response"])
    dens = [f for f in rep["findings"] if f["type"] == "density"]
    assert all(f["evidence"] and f["is_simulated"] for f in dens)
    assert rep["annotations"] == []


def test_report_requires_scenario_and_permission(api):
    inc = api.resolved_incident()
    r = api.call("POST", f"/incidents/{inc['id']}/reports", "operator", json={})
    assert r.status_code == 409 and r.json()["error"]["code"] == "SCENARIO_NOT_ELIGIBLE"
    assert api.call("POST", f"/incidents/{inc['id']}/reports", "field_officer", json={"scenario": "crowd"}).status_code == 403
    assert make_report(api, inc["id"], scenario="crowd")["limitations"]  # limitations present even with no density/drone


def test_p1_03_protest_report_no_identification(api):
    inc = full_flow(api, "protest_report", "protest", "protest.avi")
    rep = make_report(api, inc["id"])
    assert rep["scenario"] == "protest" and any(f["type"] == "protest_context" for f in rep["findings"])
    text = str(rep).lower()
    assert "no individuals are identified" in text and "affiliation" in text
    assert not any(k in str(rep["findings"]).lower() for k in ("face", "watchlist", "identity of"))
    assert rep["annotations"] == []


def test_p1_04_crime_scene_perimeter_suggestion(api):
    inc = full_flow(api, "crime_scene_report", "crime_scene", "crime_scene.avi")
    rep = make_report(api, inc["id"])
    assert len(rep["annotations"]) == 1
    poly = rep["annotations"][0]
    ring = poly["geometry"]["coordinates"][0]
    assert poly["geometry"]["type"] == "Polygon" and ring[0] == ring[-1] and len(ring) > 8
    assert all(abs(p[0] - 80.2376) < 0.01 and abs(p[1] - 13.0674) < 0.01 for p in ring)  # [lon, lat] around Riverside Park Gate
    props = poly["properties"]
    assert props["for_officer_review"] is True and props["is_enforcement_instruction"] is False and props["source"] and "not a cordon" in props["note"]
    assert any(f["type"] == "scene_observations" for f in rep["findings"]) and any(f["type"] == "unresolved_details" for f in rep["findings"])
    assert any("not an enforcement instruction" in x for x in rep["limitations"])


def test_crime_scene_unresolved_location_proposes_no_perimeter(api):
    inc = api.incident(location_status="unresolved")
    rep = make_report(api, inc["id"], scenario="crime_scene")
    assert rep["annotations"] == [] and any(f["type"] == "perimeter_suggestion" and f["geojson"] is None for f in rep["findings"])
    assert any("not resolved" in x for x in rep["limitations"])


def test_p1_05_share_with_assigned_officer_only(api, db):
    inc = full_flow(api, "crime_scene_report", "crime_scene", "crime_scene.avi")
    rep, other = make_report(api, inc["id"]), make_report(api, inc["id"])
    rid = rep["report_id"]
    # not shared yet: officer cannot see the incident, report or list
    assert api.call("GET", f"/reports/{rid}", "field_officer").status_code == 404
    assert api.call("GET", f"/incidents/{inc['id']}", "field_officer").status_code == 404
    assert api.call("POST", f"/reports/{rid}/share", "field_officer", json={"shared_with": ["field_officer"]}).status_code == 403
    assert api.call("POST", f"/reports/{rid}/share", "operator", json={"shared_with": ["supervisor"]}).status_code == 422  # not a field officer
    assert api.call("POST", f"/reports/{rid}/share", "operator", json={"shared_with": ["no-such-user"]}).status_code == 422
    s = api.call("POST", f"/reports/{rid}/share", "operator", json={"shared_with": ["field_officer"]})
    assert s.status_code == 200 and len(s.json()["shared_with"]) == 1
    assert api.call("POST", f"/reports/{rid}/share", "operator", json={"shared_with": ["field_officer"]}).status_code == 200  # idempotent
    assert db.scalar(select(func.count()).select_from(ReportShare)) == 1
    got = api.call("GET", f"/reports/{rid}", "field_officer")
    assert got.status_code == 200 and got.json()["annotations"]
    assert api.call("GET", f"/reports/{other['report_id']}", "field_officer").status_code == 404  # only the shared report
    listed = api.call("GET", f"/incidents/{inc['id']}/reports", "field_officer").json()["reports"]
    assert [r["report_id"] for r in listed] == [rid]
    assert len(api.call("GET", f"/incidents/{inc['id']}/reports", "operator").json()["reports"]) == 2
    assert api.call("GET", f"/incidents/{inc['id']}", "field_officer").status_code == 200


def test_field_officer_cannot_read_reports_of_other_incident(api):
    a, b = full_flow(api, "crowd_report", "crowd"), api.resolved_incident()
    ra, rb = make_report(api, a["id"]), make_report(api, b["id"], scenario="crowd")
    api.call("POST", f"/reports/{ra['report_id']}/share", "operator", json={"shared_with": ["field_officer"]})
    assert api.call("GET", f"/reports/{rb['report_id']}", "field_officer").status_code == 404
    assert api.call("GET", f"/incidents/{b['id']}/reports", "field_officer").status_code == 404


def test_p1_06_audit_events_linked_to_incident(api, db):
    inc = full_flow(api, "crowd_report", "crowd")
    rep = make_report(api, inc["id"])
    api.call("POST", f"/reports/{rep['report_id']}/share", "operator", json={"shared_with": ["field_officer"]})
    names = {a.action for a in audits(db, incident_id=inc["id"])}
    assert {"dispatch.requested", "report.create", "report.share", "incident.classify"} <= names
    r = api.call("GET", f"/incidents/{inc['id']}/audit-events", "supervisor")
    assert r.status_code == 200 and {"dispatch.requested", "report.create", "report.share"} <= {e["action"] for e in r.json()["items"]}


def test_report_failure_keeps_records_and_retry_succeeds(api, db, monkeypatch):
    import app.api.routes.reports as routes

    inc = full_flow(api, "crowd_report", "crowd")
    real = routes.build_report
    calls = {"n": 0}

    def flaky(*a, **k):
        calls["n"] += 1
        if calls["n"] == 1:
            raise RuntimeError("template error")
        return real(*a, **k)

    monkeypatch.setattr(routes, "build_report", flaky)
    r = api.call("POST", f"/incidents/{inc['id']}/reports", "operator", json={})
    assert r.status_code == 500 and r.json()["error"]["code"] == "ANALYSIS_FAILED" and "template" not in r.text
    assert table_count(Report) == 0 and table_count(Dispatch) == 1 and table_count(TelemetryPoint) > 0  # records intact
    assert any(a.action == "report.create" and a.result == "failure" for a in audits(db, incident_id=inc["id"]))
    assert api.call("POST", f"/incidents/{inc['id']}/reports", "operator", json={}).status_code == 201
    assert table_count(Report) == 1


def test_report_created_event(api, monkeypatch):
    from app.core import events

    inc = full_flow(api, "crowd_report", "crowd")
    seen = []
    monkeypatch.setattr(events.bus, "publish", lambda e: seen.append(e))
    rep = make_report(api, inc["id"])
    assert [e["payload"]["report_id"] for e in seen if e["event_type"] == "report.created"] == [rep["report_id"]]


def test_report_get_unknown_and_unauthenticated(api):
    assert api.call("GET", "/reports/00000000-0000-0000-0000-000000000000", "operator").status_code == 404
    assert api.call("GET", "/reports/x").status_code == 401
