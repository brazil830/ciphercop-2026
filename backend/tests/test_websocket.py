import pytest
from sqlalchemy import select
from starlette.websockets import WebSocketDisconnect

from app.infrastructure.database.models import AuditEvent, Report, ReportShare, User

ENVELOPE = {"event_id", "event_type", "occurred_at", "correlation_id", "incident_id", "payload"}


def connect(api, token):
    return api.client.websocket_connect(f"/api/v1/ws?token={token}")


def test_invalid_or_missing_token_rejected(api):
    for url in ("/api/v1/ws", "/api/v1/ws?token=garbage"):
        with pytest.raises(WebSocketDisconnect):
            with api.client.websocket_connect(url):
                pass


def test_valid_token_receives_connected_and_incident_events(api):
    with connect(api, api.token("operator")) as ws:
        hello = ws.receive_json()
        assert hello["event_type"] == "system.connected" and set(hello) == ENVELOPE
        ws.send_json({"action": "subscribe", "scope": "all"})
        assert ws.receive_json()["event_type"] == "subscription.confirmed"
        inc = api.resolved_incident()
        evt = ws.receive_json()
        assert evt["event_type"] == "incident.created" and evt["incident_id"] == inc["id"] and set(evt) == ENVELOPE
        assert "latitude" not in str(evt["payload"])  # no sensitive/location payloads
        ws.send_json({"action": "ping"})
        assert ws.receive_json()["event_type"] == "pong"


def test_revoked_token_cannot_connect(api):
    token = api.token("operator")
    api.client.delete("/api/v1/auth/session", headers={"Authorization": f"Bearer {token}"})
    with pytest.raises(WebSocketDisconnect):
        with connect(api, token):
            pass


def test_field_officer_scope_matches_rest(api, db):
    shared, other = api.resolved_incident(), api.resolved_incident()
    fo = db.scalar(select(User).where(User.external_subject == "field_officer"))
    op = db.scalar(select(User).where(User.external_subject == "operator"))
    rep = Report(incident_id=shared["id"], scenario="crowd", summary="s")
    db.add(rep)
    db.flush()
    db.add(ReportShare(report_id=rep.id, incident_id=shared["id"], shared_with=fo.id, shared_by=op.id))
    db.commit()
    with connect(api, api.token("field_officer")) as ws:
        ws.receive_json()
        ws.send_json({"action": "subscribe", "scope": "all"})
        assert ws.receive_json()["event_type"] == "subscription.denied"
        ws.send_json({"action": "subscribe", "incident_id": other["id"]})
        assert ws.receive_json()["event_type"] == "subscription.denied"
        ws.send_json({"action": "subscribe", "incident_id": shared["id"]})
        assert ws.receive_json()["event_type"] == "subscription.confirmed"
        api.call("PATCH", f"/incidents/{other['id']}", "operator", json={"reported_location_text": "x"})
        api.call("PATCH", f"/incidents/{shared['id']}", "operator", json={"reported_location_text": "y"})
        evt = ws.receive_json()
        assert evt["incident_id"] == shared["id"] and evt["event_type"] == "incident.updated"
    denied = db.scalars(select(AuditEvent).where(AuditEvent.action == "ws.subscribe", AuditEvent.result == "denied")).all()
    assert len(denied) == 2


def test_bad_messages_do_not_crash(api):
    with connect(api, api.token("operator")) as ws:
        ws.receive_json()
        ws.send_json({"action": "bogus"})
        assert ws.receive_json()["event_type"] == "error"
        ws.send_json([1, 2])
        assert ws.receive_json()["event_type"] == "error"
