"""Shared helpers for pipeline / scenario tests (fixtures only; no network, no heavy models)."""
import io
from pathlib import Path

from app.infrastructure.database.session import new_session

FIX = Path(__file__).resolve().parents[1] / "fixtures"
CENTRAL = (13.0827, 80.2707)


def audio_bytes(name: str) -> bytes:
    return (FIX / "audio" / f"{name}.wav").read_bytes()


def submit_audio(api, name: str, role: str = "operator", **form):
    return api.call("POST", "/inputs/audio", role, files={"file": (f"{name}.wav", io.BytesIO(audio_bytes(name)), "audio/wav")}, data=form)


def register_feed(api, ref: str, source_type: str = "cctv", **extra) -> str:
    r = api.call("POST", "/inputs/video-feeds", "operator", json={"source_type": source_type, "label": "Camera fixture", "stream_uri": ref, **extra})
    assert r.status_code == 201, r.text
    return r.json()["input_id"]


def run_audio(api, name: str, **form) -> dict:
    """Submit audio and return the incident detail after the (inline) pipeline ran."""
    r = submit_audio(api, name, **form)
    assert r.status_code == 202, r.text
    body = r.json()
    inc = api.call("GET", f"/incidents/{body['incident_id']}", "operator").json()
    inc["input_id"] = body["input_id"]
    return inc


def obs(inc: dict, kind: str) -> list[dict]:
    return [o for o in inc["observations"] if o["observation_type"] == kind]


def confirm(api, incident_id: str, scenario: str):
    r = api.call("POST", f"/incidents/{incident_id}/classify", "operator", json={"scenario": scenario, "operator_confirmed": True})
    assert r.status_code == 200, r.text
    return r.json()


def dispatch(api, incident_id: str, role: str = "operator", key: str | None = None, **body):
    body.setdefault("mode", "simulation")
    body.setdefault("operator_confirmed", True)
    headers = {"Idempotency-Key": key} if key else {}
    return api.call("POST", f"/incidents/{incident_id}/dispatches", role, json=body, headers=headers)


def table_count(model) -> int:
    from sqlalchemy import func, select

    db = new_session()
    try:
        return db.scalar(select(func.count()).select_from(model))
    finally:
        db.close()
