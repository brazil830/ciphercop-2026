from datetime import datetime, timedelta, timezone
from pathlib import Path

from sqlalchemy import create_engine, inspect, select

from app.core.config import get_settings
from app.infrastructure.database.models import Approval
from app.infrastructure.database.session import new_session
from app.main import run_migrations


def test_face_matching_disabled_by_default(api):
    inc = api.resolved_incident()
    assert get_settings().face_match_enabled is False
    assert api.call("POST", f"/incidents/{inc['id']}/approvals", "operator", json={"reason": "x"}).status_code == 404
    assert api.call("POST", f"/incidents/{inc['id']}/face-match-jobs", "operator", json={"approval_id": "a", "watchlist_reference": "w"}).status_code == 404
    assert api.call("GET", "/approvals/abc", "supervisor").status_code == 404
    paths = api.client.get("/api/v1/openapi.json").json()["paths"]
    assert not any("face-match" in p or "approvals" in p for p in paths)
    assert "face_match_jobs" not in inspect(new_session().get_bind()).get_table_names()


def _crime_scene(api):
    inc = api.resolved_incident()
    api.call("POST", f"/incidents/{inc['id']}/classify", "operator", json={"scenario": "crime_scene", "operator_confirmed": True})
    return inc


def _job(api, inc_id, approval_id, wl="wl-1", role="operator"):
    return api.call("POST", f"/incidents/{inc_id}/face-match-jobs", role, json={"approval_id": approval_id, "watchlist_reference": wl})


def test_face_match_flow_and_guards(make_api):
    api = make_api(FACE_MATCH_ENABLED="true", AUTHORISED_WATCHLISTS="wl-1")
    assert "face_match_jobs" in inspect(new_session().get_bind()).get_table_names()
    crowd = api.resolved_incident()
    api.call("POST", f"/incidents/{crowd['id']}/classify", "operator", json={"scenario": "crowd", "operator_confirmed": True})
    # crowd / protest can never reach face matching, even by direct API call
    r = api.call("POST", f"/incidents/{crowd['id']}/approvals", "operator", json={"reason": "r"})
    assert r.status_code == 409 and r.json()["error"]["code"] == "SCENARIO_NOT_ELIGIBLE"
    r = _job(api, crowd["id"], "00000000-0000-0000-0000-000000000000")
    assert r.json()["error"]["code"] == "SCENARIO_NOT_ELIGIBLE"
    api.call("POST", f"/incidents/{crowd['id']}/classify", "operator", json={"scenario": "protest", "operator_confirmed": True})
    assert _job(api, crowd["id"], "x").json()["error"]["code"] == "SCENARIO_NOT_ELIGIBLE"

    inc = _crime_scene(api)
    assert _job(api, inc["id"], "nope").json()["error"]["code"] == "APPROVAL_REQUIRED"
    ap = api.call("POST", f"/incidents/{inc['id']}/approvals", "operator", json={"reason": "scene"}).json()
    assert ap["status"] == "pending"
    assert _job(api, inc["id"], ap["approval_id"]).json()["error"]["code"] == "APPROVAL_INVALID"  # still pending
    # requester cannot approve; operators cannot decide at all
    assert api.call("POST", f"/approvals/{ap['approval_id']}/decision", "operator", json={"decision": "approved", "reason": "me"}).status_code == 403
    sup_req = api.call("POST", f"/incidents/{inc['id']}/approvals", "supervisor", json={"reason": "own"}).json()
    r = api.call("POST", f"/approvals/{sup_req['approval_id']}/decision", "supervisor", json={"decision": "approved", "reason": "self"})
    assert r.status_code == 403
    r = api.call("POST", f"/approvals/{ap['approval_id']}/decision", "supervisor", json={"decision": "approved", "reason": "authorised scope"})
    assert r.status_code == 200 and r.json()["status"] == "approved"
    assert _job(api, inc["id"], ap["approval_id"], wl="unlisted").status_code == 403
    ok = _job(api, inc["id"], ap["approval_id"])
    assert ok.status_code == 202 and ok.json()["status"] == "queued"
    # another user's approval cannot be used
    assert _job(api, inc["id"], ap["approval_id"], role="supervisor").json()["error"]["code"] == "APPROVAL_INVALID"
    # expired approval is rejected
    db = new_session()
    row = db.scalar(select(Approval).where(Approval.id == ap["approval_id"]))
    row.expires_at = datetime.now(timezone.utc) - timedelta(minutes=1)
    db.commit()
    db.close()
    assert _job(api, inc["id"], ap["approval_id"]).json()["error"]["code"] == "APPROVAL_INVALID"


def test_kill_switch(make_api):
    api = make_api(FACE_MATCH_ENABLED="true", AUTHORISED_WATCHLISTS="wl-1")
    inc = _crime_scene(api)
    assert api.call("POST", f"/incidents/{inc['id']}/approvals", "operator", json={"reason": "r"}).status_code == 201
    get_settings().face_match_enabled = False  # kill switch flipped on a running app
    assert api.call("POST", f"/incidents/{inc['id']}/approvals", "operator", json={"reason": "r"}).status_code == 404
    assert _job(api, inc["id"], "x").status_code == 404


def test_alembic_upgrade_on_sqlite(tmp_path, monkeypatch):
    url = f"sqlite:///{(tmp_path / 'mig.db').as_posix()}"
    monkeypatch.setenv("FACE_MATCH_ENABLED", "false")
    get_settings.cache_clear()
    run_migrations(url)
    insp = inspect(create_engine(url))
    names = set(insp.get_table_names())
    expected = {"users", "incidents", "inputs", "observations", "density_estimates", "dispatches", "telemetry_points", "reports",
                "approvals", "audit_events", "idempotency_keys", "report_shares", "revoked_tokens", "alembic_version"}
    assert expected <= names and "face_match_jobs" not in names
    assert {i["name"] for i in insp.get_indexes("incidents")} >= {"incidents_status_created_idx"}
    get_settings.cache_clear()


def test_postgis_branch_present():
    src = (Path(__file__).resolve().parents[1] / "migrations" / "versions" / "0001_initial_schema.py").read_text()
    assert 'dialect.name == "postgresql"' in src
    assert "CREATE EXTENSION IF NOT EXISTS postgis" in src and "geography(Point,4326)" in src and "USING GIST" in src
