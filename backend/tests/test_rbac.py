import pytest

from app.core import permissions as p
from app.infrastructure.database.models import User

# docs/security-privacy.md section 2 (Admin is configurable: minimal by default).
EXPECTED = {
    "operator": {p.INCIDENT_VIEW, p.INCIDENT_CREATE, p.INCIDENT_CORRECT_LOCATION, p.DISPATCH_INITIATE, p.REPORT_VIEW, p.AUDIT_VIEW_LIMITED},
    "field_officer": {p.INCIDENT_VIEW, p.INPUT_SUBMIT_REPORT, p.REPORT_VIEW},
    "supervisor": {p.INCIDENT_VIEW, p.INCIDENT_CREATE, p.INCIDENT_CORRECT_LOCATION, p.DISPATCH_INITIATE, p.REPORT_VIEW, p.APPROVAL_DECIDE, p.AUDIT_VIEW_ALL},
    "admin": {p.INCIDENT_VIEW, p.REPORT_VIEW, p.AUDIT_VIEW_ALL, p.USER_MANAGE},
}
ALL = {v for k, v in vars(p).items() if k.isupper() and isinstance(v, str) and "." in v}
DENIED_FOR = {
    "field_officer": {p.INCIDENT_CREATE, p.INCIDENT_CORRECT_LOCATION, p.DISPATCH_INITIATE, p.APPROVAL_DECIDE, p.AUDIT_VIEW_ALL, p.AUDIT_VIEW_LIMITED, p.USER_MANAGE},
    "operator": {p.APPROVAL_DECIDE, p.USER_MANAGE, p.AUDIT_VIEW_ALL},
    "supervisor": {p.USER_MANAGE},
    "admin": {p.APPROVAL_DECIDE, p.DISPATCH_INITIATE, p.INCIDENT_CREATE, p.INCIDENT_CORRECT_LOCATION},
}


@pytest.mark.parametrize("role", list(EXPECTED))
def test_matrix(role):
    u = User(role=role)
    granted = {perm for perm in ALL if p.has_permission(u, perm)}
    assert EXPECTED[role] <= granted
    assert not (DENIED_FOR[role] & granted)


def test_unknown_role_denied_by_default():
    assert not any(p.has_permission(User(role="mystery"), perm) for perm in ALL)


def test_admin_configurable(make_api):
    api = make_api(ADMIN_EXTRA_PERMISSIONS="dispatch.view")
    assert p.has_permission(User(role="admin"), "dispatch.view")


@pytest.mark.parametrize("role,method,path,body,expected", [
    ("field_officer", "POST", "/incidents", {"reported_location_text": "x"}, 403),
    ("admin", "POST", "/incidents", {"reported_location_text": "x"}, 403),
    ("field_officer", "GET", "/audit-events", None, 403),
    ("operator", "GET", "/audit-events", None, 200),
    ("supervisor", "GET", "/audit-events", None, 200),
    ("admin", "GET", "/audit-events", None, 200),
    ("field_officer", "POST", "/inputs/reports", {"transcript": "crowd near gate"}, 202),
    ("admin", "POST", "/inputs/reports", {"transcript": "crowd near gate"}, 403),
    ("operator", "GET", "/incidents", None, 200),
    ("field_officer", "GET", "/incidents", None, 200),
])
def test_http_matrix(api, role, method, path, body, expected):
    r = api.call(method, path, role, json=body) if body is not None else api.call(method, path, role)
    assert r.status_code == expected, r.text


def test_denied_creates_audit_event(api):
    from sqlalchemy import select

    from app.infrastructure.database.models import AuditEvent
    from app.infrastructure.database.session import new_session

    api.call("POST", "/incidents", "field_officer", json={"reported_location_text": "x"})
    db = new_session()
    rows = db.scalars(select(AuditEvent).where(AuditEvent.result == "denied", AuditEvent.action == "incident.create")).all()
    assert len(rows) == 1 and rows[0].actor_user_id is not None and rows[0].correlation_id
    db.close()
