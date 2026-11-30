from types import SimpleNamespace

import pytest
from sqlalchemy import select
from sqlalchemy.dialects import sqlite
from starlette.websockets import WebSocketDisconnect

from app.api.routes.audit import _apply_audit_scope
from app.core.auth import (
    PBKDF2_ITERATIONS,
    WsTicketStore,
    _dummy_hash,
    verify_password_or_dummy,
)
from app.core.middleware import build_security_headers
from app.infrastructure.database.models import AuditEvent, Incident, User


def test_dummy_hash_matches_pbkdf2_iterations():
    dummy = _dummy_hash()
    scheme, iterations, _, _ = dummy.split("$")
    assert scheme == "pbkdf2_sha256"
    assert int(iterations) == PBKDF2_ITERATIONS
    assert PBKDF2_ITERATIONS == 240_000
    assert verify_password_or_dummy("wrong-password", None) is False


def test_ws_ticket_single_use_and_expiry():
    store = WsTicketStore()
    ticket, _ = store.issue("user-op-1", ttl_seconds=30)
    assert ticket
    assert store.consume(ticket) == "user-op-1"
    # Single-use: second consume fails
    assert store.consume(ticket) is None
    assert store.consume("unknown-ticket") is None

    expired_ticket, _ = store.issue("user-op-2", ttl_seconds=0)
    assert store.consume(expired_ticket) is None


def test_security_headers_builder():
    api_headers = build_security_headers("/api/v1/incidents", is_https=False)
    assert api_headers["X-Content-Type-Options"] == "nosniff"
    assert api_headers["X-Frame-Options"] == "DENY"
    assert api_headers["Referrer-Policy"] == "strict-origin-when-cross-origin"
    assert "camera=()" in api_headers["Permissions-Policy"]
    assert "worker-src 'self' blob:" in api_headers["Content-Security-Policy"]
    assert "https://maps.googleapis.com" in api_headers["Content-Security-Policy"]
    assert "Strict-Transport-Security" not in api_headers

    docs_headers = build_security_headers("/api/v1/docs", is_https=True)
    assert "Content-Security-Policy" not in docs_headers
    assert docs_headers["Strict-Transport-Security"].startswith("max-age=31536000")


def test_incident_audit_scope_enforced_for_limited_role():
    op = SimpleNamespace(id="op-user-1", role="operator")
    sup = SimpleNamespace(id="sup-user-1", role="supervisor")
    adm = SimpleNamespace(id="adm-user-1", role="admin")

    op_sql = str(_apply_audit_scope(select(AuditEvent), op).compile(dialect=sqlite.dialect()))
    sup_sql = str(_apply_audit_scope(select(AuditEvent), sup).compile(dialect=sqlite.dialect()))
    adm_sql = str(_apply_audit_scope(select(AuditEvent), adm).compile(dialect=sqlite.dialect()))

    assert "audit_events.actor_user_id =" in op_sql
    assert "incidents.created_by =" in op_sql
    assert "incidents.created_by" not in sup_sql
    assert "incidents.created_by" not in adm_sql


def test_http_response_includes_security_headers(api):
    res = api.client.get("/api/v1/health")
    assert res.status_code == 200
    assert res.headers.get("X-Content-Type-Options") == "nosniff"
    assert res.headers.get("X-Frame-Options") == "DENY"
    assert res.headers.get("Referrer-Policy") == "strict-origin-when-cross-origin"
    assert "Content-Security-Policy" in res.headers


def test_ws_ticket_endpoint_and_single_use_websocket_handshake(api):
    # Unauthenticated ticket request is rejected
    unauth = api.client.post("/api/v1/auth/ws-ticket")
    assert unauth.status_code == 401

    res = api.call("POST", "/auth/ws-ticket", "operator")
    assert res.status_code == 200
    body = res.json()
    ticket = body["ticket"]
    assert ticket
    assert "expires_at" in body

    with api.client.websocket_connect(f"/api/v1/ws?ticket={ticket}") as ws:
        hello = ws.receive_json()
        assert hello["event_type"] == "system.connected"

    # Reusing the same single-use ticket must be rejected
    with pytest.raises(WebSocketDisconnect):
        with api.client.websocket_connect(f"/api/v1/ws?ticket={ticket}"):
            pass


def test_incident_audit_endpoint_filters_other_actor_events_for_operator(api):
    inc = api.incident(role="supervisor", reported_location_text="Supervisor Created Incident")

    # Operator (audit.view_limited) should not see supervisor-only audit events on an incident created by supervisor
    op_audit = api.call("GET", f"/incidents/{inc['id']}/audit-events", "operator")
    assert op_audit.status_code == 200
    assert op_audit.json()["items"] == []

    # Supervisor (audit.view_all) sees the event
    sup_audit = api.call("GET", f"/incidents/{inc['id']}/audit-events", "supervisor")
    assert sup_audit.status_code == 200
    assert len(sup_audit.json()["items"]) >= 1

