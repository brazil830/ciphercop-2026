import { FormEvent, useState } from "react";
import { api } from "../../api/endpoints";
import { ErrorBanner, Panel, SimulatedBadge } from "../../components/Common";
import { Tabs, TabOption } from "../../components/common/Tabs";

export interface DemoCamera {
  id: string;
  label: string;
  latitude: number;
  longitude: number;
  fixture: string;
}

// Synthetic demo cameras: fixture clips with illustrative positions (not real infrastructure).
export const DEMO_FEEDS = [
  { fixture: "crowd.avi", label: "Demo Camera 04 (crowd fixture)", latitude: 13.0827, longitude: 80.2707 },
  { fixture: "protest.avi", label: "Demo Camera 07 (protest fixture)", latitude: 13.0878, longitude: 80.2785 },
  { fixture: "crime_scene.avi", label: "Demo Camera 11 (crime-scene fixture)", latitude: 13.0674, longitude: 80.2376 },
];

type IntakeTab = "report" | "tip" | "incident";

export function NewInput({
  onCreated,
  onCamera,
  canSubmitMedia = true,
  canCreateIncident = false,
  selectedIncidentId = null,
}: {
  onCreated: (incidentId: string) => void;
  onCamera: (c: DemoCamera) => void;
  canSubmitMedia?: boolean;
  canCreateIncident?: boolean;
  selectedIncidentId?: string | null;
}) {
  const [tab, setTab] = useState<IntakeTab>("report");
  const [file, setFile] = useState<File | null>(null);
  const [feed, setFeed] = useState("");
  const [text, setText] = useState("");
  const [tipText, setTipText] = useState("");
  const [tipLocation, setTipLocation] = useState("");
  const [attachToSelected, setAttachToSelected] = useState(false);

  // Direct incident creation (POST /incidents)
  const [directLocText, setDirectLocText] = useState("");
  const [directSource, setDirectSource] = useState("operator");
  const [useCoords, setUseCoords] = useState(false);
  const [directLat, setDirectLat] = useState("");
  const [directLon, setDirectLon] = useState("");
  const [directLocStatus, setDirectLocStatus] = useState<"unresolved" | "ambiguous">("unresolved");

  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<Error | null>(null);
  const [busy, setBusy] = useState(false);

  const tabs: TabOption<IntakeTab>[] = [
    { id: "report", label: canSubmitMedia ? "Radio & Audio" : "Field Report" },
    { id: "tip", label: "Public Tip" },
    ...(canCreateIncident ? [{ id: "incident" as const, label: "Direct Incident" }] : []),
  ];

  const withFeed = async (): Promise<string | undefined> => {
    if (!feed || !canSubmitMedia) return undefined;
    const f = DEMO_FEEDS.find((x) => x.fixture === feed)!;
    const res = await api.registerFeed(f.fixture, f.label, { latitude: f.latitude, longitude: f.longitude });
    onCamera({ id: res.input_id, label: f.label, latitude: f.latitude, longitude: f.longitude, fixture: f.fixture });
    return res.input_id;
  };

  const run = async (fn: (feedId?: string) => Promise<{ incident_id: string }>) => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fn(await withFeed());
      onCreated(res.incident_id);
      setFile(null);
      setText("");
    } catch (e) {
      setError(e as Error);
    } finally {
      setBusy(false);
    }
  };

  const submitAudio = (e: FormEvent) => {
    e.preventDefault();
    if (file) void run((feedId) => api.submitAudio(file, feedId));
  };

  const submitText = (e: FormEvent) => {
    e.preventDefault();
    if (text.trim()) void run((feedId) => api.submitReport(text.trim(), feedId));
  };

  const submitTip = async (e: FormEvent) => {
    e.preventDefault();
    if (!tipText.trim()) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await api.submitPublicTip({
        text: tipText.trim(),
        ...(tipLocation.trim() ? { location_text: tipLocation.trim() } : {}),
        ...(attachToSelected && selectedIncidentId ? { incident_id: selectedIncidentId } : {}),
      });
      setNotice(`Public tip ${res.input_id.slice(0, 8)} logged (${res.verification_status}).`);
      setTipText("");
      setTipLocation("");
      if (res.incident_id) onCreated(res.incident_id);
    } catch (err) {
      setError(err as Error);
    } finally {
      setBusy(false);
    }
  };

  const submitDirectIncident = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);

    let coords: { latitude: number; longitude: number } | null = null;
    if (useCoords) {
      const la = Number(directLat);
      const lo = Number(directLon);
      if (!Number.isFinite(la) || !Number.isFinite(lo) || la < -90 || la > 90 || lo < -180 || lo > 180 || directLat.trim() === "" || directLon.trim() === "") {
        setError(new Error("Both latitude [-90, 90] and longitude [-180, 180] are required when specifying coordinates."));
        return;
      }
      coords = { latitude: la, longitude: lo };
    }

    setBusy(true);
    try {
      const inc = await api.createIncident({
        ...(directLocText.trim() ? { reported_location_text: directLocText.trim() } : {}),
        location_source: directSource,
        ...(coords ? coords : { location_status: directLocStatus }),
      });
      setNotice(`Incident ${inc.id.slice(0, 8)} opened directly.`);
      setDirectLocText("");
      setDirectLat("");
      setDirectLon("");
      onCreated(inc.id);
    } catch (err) {
      setError(err as Error);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Panel title={canSubmitMedia ? "Submit input" : "Submit field report"} badge={<SimulatedBadge label={canSubmitMedia ? "DEMO FIXTURES" : "FIELD REPORT"} />}>
      <Tabs tabs={tabs} active={tab} onChange={(next) => { setTab(next); setError(null); setNotice(null); }} ariaLabel="Intake mode" />

      {tab === "report" && (
        <>
          {canSubmitMedia && (
            <>
              <label>
                CCTV source (recorded fixture)
                <select value={feed} onChange={(e) => setFeed(e.target.value)}>
                  <option value="">None (density skipped)</option>
                  {DEMO_FEEDS.map((f) => (
                    <option key={f.fixture} value={f.fixture}>
                      {f.label}
                    </option>
                  ))}
                </select>
              </label>
              <form onSubmit={submitAudio}>
                <label>
                  Walkie-talkie audio (use backend/fixtures/audio/*.wav)
                  <input type="file" accept=".wav,.mp3,.m4a,.ogg,.webm,audio/*" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
                </label>
                <button type="submit" disabled={!file || busy}>
                  Submit audio
                </button>
              </form>
            </>
          )}
          <form onSubmit={submitText}>
            <label>
              {canSubmitMedia ? "Or manual radio transcript" : "Manual field radio transcript"}
              <textarea value={text} onChange={(e) => setText(e.target.value)} rows={2} maxLength={5000} />
            </label>
            <button type="submit" disabled={!text.trim() || busy}>
              Submit transcript
            </button>
          </form>
        </>
      )}

      {tab === "tip" && (
        <form onSubmit={submitTip}>
          <label>
            Public tip observation
            <textarea
              value={tipText}
              onChange={(e) => setTipText(e.target.value)}
              rows={2}
              maxLength={2000}
              placeholder="Describe witness or citizen tip..."
            />
          </label>
          <label>
            Reported location (optional)
            <input
              value={tipLocation}
              onChange={(e) => setTipLocation(e.target.value)}
              maxLength={500}
              placeholder="e.g. near Gate 3"
            />
          </label>
          {selectedIncidentId && (
            <label className="ops-check-row" style={{ marginBottom: "var(--s-2)" }}>
              <input
                type="checkbox"
                checked={attachToSelected}
                onChange={(e) => setAttachToSelected(e.target.checked)}
              />
              <span className="small">Attach tip to incident {selectedIncidentId.slice(0, 8)}</span>
            </label>
          )}
          <button type="submit" disabled={!tipText.trim() || busy}>
            Submit public tip
          </button>
        </form>
      )}

      {tab === "incident" && canCreateIncident && (
        <form onSubmit={submitDirectIncident}>
          <label>
            Reported location text
            <input
              value={directLocText}
              onChange={(e) => setDirectLocText(e.target.value)}
              maxLength={500}
              placeholder="Intersection, landmark, or address"
            />
          </label>
          <label>
            Location source
            <select value={directSource} onChange={(e) => setDirectSource(e.target.value)}>
              <option value="operator">operator</option>
              <option value="walkie_talkie">walkie talkie</option>
              <option value="public_info">public info</option>
              <option value="cctv">cctv</option>
            </select>
          </label>
          <label className="ops-check-row" style={{ marginBottom: "var(--s-2)" }}>
            <input type="checkbox" checked={useCoords} onChange={(e) => setUseCoords(e.target.checked)} />
            <span className="small">Specify resolved coordinates</span>
          </label>
          {useCoords ? (
            <div className="ops-inline-form" style={{ marginBottom: "var(--s-2)" }}>
              <label>
                Direct latitude
                <input
                  value={directLat}
                  onChange={(e) => setDirectLat(e.target.value)}
                  placeholder="e.g. 13.0827"
                />
              </label>
              <label>
                Direct longitude
                <input
                  value={directLon}
                  onChange={(e) => setDirectLon(e.target.value)}
                  placeholder="e.g. 80.2707"
                />
              </label>
            </div>
          ) : (
            <label>
              Initial location status
              <select
                value={directLocStatus}
                onChange={(e) => setDirectLocStatus(e.target.value as "unresolved" | "ambiguous")}
              >
                <option value="unresolved">unresolved</option>
                <option value="ambiguous">ambiguous</option>
              </select>
            </label>
          )}
          <button type="submit" className="btn-primary" disabled={busy}>
            Create incident
          </button>
        </form>
      )}

      {notice && (
        <div className="banner banner-ok" role="status">
          {notice}
        </div>
      )}
      <ErrorBanner error={error} />
    </Panel>
  );
}
