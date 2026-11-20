import { Link } from "react-router-dom";
import { AvailabilityBadge, Badge, Panel, SimulatedBadge } from "../../components/Common";
import { PageHeader } from "../../components/navigation/PageHeader";

export function HelpSupportPage() {
  return (
    <div className="ops-page">
      <PageHeader
        title="Help, Governance & Operational Limitations"
        subtitle="Control-room standard operating procedures, simulation honesty boundaries, and recovery actions."
        badge={<AvailabilityBadge availability="live" />}
      />

      <div className="ops-grid-2">
        <Panel title="Capability & Simulation Transparency">
          <ul className="small" style={{ paddingLeft: "var(--s-4)", margin: 0, display: "flex", flexDirection: "column", gap: 8 }}>
            <li>
              <AvailabilityBadge availability="live" /> — <strong>Real Backend Execution:</strong> FastAPI REST/WebSocket pipeline, Whisper base speech transcription, YOLOv8n person detection, H3 geospatial indexing, scenario reporting, and immutable SQL audit trail.
            </li>
            <li>
              <SimulatedBadge label="SIMULATED" /> — <strong>Software Simulation Only:</strong> 3D flight engine (<code>drone-flight-engine-v1</code>), telemetry streams, pose-rendered camera frames, and cell-tower cross-checks. No physical UAS aircraft or telecom carrier APIs are controlled.
            </li>
            <li>
              <AvailabilityBadge availability="hardware_pending" /> / <AvailabilityBadge availability="backend_pending" /> — Physical drone adapters (MAVLink/PX4/DJI), live RTSP ingest, CAD responder dispatch, and user/organization CRUD endpoints are explicitly isolated until integrated.
            </li>
          </ul>
        </Panel>

        <Panel title="Mandatory Safety Interlocks" badge={<Badge tone="ok">ENFORCED SERVER-SIDE</Badge>}>
          <ul className="small" style={{ paddingLeft: "var(--s-4)", margin: 0, display: "flex", flexDirection: "column", gap: 8 }}>
            <li>
              <strong>No Unresolved Map Pins:</strong> Incidents with <code>unresolved</code> or <code>ambiguous</code> locations are never pinned and cannot be dispatched until confirmed by a human operator.
            </li>
            <li>
              <strong>Human-in-the-Loop Dispatch:</strong> Launching simulated aerial missions requires confirmed scenario, resolved coordinates, and explicit operator confirmation + idempotency key.
            </li>
            <li>
              <strong>Biometric Policy:</strong> Facial matching defaults to disabled (<code>FACE_MATCH_ENABLED=false</code>) and is prohibited on <code>protest</code> incidents.
            </li>
            <li>
              <strong>Storage Privacy:</strong> Raw media filesystem paths (<code>storage_ref</code>) are never exposed to client browsers.
            </li>
          </ul>
        </Panel>

        <Panel title="Failure & Recovery Playbook">
          <ul className="small" style={{ paddingLeft: "var(--s-4)", margin: 0, display: "flex", flexDirection: "column", gap: 8 }}>
            <li>
              <strong>WebSocket Reconnect:</strong> When the Topbar shows reconnecting/offline, active views resync via REST automatically on reconnection; use <strong>Refresh</strong> anytime.
            </li>
            <li>
              <strong>STALE TELEMETRY (&gt;10s):</strong> Inspect sortie status in <Link to="/live-operations">Live Operations</Link> or <Link to="/missions">Missions</Link>; abort if stalled.
            </li>
            <li>
              <strong>Session Expiration (401):</strong> The session countdown warns 5 minutes before expiry and returns to <Link to="/login">Sign In</Link> with recovery messaging upon expiration.
            </li>
          </ul>
        </Panel>

        <Panel title="Accessibility & Keyboard Navigation">
          <ul className="small" style={{ paddingLeft: "var(--s-4)", margin: 0, display: "flex", flexDirection: "column", gap: 8 }}>
            <li>Use the hidden <strong>Skip to main content</strong> link via <kbd>Tab</kbd> on page entry.</li>
            <li>Press <kbd>Escape</kbd> to close confirmation dialogs, slide-over drawers, and notifications popovers.</li>
            <li>Switch cleanly between Light and Dark operational themes from the Topbar or <Link to="/profile">User Profile</Link>.</li>
          </ul>
        </Panel>
      </div>
    </div>
  );
}
