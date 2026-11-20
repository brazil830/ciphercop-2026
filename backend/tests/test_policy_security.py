"""P2 (disabled by default / gated when enabled), scenario policy and security negative tests."""
import pytest
from sqlalchemy import inspect

from app.core.config import Settings, get_settings
from app.domain.scenario_policy import capabilities, face_match_possible, scenario_allows_face_match
from app.infrastructure.database.models import Dispatch, FaceMatchJob
from app.infrastructure.database.session import get_engine
from scenario_helpers import confirm, dispatch, run_audio, table_count

P2_ENV = {"FACE_MATCH_ENABLED": "true", "AUTHORISED_WATCHLISTS": "wl-test"}


def classified(api, audio, scenario):
    inc = run_audio(api, audio)
    confirm(api, inc["id"], scenario)
    return inc


def face_job(api, inc_id, approval_id="00000000-0000-0000-0000-000000000000", role="operator"):
    return api.call("POST", f"/incidents/{inc_id}/face-match-jobs", role, json={"approval_id": approval_id, "watchlist_reference": "wl-test"})


# ---- scenario policy -------------------------------------------------------------------------------------------

def test_policy_face_match_only_crime_scene_and_flag():
    on, off = Settings(face_match_enabled=True), Settings(face_match_enabled=False)
    assert face_match_possible("crime_scene", on) and not face_match_possible("crime_scene", off)
    for s in ("crowd", "protest", None, "anything"):
        assert not face_match_possible(s, on) and not scenario_allows_face_match(s)
    assert capabilities("crime_scene", on)["perimeter_suggestion"] and capabilities("crime_scene", on)["face_match_requires_supervisor_approval"]
    assert not capabilities("protest", on)["face_match_possible"]


def test_scenario_string_alone_cannot_enable_face_matching(api):
    inc = classified(api, "protest_report", "protest")
    r = api.call("POST", f"/incidents/{inc['id']}/classify", "operator", json={"scenario": "crime_scene", "operator_confirmed": True,
                                                                              "face_match": True})
    assert r.status_code == 422  # unknown field rejected
    assert not face_match_possible("crime_scene")  # flag still off


# ---- P2: disabled by default -----------------------------------------------------------------------------------

def test_p2_disabled_by_default(api):
    assert get_settings().face_match_enabled is False
    assert "face_match_jobs" not in inspect(get_engine()).get_table_names()
    inc = classified(api, "crime_scene_report", "crime_scene")
    assert face_job(api, inc["id"]).status_code == 404  # route not mounted
    assert api.call("POST", f"/incidents/{inc['id']}/approvals", "operator", json={"reason": "x"}).status_code == 404


# ---- P2: gated when enabled ------------------------------------------------------------------------------------

@pytest.mark.parametrize("audio,scenario", [("crowd_report", "crowd"), ("protest_report", "protest")])
def test_p2_01_02_face_match_rejected_for_crowd_and_protest(make_api, audio, scenario):
    api = make_api(**P2_ENV)
    inc = classified(api, audio, scenario)
    r = face_job(api, inc["id"])
    assert r.status_code == 409 and r.json()["error"]["code"] == "SCENARIO_NOT_ELIGIBLE"
    assert api.call("POST", f"/incidents/{inc['id']}/approvals", "operator", json={"reason": "x"}).json()["error"]["code"] == "SCENARIO_NOT_ELIGIBLE"
    assert table_count(FaceMatchJob) == 0


def test_p2_03_crime_scene_without_approval_is_approval_required(make_api):
    api = make_api(**P2_ENV)
    inc = classified(api, "crime_scene_report", "crime_scene")
    r = face_job(api, inc["id"])
    assert r.status_code == 409 and r.json()["error"]["code"] == "APPROVAL_REQUIRED" and table_count(FaceMatchJob) == 0


def test_p2_04_non_supervisor_cannot_decide_and_requester_cannot_self_approve(make_api):
    api = make_api(**P2_ENV)
    inc = classified(api, "crime_scene_report", "crime_scene")
    appr = api.call("POST", f"/incidents/{inc['id']}/approvals", "operator", json={"reason": "lead review"}).json()
    for role in ("operator", "field_officer", "admin"):
        r = api.call("POST", f"/approvals/{appr['approval_id']}/decision", role, json={"decision": "approved", "reason": "ok"})
        assert r.status_code == 403, role
    own = api.call("POST", f"/incidents/{inc['id']}/approvals", "supervisor", json={"reason": "self"}).json()
    assert api.call("POST", f"/approvals/{own['approval_id']}/decision", "supervisor", json={"decision": "approved", "reason": "me"}).status_code == 403
    assert face_job(api, inc["id"], appr["approval_id"]).json()["error"]["code"] == "APPROVAL_INVALID"
    assert table_count(FaceMatchJob) == 0


def test_p2_05_rejected_request_cannot_run(make_api):
    api = make_api(**P2_ENV)
    inc = classified(api, "crime_scene_report", "crime_scene")
    appr = api.call("POST", f"/incidents/{inc['id']}/approvals", "operator", json={"reason": "lead review"}).json()
    assert api.call("POST", f"/approvals/{appr['approval_id']}/decision", "supervisor", json={"decision": "rejected", "reason": "no"}).status_code == 200
    r = face_job(api, inc["id"], appr["approval_id"])
    assert r.status_code == 409 and r.json()["error"]["code"] == "APPROVAL_INVALID" and table_count(FaceMatchJob) == 0


def test_p2_06_approved_job_recorded_as_unverified_lead_only(make_api):
    api = make_api(**P2_ENV)
    inc = classified(api, "crime_scene_report", "crime_scene")
    appr = api.call("POST", f"/incidents/{inc['id']}/approvals", "operator", json={"reason": "lead review"}).json()
    api.call("POST", f"/approvals/{appr['approval_id']}/decision", "supervisor", json={"decision": "approved", "reason": "scope ok"})
    bad = api.call("POST", f"/incidents/{inc['id']}/face-match-jobs", "operator", json={"approval_id": appr["approval_id"], "watchlist_reference": "other"})
    assert bad.status_code == 403
    ok = face_job(api, inc["id"], appr["approval_id"])
    assert ok.status_code == 202 and "unverified" in ok.json()["note"] and ok.json()["status"] == "queued"


def test_kill_switch_disables_running_app(make_api, monkeypatch):
    api = make_api(**P2_ENV)
    inc = classified(api, "crime_scene_report", "crime_scene")
    assert api.call("POST", f"/incidents/{inc['id']}/approvals", "operator", json={"reason": "r"}).status_code == 201
    monkeypatch.setenv("FACE_MATCH_ENABLED", "false")
    get_settings.cache_clear()
    assert api.call("POST", f"/incidents/{inc['id']}/approvals", "operator", json={"reason": "r"}).status_code == 404
    assert face_job(api, inc["id"]).status_code == 404
    assert not face_match_possible("crime_scene")


# ---- security negatives ----------------------------------------------------------------------------------------

def test_role_elevation_via_json_is_rejected(api):
    for path, body in (("/incidents", {"role": "supervisor", "reported_location_text": "x"}),
                       ("/inputs/reports", {"transcript": "crowd", "role": "admin"}),
                       ("/inputs/public-tips", {"text": "t", "role": "admin"})):
        assert api.call("POST", path, "field_officer" if path != "/incidents" else "operator", json=body).status_code in (403, 422)
    inc = api.resolved_incident()
    assert api.call("POST", f"/incidents/{inc['id']}/reports", "operator", json={"scenario": "crowd", "role": "admin"}).status_code == 422
    assert api.call("POST", f"/incidents/{inc['id']}/dispatches", "field_officer", json={"mode": "simulation", "operator_confirmed": True,
                                                                                       "role": "operator"}).status_code in (403, 422)
    assert table_count(Dispatch) == 0


def test_fake_approved_flag_cannot_bypass_approval(make_api):
    api = make_api(**P2_ENV)
    inc = classified(api, "crime_scene_report", "crime_scene")
    r = api.call("POST", f"/incidents/{inc['id']}/face-match-jobs", "operator",
                 json={"approval_id": "x", "watchlist_reference": "wl-test", "approved": True})
    assert r.status_code == 422 and table_count(FaceMatchJob) == 0
    r2 = api.call("POST", f"/incidents/{inc['id']}/dispatches", "operator", json={"mode": "simulation", "approved": True})
    assert r2.status_code == 422


def test_user_cannot_access_incident_outside_assigned_scope(api):
    a, b = api.resolved_incident(), api.resolved_incident()
    rep = api.call("POST", f"/incidents/{a['id']}/reports", "operator", json={"scenario": "crowd"}).json()
    api.call("POST", f"/reports/{rep['report_id']}/share", "operator", json={"shared_with": ["field_officer"]})
    for path in (f"/incidents/{b['id']}", f"/incidents/{b['id']}/density", f"/incidents/{b['id']}/metrics", f"/incidents/{b['id']}/reports",
                 f"/incidents/{b['id']}/observations"):
        assert api.call("GET", path, "field_officer").status_code == 404, path
    assert api.call("GET", f"/incidents/{a['id']}/density", "field_officer").status_code == 200
    assert api.call("POST", f"/incidents/{a['id']}/analysis/density", "field_officer", json={}).status_code == 403


def test_idempotent_dispatch_replay_creates_one_mission(api):
    inc = api.resolved_incident()
    first = dispatch(api, inc["id"], key="key-1")
    again = dispatch(api, inc["id"], key="key-1")
    assert first.status_code == again.status_code == 202 and first.json()["dispatch_id"] == again.json()["dispatch_id"]
    assert again.headers.get("Idempotent-Replay") == "true" and table_count(Dispatch) == 1
    conflict = dispatch(api, inc["id"], key="key-1", target={"latitude": 13.1, "longitude": 80.3})
    assert conflict.status_code == 409 and conflict.json()["error"]["code"] == "IDEMPOTENCY_CONFLICT"
    assert table_count(Dispatch) == 1


def test_stream_credentials_never_returned_by_analysis_endpoints(api, monkeypatch):
    from app.services.video import FeedUnavailable
    from scenario_helpers import register_feed

    def offline(ref, settings):
        raise FeedUnavailable("cannot_open_source")

    monkeypatch.setattr("app.services.video._open", offline)  # no network in tests

    feed = register_feed(api, "rtsp://localhost:554/live?token=SECRET123")
    inc = api.resolved_incident()
    api.call("POST", f"/incidents/{inc['id']}/analysis/density", "operator", json={"input_id": feed})
    for path in (f"/incidents/{inc['id']}/density", f"/incidents/{inc['id']}/observations", f"/inputs/{feed}"):
        assert "SECRET123" not in api.call("GET", path, "operator").text and "rtsp://" not in api.call("GET", path, "operator").text
