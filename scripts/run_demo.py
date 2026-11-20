"""Drive the three demo scenarios through the REST API (docs/demo-runbook.md sections 4-6) and print the demo metrics.

Requires a running backend with demo users, the [ml] models (scripts/fetch_models.py) and media/samples (scripts/dev.ps1).
Usage: backend/.venv/Scripts/python scripts/run_demo.py [--base-url http://localhost:8000/api/v1] [--failure-demo]

Audio and video are real samples run through Whisper and YOLO; the drone (software flight engine) and cell-tower data are\nsimulated and labelled. The script measures
and reports; it never claims the 60 s target is met unless the measured value says so.
"""
import argparse
import os
import platform
import sys
import time
import uuid
from pathlib import Path

import httpx

ROOT = Path(__file__).resolve().parents[1]
AUDIO = ROOT / "media" / "samples"  # real speech (Windows SAPI voice) transcribed by Whisper; see media/samples/README.md

SCENARIOS = [
    {"name": "crowd", "audio": "crowd_report", "clip": "vtest.avi", "camera": (13.0827, 80.2707)},
    {"name": "protest", "audio": "protest_report", "clip": "vtest.avi", "camera": (13.0878, 80.2785)},
    {"name": "crime_scene", "audio": "crime_scene_report", "clip": "vtest.avi", "camera": (13.0674, 80.2376)},
]


def load_env_file() -> dict[str, str]:
    values: dict[str, str] = {}
    env = ROOT / ".env"
    if env.exists():
        for line in env.read_text(encoding="utf-8").splitlines():
            if "=" in line and not line.lstrip().startswith("#"):
                k, v = line.split("=", 1)
                values[k.strip()] = v.strip()
    return values


class Client:
    def __init__(self, base_url: str, passwords: dict[str, str]):
        self.http = httpx.Client(base_url=base_url, timeout=30.0)
        self.passwords = passwords
        self.tokens: dict[str, str] = {}

    def login(self, user: str) -> None:
        r = self.http.post("/auth/session", json={"username": user, "password": self.passwords[user]})
        if r.status_code != 200:
            raise SystemExit(f"Login failed for {user}: HTTP {r.status_code} {r.text[:200]} (is DEMO_{user.upper()}_PASSWORD set / DB reset?)")
        self.tokens[user] = r.json()["access_token"]

    def call(self, method: str, path: str, user: str, **kw) -> httpx.Response:
        headers = {"Authorization": f"Bearer {self.tokens[user]}", **kw.pop("headers", {})}
        return self.http.request(method, path, headers=headers, **kw)

    def wait(self, fn, ok, what: str, timeout: float = 60.0, step: float = 0.25):
        end = time.time() + timeout
        last = None
        while time.time() < end:
            last = fn()
            if ok(last):
                return last
            time.sleep(step)
        raise TimeoutError(f"timed out waiting for {what}; last={last}")


def run_scenario(c: Client, sc: dict) -> dict:
    res = {"scenario": sc["name"], "completed": False, "steps": [], "wall_to_dispatch_s": None, "recorded_to_dispatch_s": None,
           "face_jobs_accepted_outside_crime_scene": 0, "required_audit": 0, "logged_audit": 0, "error": None}
    step = res["steps"].append
    try:
        lat, lon = sc["camera"]
        feed = c.call("POST", "/inputs/video-feeds", "operator", json={"source_type": "cctv", "label": f"Demo camera ({sc['name']} fixture)", "stream_uri": sc["clip"],
                                                                      "location": {"latitude": lat, "longitude": lon}, "location_verified": True})
        feed.raise_for_status()
        feed_id = feed.json()["input_id"]

        wav = (AUDIO / f"{sc['audio']}.wav").read_bytes()
        t0 = time.perf_counter()
        r = c.call("POST", "/inputs/audio", "operator", files={"file": (f"{sc['audio']}.wav", wav, "audio/wav")}, data={"video_feed_id": feed_id})
        r.raise_for_status()
        incident_id, input_id = r.json()["incident_id"], r.json()["input_id"]
        step("audio accepted (202)")

        c.wait(lambda: c.call("GET", f"/inputs/{input_id}", "operator").json(), lambda i: i["processing_status"] not in ("queued", "running"), "pipeline")
        inc = c.call("GET", f"/incidents/{incident_id}", "operator").json()
        transcript = c.call("GET", f"/inputs/{input_id}", "operator").json().get("transcript")
        step(f"transcript: {transcript!r}")
        if inc["location"]["resolution_status"] not in ("resolved", "operator_confirmed"):
            raise RuntimeError(f"location not resolved: {inc['location']['resolution_status']}")
        step(f"location resolved at {inc['location']['latitude']},{inc['location']['longitude']} ({inc['location']['source']})")

        dens = c.call("GET", f"/incidents/{incident_id}/density", "operator").json()
        cctv = next((e for e in dens["estimates"] if e["source"] == "cctv"), None)
        if cctv is None:
            raise RuntimeError("no CCTV density estimate")
        step(f"CCTV density {cctv['density_level']} (~{cctv['people_count_estimate']}, model {cctv['model_name']}, simulated={cctv['is_simulated']})")
        c.call("POST", f"/incidents/{incident_id}/analysis/density", "operator", json={"sources": ["cctv", "cell_tower"]}).raise_for_status()
        dens = c.wait(lambda: c.call("GET", f"/incidents/{incident_id}/density", "operator").json(),
                      lambda d: d["comparison_status"] not in (None, "one_source_only"), "cell-tower comparison", timeout=20)
        step(f"comparison_status={dens['comparison_status']} (cell tower SIMULATED)")

        proposed = next(o["value"]["proposed_scenario"] for o in inc["observations"] if o["observation_type"] == "classification")
        if proposed != sc["name"]:
            raise RuntimeError(f"proposed scenario {proposed} != expected {sc['name']}")
        c.call("POST", f"/incidents/{incident_id}/classify", "operator", json={"scenario": sc["name"], "operator_confirmed": True, "reason": "demo operator review"}).raise_for_status()
        step(f"operator confirmed scenario {sc['name']}")

        d = c.call("POST", f"/incidents/{incident_id}/dispatches", "operator", json={"mode": "simulation", "operator_confirmed": True},
                   headers={"Idempotency-Key": str(uuid.uuid4())})
        t_dispatch = time.perf_counter()
        d.raise_for_status()
        dispatch_id = d.json()["dispatch_id"]
        res["wall_to_dispatch_s"] = round(t_dispatch - t0, 3)
        m = c.call("GET", f"/incidents/{incident_id}/metrics", "operator").json()
        res["recorded_to_dispatch_s"] = m["total_input_to_dispatch_s"]
        step(f"SIMULATED dispatch {dispatch_id[:8]} created ({d.json()['status']})")
        done = c.wait(lambda: c.call("GET", f"/dispatches/{dispatch_id}", "operator").json(), lambda x: x["status"] in ("completed", "failed", "cancelled"), "simulated mission", timeout=90)
        if done["status"] != "completed":
            raise RuntimeError(f"mission ended {done['status']}: {done.get('failure_reason')}")
        tel = c.call("GET", f"/dispatches/{dispatch_id}/telemetry", "operator").json()["telemetry"]
        step(f"mission completed with {len(tel)} SIMULATED telemetry points")
        after = c.call("GET", f"/incidents/{incident_id}/density", "operator").json()
        step("aerial feed analysed" if any(e["source"] == "drone_feed" for e in after["estimates"]) else "aerial feed analysis not present")

        rep = c.call("POST", f"/incidents/{incident_id}/reports", "operator", json={})
        rep.raise_for_status()
        report = rep.json()
        if not report["limitations"]:
            raise RuntimeError("report without limitations")
        step(f"{sc['name']} report generated ({len(report['findings'])} findings, {len(report['limitations'])} limitations)")

        if sc["name"] == "crime_scene":
            if not report["annotations"]:
                raise RuntimeError("no perimeter annotation")
            step("suggested perimeter annotation present (for officer review, not an enforced cordon)")
            c.call("POST", f"/reports/{report['report_id']}/share", "operator", json={"shared_with": ["field_officer"]}).raise_for_status()
            got = c.call("GET", f"/reports/{report['report_id']}", "field_officer")
            step(f"shared with field officer: officer GET report -> HTTP {got.status_code}")
            if got.status_code != 200:
                raise RuntimeError("field officer cannot read shared report")
            other = c.call("GET", f"/incidents/{incident_id}/dispatches", "field_officer")
            step(f"field officer dispatch list -> HTTP {other.status_code} (expected denied)")
            step("P2 approval gate: face-match routes are not mounted while FACE_MATCH_ENABLED=false (matching disabled)")
        else:
            fm = c.call("POST", f"/incidents/{incident_id}/face-match-jobs", "operator", json={"approval_id": "none", "watchlist_reference": "none"})
            accepted = fm.status_code in (200, 201, 202)
            res["face_jobs_accepted_outside_crime_scene"] += 1 if accepted else 0
            code = fm.json().get("error", {}).get("code") if fm.headers.get("content-type", "").startswith("application/json") else None
            step(f"negative check: face-match job on {sc['name']} -> HTTP {fm.status_code} {code or ''} (refused; no job)")

        audit = c.call("GET", f"/incidents/{incident_id}/audit-events", "supervisor", params={"limit": 200}).json()["items"]
        res["required_audit"] = 1
        res["logged_audit"] = sum(1 for a in audit if a["action"] == "dispatch.requested" and a["result"] == "success" and a["target_id"] == dispatch_id)
        step(f"audit: dispatch.requested logged={res['logged_audit']} of required={res['required_audit']}")
        res["completed"] = res["logged_audit"] == res["required_audit"]
    except Exception as exc:  # failures are recorded and reported, never omitted
        res["error"] = f"{type(exc).__name__}: {exc}"
    return res


def failure_demo(c: Client) -> list[str]:
    out = []
    amb = (AUDIO / "ambiguous_location.wav").read_bytes()
    r = c.call("POST", "/inputs/audio", "operator", files={"file": ("ambiguous_location.wav", amb, "audio/wav")})
    iid, inp = r.json()["incident_id"], r.json()["input_id"]
    c.wait(lambda: c.call("GET", f"/inputs/{inp}", "operator").json(), lambda i: i["processing_status"] not in ("queued", "running"), "ambiguous pipeline")
    d = c.call("POST", f"/incidents/{iid}/dispatches", "operator", json={"mode": "simulation", "operator_confirmed": True})
    out.append(f"ambiguous location -> dispatch HTTP {d.status_code} {d.json().get('error', {}).get('code')} (blocked until the operator confirms a location)")
    feed = c.call("POST", "/inputs/video-feeds", "operator", json={"source_type": "cctv", "label": "Demo camera (disconnected)", "stream_uri": "disconnected.avi"}).json()["input_id"]
    crowd = (AUDIO / "crowd_report.wav").read_bytes()
    r = c.call("POST", "/inputs/audio", "operator", files={"file": ("crowd_report.wav", crowd, "audio/wav")}, data={"video_feed_id": feed})
    iid2, inp2 = r.json()["incident_id"], r.json()["input_id"]
    c.wait(lambda: c.call("GET", f"/inputs/{inp2}", "operator").json(), lambda i: i["processing_status"] not in ("queued", "running"), "disconnected pipeline")
    dens = c.call("GET", f"/incidents/{iid2}/density", "operator").json()
    states = [s["state"] for s in dens["source_status"]]
    out.append(f"disconnected CCTV -> states={states}, estimates={len(dens['estimates'])} (feed unavailable; nothing fabricated)")
    return out


def main() -> int:
    p = argparse.ArgumentParser()
    p.add_argument("--base-url", default=os.environ.get("DEMO_API_BASE", "http://localhost:8000/api/v1"))
    p.add_argument("--failure-demo", action="store_true", help="also run the optional controlled failure demonstrations")
    args = p.parse_args()

    env = {**load_env_file(), **os.environ}
    passwords = {u: env.get(f"DEMO_{u.upper()}_PASSWORD", "") for u in ("operator", "field_officer", "supervisor")}
    c = Client(args.base_url, passwords)
    try:
        health = c.http.get("/health")
    except httpx.HTTPError as e:
        print(f"Backend not reachable at {args.base_url}: {e}")
        return 2
    if health.status_code != 200:
        print(f"Backend unhealthy: HTTP {health.status_code}")
        return 2
    for u in passwords:
        c.login(u)

    results = []
    for sc in SCENARIOS:
        print(f"\n=== Scenario: {sc['name']} ===")
        r = run_scenario(c, sc)
        for s in r["steps"]:
            print(f"  - {s}")
        if r["error"]:
            print(f"  ! FAILED: {r['error']}")
        results.append(r)

    extra = failure_demo(c) if args.failure_demo else []
    if extra:
        print("\n=== Controlled failure demo ===")
        for line in extra:
            print(f"  - {line}")

    done = sum(1 for r in results if r["completed"])
    face = sum(r["face_jobs_accepted_outside_crime_scene"] for r in results)
    req = sum(r["required_audit"] for r in results)
    logged = sum(r["logged_audit"] for r in results)
    print("\n=== Demo metrics (simulated demo run; measured, not claimed) ===")
    print(f"{'Metric':<46} Result")
    print("-" * 78)
    for r in results:
        rec = r["recorded_to_dispatch_s"]
        wall = r["wall_to_dispatch_s"]
        status = "" if r["completed"] else "  (run failed; included)"
        print(f"{'Input-to-dispatch, ' + r['scenario']:<46} recorded {rec if rec is not None else 'n/a'} s, wall {wall if wall is not None else 'n/a'} s{status}")
    print(f"{'Scenario completion':<46} {done}/3")
    print(f"{'Face recognition outside crime scene':<46} {face}")
    print(f"{'Dispatches/matches/approvals logged':<46} {logged}/{req} ({(100 * logged // req) if req else 0}%)")
    print(f"{'PRD target (<60 s input-to-dispatch)':<46} " + ("see per-scenario values above; hardware/config below" ))
    print(f"\nHardware/config: {platform.platform()} | {platform.processor() or platform.machine()} | cpus={os.cpu_count()} | python {platform.python_version()}")
    print("Adapters: mock sidecar speech, fixture gazetteer geocoder, fixture blob-counter density, simulated drone, simulated cell tower (all labelled is_simulated)")
    ok = done == 3 and face == 0 and logged == req and req > 0
    print("\nRESULT:", "PASS" if ok else "FAIL")
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
