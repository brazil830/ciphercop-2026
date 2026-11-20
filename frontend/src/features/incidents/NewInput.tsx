import { FormEvent, useState } from "react";
import { api } from "../../api/endpoints";
import { ErrorBanner, Panel, SimulatedBadge } from "../../components/Common";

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

export function NewInput({ onCreated, onCamera }: { onCreated: (incidentId: string) => void; onCamera: (c: DemoCamera) => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [feed, setFeed] = useState("");
  const [text, setText] = useState("");
  const [error, setError] = useState<Error | null>(null);
  const [busy, setBusy] = useState(false);

  const withFeed = async (): Promise<string | undefined> => {
    if (!feed) return undefined;
    const f = DEMO_FEEDS.find((x) => x.fixture === feed)!;
    const res = await api.registerFeed(f.fixture, f.label, { latitude: f.latitude, longitude: f.longitude });
    onCamera({ id: res.input_id, label: f.label, latitude: f.latitude, longitude: f.longitude, fixture: f.fixture });
    return res.input_id;
  };

  const run = async (fn: (feedId?: string) => Promise<{ incident_id: string }>) => {
    setBusy(true);
    setError(null);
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

  return (
    <Panel title="Submit input" badge={<SimulatedBadge label="DEMO FIXTURES" />}>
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
      <form onSubmit={submitText}>
        <label>
          Or manual radio transcript
          <textarea value={text} onChange={(e) => setText(e.target.value)} rows={2} maxLength={5000} />
        </label>
        <button type="submit" disabled={!text.trim() || busy}>
          Submit transcript
        </button>
      </form>
      <ErrorBanner error={error} />
    </Panel>
  );
}
