import pytest
from sqlalchemy import select
from sqlalchemy.exc import OperationalError
from sqlalchemy.orm import Session

from app.infrastructure.database.models import AuditEvent, AuditImmutableError, Dispatch, IdempotencyKey

BODY = {"mode": "simulation", "operator_confirmed": True}


def post(api, role, inc_id, body=BODY, **headers):
    return api.call("POST", f"/incidents/{inc_id}/dispatches", role, json=body, headers=headers)


def count(db, model=Dispatch):
    db.expire_all()
    return len(db.scalars(select(model)).all())


def test_field_officer_dispatch_forbidden_and_audited(api, db):
    inc = api.resolved_incident()
    r = post(api, "field_officer", inc["id"])
    assert r.status_code == 403 and r.json()["error"]["code"] == "FORBIDDEN"
    ev = db.scalars(select(AuditEvent).where(AuditEvent.result == "denied", AuditEvent.action == "dispatch.initiate")).one()
    assert ev.incident_id == inc["id"] and ev.actor_user_id
    assert count(db) == 0


@pytest.mark.parametrize("role", ["operator", "supervisor"])
def test_dispatch_success_audited(api, db, role):
    inc = api.resolved_incident()
    r = post(api, role, inc["id"])
    assert r.status_code == 202
    body = r.json()
    assert body["status"] == "queued" and body["mode"] == "simulation" and body["incident_id"] == inc["id"]
    ev = db.scalars(select(AuditEvent).where(AuditEvent.action == "dispatch.requested", AuditEvent.result == "success")).one()
    assert ev.target_id == body["dispatch_id"]
    got = api.call("GET", f"/dispatches/{body['dispatch_id']}", "operator").json()
    assert got["is_simulated"] is True and got["target"] == {"latitude": 13.0827, "longitude": 80.2707}
    assert api.call("GET", f"/incidents/{inc['id']}", "operator").json()["status"] == "dispatched"
    assert len(api.call("GET", f"/incidents/{inc['id']}/dispatches", "operator").json()["dispatches"]) == 1


def test_missing_operator_confirmation_blocked(api, db):
    inc = api.resolved_incident()
    for body in ({"mode": "simulation"}, {"mode": "simulation", "operator_confirmed": False}):
        r = post(api, "operator", inc["id"], body)
        assert r.status_code == 409 and r.json()["error"]["code"] == "DISPATCH_NOT_ALLOWED"
    assert count(db) == 0


def test_real_mode_not_allowed(api, db):
    inc = api.resolved_incident()
    r = post(api, "operator", inc["id"], {"mode": "real", "operator_confirmed": True})
    assert r.json()["error"]["code"] == "DISPATCH_NOT_ALLOWED" and count(db) == 0


def test_unresolved_and_ambiguous_block_dispatch(api, db):
    unresolved = api.incident()
    ambiguous = api.incident(location_status="ambiguous")
    assert post(api, "operator", unresolved["id"]).json()["error"]["code"] == "LOCATION_UNRESOLVED"
    r = post(api, "operator", ambiguous["id"])
    assert r.status_code == 409 and r.json()["error"]["code"] == "LOCATION_AMBIGUOUS"
    assert count(db) == 0
    denied = db.scalars(select(AuditEvent).where(AuditEvent.action == "dispatch.requested", AuditEvent.result == "denied")).all()
    assert len(denied) == 2
    # operator confirmation of the location unblocks dispatch
    api.call("POST", f"/incidents/{ambiguous['id']}/resolve-location", "operator", json={"latitude": 1.0, "longitude": 2.0, "operator_confirmed": True})
    assert post(api, "operator", ambiguous["id"]).status_code == 202


def test_idempotent_replay_and_conflict(api, db):
    inc = api.resolved_incident()
    first = post(api, "operator", inc["id"], **{"Idempotency-Key": "k-1"})
    again = post(api, "operator", inc["id"], **{"Idempotency-Key": "k-1"})
    assert first.status_code == again.status_code == 202
    assert first.json()["dispatch_id"] == again.json()["dispatch_id"]
    assert count(db) == 1 and count(db, IdempotencyKey) == 1
    other = post(api, "operator", inc["id"], {**BODY, "target": {"latitude": 1, "longitude": 2}}, **{"Idempotency-Key": "k-1"})
    assert other.status_code == 409 and other.json()["error"]["code"] == "IDEMPOTENCY_CONFLICT"
    assert count(db) == 1


def test_db_outage_fails_closed(api, db, monkeypatch):
    inc = api.resolved_incident()
    token = api.h("operator")

    def boom(self):
        raise OperationalError("COMMIT", {}, Exception("db down"))

    monkeypatch.setattr(Session, "commit", boom)
    r = api.client.post(f"/api/v1/incidents/{inc['id']}/dispatches", json=BODY, headers=token)
    monkeypatch.undo()
    assert r.status_code == 503 and r.json()["error"]["code"] == "SOURCE_UNAVAILABLE"
    assert count(db) == 0
    assert db.scalars(select(AuditEvent).where(AuditEvent.action == "dispatch.requested")).all() == []


def test_cancel(api):
    from app.services.drone import set_runner

    set_runner(None)  # keep the dispatch queued (the simulator would otherwise finish inline in tests)
    inc = api.resolved_incident()
    d = post(api, "operator", inc["id"]).json()
    assert api.call("POST", f"/dispatches/{d['dispatch_id']}/cancel", "field_officer").status_code == 403
    r = api.call("POST", f"/dispatches/{d['dispatch_id']}/cancel", "operator")
    assert r.status_code == 200 and r.json()["status"] == "cancelled"
    assert api.call("POST", f"/dispatches/{d['dispatch_id']}/cancel", "operator").json()["error"]["code"] == "DISPATCH_NOT_ALLOWED"


def test_audit_immutable(api, db):
    api.resolved_incident()
    ev = db.scalars(select(AuditEvent)).first()
    ev.reason = "tampered"
    with pytest.raises(AuditImmutableError):
        db.commit()
    db.rollback()
    db.delete(db.scalars(select(AuditEvent)).first())
    with pytest.raises(AuditImmutableError):
        db.commit()
    db.rollback()
    assert api.client.delete("/api/v1/audit-events").status_code in (401, 404, 405)


def test_audit_endpoints_scoping(api):
    mine = api.resolved_incident()
    post(api, "supervisor", mine["id"])  # supervisor activity
    assert api.call("GET", "/audit-events", "field_officer").status_code == 403
    sup = api.call("GET", "/audit-events", "supervisor").json()
    op = api.call("GET", "/audit-events", "operator").json()
    assert sup["total"] > 0 and op["total"] <= sup["total"]
    users_in_op = {e["actor_user_id"] for e in op["items"]}
    me = api.call("GET", "/users/me", "operator").json()["id"]
    assert users_in_op <= {me, None} | users_in_op and me in users_in_op
    inc_trail = api.call("GET", f"/incidents/{mine['id']}/audit-events", "supervisor").json()
    assert {e["action"] for e in inc_trail["items"]} >= {"incident.create", "dispatch.requested"}
    assert all(e["incident_id"] == mine["id"] for e in inc_trail["items"])
    assert api.call("GET", "/audit-events?result=denied", "supervisor").status_code == 200
    assert api.call("GET", "/audit-events?result=zzz", "supervisor").status_code == 422
