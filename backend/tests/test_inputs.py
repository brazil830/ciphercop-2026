import io
from pathlib import Path

from sqlalchemy import select

from app.core.config import get_settings
from app.infrastructure.database.models import Input


def wav(size=64) -> bytes:
    return b"RIFF" + (size).to_bytes(4, "little") + b"WAVE" + b"\0" * size


def upload(api, role="operator", name="radio.wav", data=None, ctype="audio/wav"):
    data = wav() if data is None else data
    return api.call("POST", "/inputs/audio", role, files={"file": (name, io.BytesIO(data), ctype)}, data={"incident_hint": "gate 4"})


def test_audio_upload_ok(api, db):
    r = upload(api)
    assert r.status_code == 202
    body = r.json()
    assert body["processing_status"] == "queued" and body["correlation_id"]
    inp = db.get(Input, body["input_id"])
    assert inp.source_type == "walkie_talkie" and inp.source_priority == 1
    stored = Path(get_settings().media_dir).resolve() / inp.storage_ref
    assert stored.exists() and stored.name != "radio.wav"


def test_audio_path_traversal_filename_neutralised(api, db):
    r = upload(api, name="../../../evil.wav")
    assert r.status_code == 202
    inp = db.get(Input, r.json()["input_id"])
    root = Path(get_settings().media_dir).resolve()
    stored = (root / inp.storage_ref).resolve()
    assert stored.is_relative_to(root) and "evil" not in stored.name
    assert inp.provenance["original_filename"] == "evil.wav"


def test_audio_type_validation(api):
    assert upload(api, name="x.exe", ctype="application/octet-stream").status_code == 422
    assert upload(api, name="x.wav", ctype="text/html").status_code == 422
    assert upload(api, name="x.wav", data=b"not a wav file at all").status_code == 422
    assert upload(api, name="empty.wav", data=b"").status_code in (422,)


def test_audio_oversized(api):
    r = upload(api, data=wav(2 * 1024 * 1024))  # limit is 1 MB in tests
    assert r.status_code == 413 and r.json()["error"]["code"] == "VALIDATION_ERROR"
    root = Path(get_settings().media_dir)
    assert not list(root.rglob("*.wav"))  # partial file removed


def test_audio_requires_permission(api):
    assert upload(api, role="field_officer").status_code == 403
    assert api.client.post("/api/v1/inputs/audio", files={"file": ("a.wav", wav(), "audio/wav")}).status_code == 401


def test_report_ignores_client_actor(api, db):
    r = api.call("POST", "/inputs/reports", "field_officer", json={"source": "walkie_talkie", "transcript": "Large crowd near the central bus stand.", "reported_by": "someone-else"})
    assert r.status_code == 202
    inp = db.get(Input, r.json()["input_id"])
    me = api.call("GET", "/users/me", "field_officer").json()["id"]
    assert inp.submitted_by == me and inp.provenance["submitted_by"] == me


def test_public_tip_unverified_priority_3(api, db):
    r = api.call("POST", "/inputs/public-tips", "operator", json={"text": "Possible congestion", "location_text": "central junction"})
    assert r.status_code == 202 and r.json()["verification_status"] == "unverified"
    inp = db.get(Input, r.json()["input_id"])
    assert inp.source_priority == 3 and inp.provenance["verification_status"] == "unverified"


def feed(api, uri, **kw):
    return api.call("POST", "/inputs/video-feeds", "operator", json={"source_type": "cctv", "label": "Camera 04", "stream_uri": uri, **kw})


def test_stream_allowlist(api, db):
    ok = feed(api, "rtsp://cam.example.test:554/live?token=abc", location={"latitude": 13.0, "longitude": 80.0})
    assert ok.status_code == 201
    assert "rtsp" not in ok.text and "cam.example.test" not in ok.text and "token" not in ok.text
    ref = db.get(Input, ok.json()["input_id"]).storage_ref
    assert ref == "rtsp://cam.example.test:554/live"
    assert feed(api, "rtsp://169.254.169.254/latest").status_code == 422
    assert feed(api, "rtsp://evil.example/x").status_code == 422
    assert feed(api, "http://cam.example.test/x").status_code == 422
    assert feed(api, "rtsp://admin:pw@cam.example.test/x").status_code == 422


def test_stream_secret_ref_and_files(api, tmp_path):
    assert feed(api, "secretref://cctv-04").status_code == 201
    assert feed(api, "secretref://bad value").status_code == 422
    fixtures = Path(get_settings().fixtures_dir)
    assert feed(api, "crowd.avi").status_code == 201
    assert feed(api, str(fixtures / "crowd.avi")).status_code == 201
    assert feed(api, "../outside.avi").status_code == 422
    assert feed(api, str(tmp_path / "other" / "x.avi")).status_code == 422
    assert feed(api, "crowd.txt").status_code == 422
    assert feed(api, "file:///etc/passwd").status_code == 422


def test_field_officer_cannot_register_feed(api):
    r = api.call("POST", "/inputs/video-feeds", "field_officer", json={"source_type": "cctv", "label": "c", "stream_uri": "secretref://x"})
    assert r.status_code == 403
    assert not api_inputs(api)


def api_inputs(api):
    from app.infrastructure.database.session import new_session

    db = new_session()
    try:
        return db.scalars(select(Input)).all()
    finally:
        db.close()
