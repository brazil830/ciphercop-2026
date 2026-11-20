from datetime import datetime, timedelta, timezone

import jwt
from sqlalchemy import select

from app.core.config import get_settings
from app.core.errors import ERROR_CODES
from app.infrastructure.database.models import AuditEvent, User

from conftest import PASSWORDS


def test_unauthenticated_rejected_with_error_shape(api):
    r = api.call("GET", "/incidents")
    assert r.status_code == 401
    err = r.json()["error"]
    assert err["code"] == "UNAUTHENTICATED"
    assert set(err) == {"code", "message", "details", "request_id"}
    assert err["request_id"] == r.headers["X-Request-ID"]


def test_health_open(api):
    r = api.call("GET", "/health")
    assert r.status_code == 200 and r.json() == {"status": "ok"}


def test_login_and_me(api):
    r = api.call("GET", "/users/me", "supervisor")
    assert r.status_code == 200
    assert r.json()["role"] == "supervisor" and "approval.decide" in r.json()["permissions"]


def test_role_not_client_suppliable(api):
    r = api.client.post("/api/v1/auth/session", json={"username": "field_officer", "password": PASSWORDS["field_officer"], "role": "admin"})
    assert r.status_code == 422 and r.json()["error"]["code"] == "VALIDATION_ERROR"
    token = api.token("field_officer")
    claims = jwt.decode(token, options={"verify_signature": False})
    assert "role" not in claims
    # forging a role claim with a wrong key does not work
    forged = jwt.encode({**claims, "role": "admin"}, "wrong-key-wrong-key-wrong-key-12345", algorithm="HS256")
    r = api.client.get("/api/v1/users/me", headers={"Authorization": f"Bearer {forged}"})
    assert r.status_code == 401
    # a validly signed token still gets the role from the users table
    assert api.call("GET", "/users/me", "field_officer").json()["role"] == "field_officer"


def test_role_read_from_database_each_request(api, db):
    assert api.call("GET", "/users/me", "operator").json()["role"] == "operator"
    user = db.scalar(select(User).where(User.external_subject == "operator"))
    user.role = "field_officer"
    db.commit()
    assert api.call("GET", "/users/me", "operator").json()["role"] == "field_officer"


def test_expired_token(api, db):
    user = db.scalar(select(User).where(User.external_subject == "operator"))
    now = datetime.now(timezone.utc)
    token = jwt.encode(
        {"sub": user.id, "jti": "x1", "iat": int((now - timedelta(hours=2)).timestamp()), "exp": int((now - timedelta(hours=1)).timestamp())},
        get_settings().secret_key, algorithm="HS256",
    )
    r = api.client.get("/api/v1/incidents", headers={"Authorization": f"Bearer {token}"})
    assert r.status_code == 401 and r.json()["error"]["code"] == "UNAUTHENTICATED"


def test_logout_revokes_token(api):
    h = api.h("operator")
    assert api.client.delete("/api/v1/auth/session", headers=h).status_code == 204
    r = api.client.get("/api/v1/users/me", headers=h)
    assert r.status_code == 401


def test_bad_login_audited_and_generic(api, db):
    for user in ("operator", "nobody"):
        r = api.client.post("/api/v1/auth/session", json={"username": user, "password": "wrong"})
        assert r.status_code == 401 and r.json()["error"]["code"] == "UNAUTHENTICATED"
    denied = db.scalars(select(AuditEvent).where(AuditEvent.action == "auth.login", AuditEvent.result == "denied")).all()
    assert len(denied) == 2


def test_login_rate_limited(make_api):
    api = make_api(RATE_LIMIT_AUTH_PER_MIN=3)
    codes = [api.client.post("/api/v1/auth/session", json={"username": "x", "password": "y"}).status_code for _ in range(5)]
    assert codes[:3] == [401, 401, 401] and codes[3:] == [429, 429]


def test_error_shapes_and_codes(api):
    r404 = api.call("GET", "/incidents/not-a-real-id", "operator")
    assert r404.status_code == 404 and r404.json()["error"]["code"] == "RESOURCE_NOT_FOUND"
    r422 = api.call("POST", "/incidents", "operator", json={"latitude": 1})
    assert r422.status_code == 422 and r422.json()["error"]["code"] == "VALIDATION_ERROR"
    assert r422.json()["error"]["details"]["fields"]
    rid = "8f14e45f-ceea-467a-9575-9b1d3a7d2c11"
    r = api.call("GET", "/incidents", "operator", headers={"X-Request-ID": rid})
    assert r.headers["X-Request-ID"] == rid
    assert {"UNAUTHENTICATED", "FORBIDDEN", "LOCATION_UNRESOLVED", "LOCATION_AMBIGUOUS", "DISPATCH_NOT_ALLOWED", "APPROVAL_REQUIRED",
            "APPROVAL_INVALID", "SCENARIO_NOT_ELIGIBLE", "IDEMPOTENCY_CONFLICT", "RESOURCE_NOT_FOUND", "SOURCE_UNAVAILABLE",
            "ANALYSIS_FAILED", "VALIDATION_ERROR"} == ERROR_CODES


def test_cors_restricted(api):
    ok = api.client.options("/api/v1/incidents", headers={"Origin": "http://localhost:5173", "Access-Control-Request-Method": "GET"})
    assert ok.headers.get("access-control-allow-origin") == "http://localhost:5173"
    bad = api.client.options("/api/v1/incidents", headers={"Origin": "http://evil.example", "Access-Control-Request-Method": "GET"})
    assert "access-control-allow-origin" not in bad.headers


def test_log_redaction():
    import json
    import logging

    from app.core.logging import JsonFormatter

    rec = logging.LogRecord("t", logging.INFO, __file__, 1, "open rtsp://user:pw@10.0.0.1/cam password=hunter2 Bearer abc.def.ghi", (), None)
    rec.stream_uri = "rtsp://user:pw@host/x"
    rec.token = "abc"
    out = json.loads(JsonFormatter().format(rec))
    blob = json.dumps(out)
    for secret in ("user:pw", "hunter2", "abc.def.ghi", '"abc"'):
        assert secret not in blob
