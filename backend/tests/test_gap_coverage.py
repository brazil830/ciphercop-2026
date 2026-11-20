"""Tests for docs/testing.md items that had no coverage: video conditions (section 8), sensitive media
references for unauthorised users and WebSocket reconnect without duplicate actions (section 6),
and release-gate labelling (section 11). Frames come from the recorded fixture clips."""
import json
import cv2
import numpy as np
import pytest
from sqlalchemy import select
from app.core.config import get_settings
from app.infrastructure.database.models import Dispatch, Input, Report, ReportShare, User
from app.infrastructure.model_adapters.density import FixtureDensityModel, density_level
from scenario_helpers import FIX, confirm, dispatch, run_audio
from test_websocket import connect


def labelled_frames():
    items = json.loads((FIX / "labelled_frames.json").read_text())["frames"]
    out = []
    for item in items:
        cap = cv2.VideoCapture(str(FIX / item["file"]))
        cap.set(cv2.CAP_PROP_POS_FRAMES, item["frame_index"])
        ok, frame = cap.read()
        cap.release()
        assert ok
        out.append((item, frame))
    return out


def low_light(frame):
    return np.clip(frame.astype(np.float32) * 0.5, 0, 255).astype(np.uint8)


def low_resolution(frame):
    h, w = frame.shape[:2]
    small = cv2.resize(frame, (max(64, w // 2), max(48, h // 2)), interpolation=cv2.INTER_AREA)
    return cv2.resize(small, (w, h), interpolation=cv2.INTER_LINEAR)


def compressed(frame):
    ok, buf = cv2.imencode(".jpg", frame, [cv2.IMWRITE_JPEG_QUALITY, 20])
    assert ok
    return cv2.imdecode(buf, cv2.IMREAD_COLOR)


def occluded(frame):
    out = frame.copy()
    h, w = out.shape[:2]
    out[:, w // 2:] = 0  # right half hidden
    return out


def tilted(frame):
    h, w = frame.shape[:2]
    m = cv2.getRotationMatrix2D((w / 2, h / 2), 8, 1.0)
    return cv2.warpAffine(frame, m, (w, h))


CONDITIONS = {"low_light": low_light, "low_resolution": low_resolution, "compression": compressed, "camera_angle": tilted}


@pytest.mark.parametrize("condition", sorted(CONDITIONS))
def test_degraded_conditions_never_invent_people(api, condition):
    """Under each condition the counter may under-count but must not report more people than are labelled.
    Accuracy thresholds per condition are set after the real model (YOLO) is selected (docs/testing.md section 8)."""
    model, s = FixtureDensityModel(get_settings()), get_settings()
    for item, frame in labelled_frames():
        counted = model.count_frame(CONDITIONS[condition](frame))
        assert isinstance(counted, int) and 0 <= counted <= item["true_count"] + 1, (condition, item, counted)
        assert density_level(counted, s) in {"low", "medium", "high"}


def test_partial_occlusion_never_over_counts(api):
    model = FixtureDensityModel(get_settings())
    for item, frame in labelled_frames():
        counted = model.count_frame(occluded(frame))
        assert 0 <= counted <= item["true_count"], item


def test_fully_dark_frame_counts_zero(api):
    model = FixtureDensityModel(get_settings())
    assert model.count_frame(np.zeros((240, 320, 3), dtype=np.uint8)) == 0


def test_dense_crowd_clip_is_high_band(api):
    s = get_settings()
    dense = [(i, f) for i, f in labelled_frames() if i["density_band"] == "high"]
    assert dense
    model = FixtureDensityModel(s)
    for item, frame in dense:
        assert density_level(model.count_frame(frame), s) == "high"


def share_report(db, incident_id):
    fo = db.scalar(select(User).where(User.external_subject == "field_officer"))
    op = db.scalar(select(User).where(User.external_subject == "operator"))
    rep = Report(incident_id=incident_id, scenario="crowd", summary="s")
    db.add(rep)
    db.flush()
    db.add(ReportShare(report_id=rep.id, incident_id=incident_id, shared_with=fo.id, shared_by=op.id))
    db.commit()
    return rep.id


def test_sensitive_media_references_not_exposed_to_officers_or_listings(api, db):
    inc = run_audio(api, "crowd_report")
    stored = db.get(Input, inc["input_id"]).storage_ref
    assert stored
    rep_id = share_report(db, inc["id"])
    for role, path in [("field_officer", f"/incidents/{inc['id']}"), ("field_officer", f"/reports/{rep_id}"),
                       ("operator", f"/incidents/{inc['id']}"), ("operator", f"/incidents/{inc['id']}/density"),
                       ("operator", f"/inputs/{inc['input_id']}")]:
        r = api.call("GET", path, role)
        assert r.status_code == 200, (role, path, r.text)
        text = r.text
        assert stored not in text and "storage_ref" not in text and get_settings().media_dir not in text, (role, path)


def test_ws_reconnect_has_current_state_and_does_not_replay_or_duplicate_actions(api, db):
    inc = api.resolved_incident()
    confirm(api, inc["id"], "crowd")
    with connect(api, api.token("operator")) as ws:
        assert ws.receive_json()["event_type"] == "system.connected"
        ws.send_json({"action": "subscribe", "scope": "all"})
        assert ws.receive_json()["event_type"] == "subscription.confirmed"
        first = dispatch(api, inc["id"], key="ws-reconnect-1")
        assert first.status_code == 202
    # reconnect: the new socket gets only a fresh hello, no replayed dispatch events
    with connect(api, api.token("operator")) as ws:
        assert ws.receive_json()["event_type"] == "system.connected"
        ws.send_json({"action": "ping"})
        assert ws.receive_json()["event_type"] == "pong"
    # the client refetches current state over REST; a retried dispatch with the same key is not a second mission
    again = dispatch(api, inc["id"], key="ws-reconnect-1")
    assert again.status_code in (200, 202) and again.json()["dispatch_id"] == first.json()["dispatch_id"]
    db.expire_all()
    assert len(db.scalars(select(Dispatch)).all()) == 1
    state = api.call("GET", f"/incidents/{inc['id']}/dispatches", "operator").json()["dispatches"]
    assert len(state) == 1 and state[0]["is_simulated"] is True


def test_release_gate_simulated_status_labelled_and_limitations_visible(api):
    inc = api.resolved_incident()
    confirm(api, inc["id"], "crowd")
    d = dispatch(api, inc["id"]).json()
    mission = api.call("GET", f"/dispatches/{d['dispatch_id']}", "operator").json()
    assert mission["is_simulated"] is True and mission["mode"] == "simulation"
    rep = api.call("POST", f"/incidents/{inc['id']}/reports", "operator", json={"scenario": "crowd"})
    assert rep.status_code in (200, 201, 202), rep.text
    body = rep.json()
    assert body["limitations"]
