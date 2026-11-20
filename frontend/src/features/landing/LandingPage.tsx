import { FormEvent, useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../../app/AuthContext";
import { AvailabilityBadge, Badge, SimulatedBadge } from "../../components/Common";
import { TabOption, Tabs } from "../../components/common/Tabs";
import { FormField } from "../../components/forms/FormField";
import { defaultRouteForRole } from "../../constants/permissions";
import {
  DemoRequestInput,
  hasValidationErrors,
  validateDemoRequest,
  ValidationErrors,
} from "../../schemas/auth";
import { authService, BackendPendingResult } from "../../services/authentication/authService";

type CapabilityScenario = "crowd" | "protest" | "crime_scene";

const SCENARIO_TABS: readonly TabOption<CapabilityScenario>[] = [
  { id: "crowd", label: "Crowd Management" },
  { id: "protest", label: "Protest Monitoring" },
  { id: "crime_scene", label: "Crime Scene Assessment" },
];

const SCENARIO_DETAILS: Record<
  CapabilityScenario,
  { title: string; summary: string; controls: string[]; restriction: string }
> = {
  crowd: {
    title: "High-Density Public Gathering & Transit Corridors",
    summary:
      "Combines walkie-talkie intake, YOLOv8n CCTV person counts, and clearly labelled simulated cell-tower cross-checks to assess congestion trends before deploying field personnel.",
    controls: [
      "H3 spatial cell aggregation at configured resolution 9",
      "Time-aligned CCTV vs. simulated cell-tower comparison (close / material difference)",
      "Operator-confirmed simulated drone overflight with aerial feed density analysis",
    ],
    restriction: "Zero individual tracking or facial identification.",
  },
  protest: {
    title: "Public Assembly & Route Situational Awareness",
    summary:
      "Maintains real-time situational context from police radio transcripts, CCTV density estimates, and aerial observation while enforcing strict privacy boundaries.",
    controls: [
      "Preserves multi-source conflict history without suppressing lower-priority context",
      "Advisory response suggestions requiring explicit human operator review",
      "Immutable audit logging of all status, location, and dispatch actions",
    ],
    restriction: "Facial recognition is blocked at backend policy level (409 SCENARIO_NOT_ELIGIBLE).",
  },
  crime_scene: {
    title: "Crime Scene Perimeter & Field Officer Briefing",
    summary:
      "Generates scene reports with a suggested 75 m GeoJSON map perimeter annotation and controlled sharing restricted to designated field officers.",
    controls: [
      "Operator-reviewable circular perimeter overlay (advisory, never an automated cordon)",
      "Scoped report sharing to named active field_officer accounts",
      "P2 facial matching remains disabled by default unless supervisor approval & lawful watchlists are enabled",
    ],
    restriction: "Any future P2 match serves strictly as an unverified lead for human verification.",
  },
};

export function LandingPage() {
  const { user } = useAuth();
  const [scenarioTab, setScenarioTab] = useState<CapabilityScenario>("crowd");
  const [demoForm, setDemoForm] = useState<DemoRequestInput>({
    fullName: "",
    agency: "",
    email: "",
    role: "Control Room Supervisor",
    useCase: "Crowd & Transit Monitoring",
    message: "",
  });
  const [demoErrors, setDemoErrors] = useState<ValidationErrors<DemoRequestInput>>({});
  const [demoBusy, setDemoBusy] = useState(false);
  const [demoResult, setDemoResult] = useState<BackendPendingResult | null>(null);

  const activeScenario = SCENARIO_DETAILS[scenarioTab];
  const accessTarget = user ? defaultRouteForRole(user) : "/login";

  const setDemoField = (k: keyof DemoRequestInput, v: string) => {
    setDemoForm((prev) => ({ ...prev, [k]: v }));
  };

  const handleDemoSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const errs = validateDemoRequest(demoForm);
    setDemoErrors(errs);
    if (hasValidationErrors(errs)) return;
    setDemoBusy(true);
    try {
      setDemoResult(await authService.submitDemoRequest(demoForm));
    } finally {
      setDemoBusy(false);
    }
  };

  return (
    <div>
      {/* Hero Section */}
      <section className="hero-section">
        <div className="public-container">
          <div className="hero-grid">
            <div>
              <div className="hero-kicker">
                <span>Public Safety Aerial Command</span>
                <SimulatedBadge label="SIMULATION-SAFE PROTOTYPE" />
              </div>
              <h1 className="hero-title">
                Operational Drone Dispatch &amp; Geospatial Incident Intelligence
              </h1>
              <p className="hero-lead">
                CipherCop unifies walkie-talkie radio transcription, CCTV crowd-density estimation, GIS coordinate verification, and operator-authorized drone dispatch into one auditable control-room platform.
              </p>
              <div className="hero-actions">
                <Link to={accessTarget} className="btn btn-primary">
                  {user ? "Open Control Room" : "Access Platform"}
                </Link>
                <a href="#platform" className="btn btn-secondary">
                  Explore Capabilities
                </a>
              </div>
              <div className="hero-facts">
                <div>
                  <div className="hero-fact-label">Speech Pipeline</div>
                  <div className="hero-fact-value">OpenAI Whisper (Local)</div>
                </div>
                <div>
                  <div className="hero-fact-label">Density Vision</div>
                  <div className="hero-fact-value">YOLOv8n + OpenCV</div>
                </div>
                <div>
                  <div className="hero-fact-label">Spatial Index</div>
                  <div className="hero-fact-value">MapLibre + Uber H3</div>
                </div>
                <div>
                  <div className="hero-fact-label">Flight Engine</div>
                  <div className="hero-fact-value">3D Kinematic Sim</div>
                </div>
              </div>
            </div>
            <figure className="media-frame" style={{ margin: 0 }}>
              <img
                src="/images/hero-drone-ops.jpg"
                alt="Industrial public safety quadcopter hovering above a metropolitan transit junction"
                width={1280}
                height={720}
              />
              <figcaption className="media-caption">
                Illustrative aerial operations scene. Flight dispatches in this software prototype execute via a 3D physics simulator.
              </figcaption>
            </figure>
          </div>
        </div>
      </section>

      {/* 1. Platform Overview */}
      <section id="platform" className="landing-section alt">
        <div className="public-container">
          <div className="split-grid">
            <div>
              <div className="section-eyebrow">01 · Platform Overview</div>
              <h2 className="section-title">From Fragmented Field Signals to Audited Command Action</h2>
              <p className="section-lead">
                Control rooms receive unverified tips, noisy radio traffic, and fixed camera feeds simultaneously. CipherCop preserves every source independently, flags uncertainty, and enforces human confirmation before dispatch.
              </p>
            </div>
            <figure className="media-frame" style={{ margin: 0 }}>
              <img
                src="/images/control-room-ops.jpg"
                alt="Public safety dispatchers monitoring multi-screen GIS operations stations inside a control room"
                width={1280}
                height={720}
                loading="lazy"
              />
              <figcaption className="media-caption">
                Multi-screen command center workflow designed for continuous operator oversight.
              </figcaption>
            </figure>
          </div>

          <div className="pipeline-strip">
            <div className="pipeline-step">
              <div className="pipeline-step-num">STAGE 01</div>
              <h3>Multi-Source Intake</h3>
              <p className="small muted">Walkie-talkie audio (P1), CCTV feeds (P2), and public tips (P3) stored with strict provenance.</p>
            </div>
            <div className="pipeline-step">
              <div className="pipeline-step-num">STAGE 02</div>
              <h3>Geospatial Verification</h3>
              <p className="small muted">Ambiguous or unresolved landmarks automatically block drone dispatch until confirmed by an operator.</p>
            </div>
            <div className="pipeline-step">
              <div className="pipeline-step-num">STAGE 03</div>
              <h3>Density &amp; Dispatch</h3>
              <p className="small muted">YOLOv8n person detection cross-checked against simulated telecom density before 3D flight launch.</p>
            </div>
            <div className="pipeline-step">
              <div className="pipeline-step-num">STAGE 04</div>
              <h3>Audited Reporting</h3>
              <p className="small muted">Scenario reports with explicit model limitations, advisory suggestions, and scoped officer sharing.</p>
            </div>
          </div>
        </div>
      </section>

      {/* 2. Drone Fleet Management */}
      <section id="solutions" className="landing-section">
        <div className="public-container">
          <div className="section-header">
            <div className="section-eyebrow">02 · Drone Fleet Management</div>
            <h2 className="section-title">Safety-Interlocked Dispatch &amp; Kinematic Flight Boundaries</h2>
            <p className="section-lead">
              Every mission validates operator authorization, range limits, climb clearance, and target resolution before launch—preventing unverified coordinates from triggering flight.
            </p>
          </div>
          <div className="cards-3">
            <div className="op-card">
              <h3>Pre-Flight Safety Interlocks</h3>
              <p>Rejects dispatches missing operator confirmation, resolved coordinates, or valid range (`25 km` configured ceiling).</p>
            </div>
            <div className="op-card">
              <h3>Idempotent Dispatch Control</h3>
              <p>Uses per-attempt `Idempotency-Key` protection so network retries never create duplicate aerial missions.</p>
            </div>
            <div className="op-card">
              <h3>Explicit Simulation Boundary</h3>
              <p>Hardware adapters are disabled by default; simulated missions are visibly labelled across telemetry, map, and reports.</p>
            </div>
          </div>
        </div>
      </section>

      {/* 3. Real-Time Aerial Monitoring */}
      <section className="landing-section alt">
        <div className="public-container">
          <div className="split-grid">
            <figure className="media-frame" style={{ margin: 0 }}>
              <img
                src="/images/aerial-monitoring.jpg"
                alt="Daytime overhead aerial survey of a metropolitan plaza and bus transit interchange"
                width={1280}
                height={720}
                loading="lazy"
              />
              <figcaption className="media-caption">
                High-angle urban transit monitoring paired with H3 hexagonal density overlays and live WebSocket telemetry.
              </figcaption>
            </figure>
            <div>
              <div className="section-eyebrow">03 · Real-Time Aerial Monitoring</div>
              <h2 className="section-title">Synchronized GIS Map, 3D Track &amp; Live Event Stream</h2>
              <p className="section-lead">
                Operators monitor 2D MapLibre incident pins, H3 density cells, and an interactive East/North/Up 3D flight trajectory fed by role-scoped WebSockets with automatic REST recovery on reconnect.
              </p>
              <ul>
                <li>WGS84 coordinates (`[lon, lat]`) with explicit unresolved-location suppression</li>
                <li>Pose-projected aerial frame sampling fed directly into YOLOv8n analysis</li>
                <li>Immediate operator mission abort / cancellation controls</li>
              </ul>
            </div>
          </div>
        </div>
      </section>

      {/* 4. AI-Assisted Detection & 5. Emergency Response & 6. Mission Management */}
      <section id="features" className="landing-section">
        <div className="public-container">
          <div className="section-header">
            <div className="section-eyebrow">04 – 06 · AI Detection, Emergency Response &amp; Missions</div>
            <h2 className="section-title">Human-Verified Intelligence Without Autonomous Enforcement</h2>
            <p className="section-lead">
              AI models produce transparent, confidence-scored observations—never definitive rulings or automated enforcement actions.
            </p>
          </div>
          <div className="cards-3">
            <div className="op-card">
              <h3>04 · AI-Assisted Detection <Badge tone="ok">Whisper + YOLO</Badge></h3>
              <p>
                Local OpenAI Whisper transcribes walkie-talkie audio while YOLOv8n + OpenCV count people across surveillance and simulated aerial frames. Unclear audio triggers `needs_review` instead of fabricated text.
              </p>
            </div>
            <div className="op-card">
              <h3>05 · Emergency Response Precedence</h3>
              <p>
                Ranks police radio above CCTV and public tips while keeping contradictory location observations visible for operator adjudication and field officer dissemination.
              </p>
            </div>
            <div className="op-card">
              <h3>06 · Mission Lifecycle Controls</h3>
              <p>
                Tracks `queued`, `takeoff`, `en_route`, `on_station`, `returning`, and terminal states with server-persisted timestamps, correlation IDs, and cancellation safeguards.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* 7. Operational Capabilities (Scenario Workflows) */}
      <section className="landing-section alt">
        <div className="public-container">
          <div className="section-header">
            <div className="section-eyebrow">07 · Operational Capabilities</div>
            <h2 className="section-title">Scenario-Specific Workflows &amp; Policy Boundaries</h2>
            <p className="section-lead">
              Select a scenario to inspect its reporting structure, geospatial outputs, and enforced privacy controls.
            </p>
          </div>

          <Tabs tabs={SCENARIO_TABS} active={scenarioTab} onChange={setScenarioTab} ariaLabel="Operational scenario workflows" />

          <div className="op-card">
            <h3>{activeScenario.title}</h3>
            <p style={{ marginBottom: "var(--s-3)" }}>{activeScenario.summary}</p>
            <ul>
              {activeScenario.controls.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
            <div className="banner banner-info" style={{ marginTop: "var(--s-3)", marginBottom: 0 }}>
              <strong>Privacy &amp; Policy Boundary:</strong> {activeScenario.restriction}
            </div>
          </div>
        </div>
      </section>

      {/* 8. Security and Compliance */}
      <section id="about" className="landing-section">
        <div className="public-container">
          <div className="section-header">
            <div className="section-eyebrow">08 · Security &amp; Compliance</div>
            <h2 className="section-title">Defense-in-Depth Built for Law Enforcement Governance</h2>
          </div>
          <div className="cards-4">
            <div className="op-card">
              <h3>Server-Side RBAC</h3>
              <p>Deny-by-default permissions checked on every REST &amp; WebSocket endpoint; roles are read live from the database.</p>
            </div>
            <div className="op-card">
              <h3>Append-Only Audit Trail</h3>
              <p>Records successful and denied dispatches, approvals, shares, and auth events with correlation IDs; updates/deletes blocked.</p>
            </div>
            <div className="op-card">
              <h3>SSRF &amp; Media Isolation</h3>
              <p>Stream URIs enforce hostname allowlists and `secretref://` references; credentials and storage paths never leak to clients.</p>
            </div>
            <div className="op-card">
              <h3>P2 Biometric Gate</h3>
              <p>Face matching stays disabled (`FACE_MATCH_ENABLED=false`) by default; when enabled, requires crime-scene scope + supervisor approval.</p>
            </div>
          </div>
        </div>
      </section>

      {/* 9. Request a Demo */}
      <section id="contact" className="landing-section alt">
        <div className="public-container">
          <div className="split-grid" style={{ alignItems: "start" }}>
            <div>
              <div className="section-eyebrow">09 · Request a Demo</div>
              <h2 className="section-title">Schedule an Agency Evaluation Briefing</h2>
              <p className="section-lead">
                Evaluate CipherCop with your public safety operations team using synthetic or agency-approved test media.
              </p>
              <div style={{ marginTop: "var(--s-3)" }}>
                <AvailabilityBadge availability="backend_pending" />
                <p className="muted small" style={{ marginTop: "var(--s-2)" }}>
                  Public inquiry persistence requires an external intake endpoint; submissions validate locally and display a confirmation reference.
                </p>
              </div>
              <div className="row" style={{ marginTop: "var(--s-4)" }}>
                <Link to="/login" className="btn btn-secondary">
                  Authorized Operator Login
                </Link>
              </div>
            </div>

            <div className="op-card">
              {demoResult ? (
                <div className="banner banner-warn" role="status" data-testid="demo-request-result">
                  <strong>{demoResult.referenceId} — Backend Integration Pending</strong>
                  <p>{demoResult.message}</p>
                  <button type="button" className="btn-secondary btn-sm" onClick={() => setDemoResult(null)}>
                    Submit another inquiry
                  </button>
                </div>
              ) : (
                <form onSubmit={handleDemoSubmit} noValidate>
                  <FormField id="demo-name" label="Full name" error={demoErrors.fullName} required>
                    <input id="demo-name" value={demoForm.fullName} onChange={(e) => setDemoField("fullName", e.target.value)} />
                  </FormField>
                  <FormField id="demo-agency" label="Agency / Department" error={demoErrors.agency} required>
                    <input id="demo-agency" value={demoForm.agency} onChange={(e) => setDemoField("agency", e.target.value)} />
                  </FormField>
                  <FormField id="demo-email" label="Official email" error={demoErrors.email} required>
                    <input id="demo-email" type="email" value={demoForm.email} onChange={(e) => setDemoField("email", e.target.value)} />
                  </FormField>
                  <FormField id="demo-role" label="Operational role" error={demoErrors.role} required>
                    <select id="demo-role" value={demoForm.role} onChange={(e) => setDemoField("role", e.target.value)}>
                      <option value="Control Room Supervisor">Control Room Supervisor</option>
                      <option value="Drone Operations Lead">Drone Operations Lead</option>
                      <option value="Law Enforcement IT / Security">Law Enforcement IT / Security</option>
                      <option value="Emergency Response Commander">Emergency Response Commander</option>
                    </select>
                  </FormField>
                  <FormField id="demo-usecase" label="Primary use case" error={demoErrors.useCase} required>
                    <select id="demo-usecase" value={demoForm.useCase} onChange={(e) => setDemoField("useCase", e.target.value)}>
                      <option value="Crowd & Transit Monitoring">Crowd &amp; Transit Monitoring</option>
                      <option value="Public Assembly & Protest Safety">Public Assembly &amp; Protest Safety</option>
                      <option value="Crime Scene Perimeter Assessment">Crime Scene Perimeter Assessment</option>
                      <option value="Multi-Source CAD / CCTV Triage">Multi-Source CAD / CCTV Triage</option>
                    </select>
                  </FormField>
                  <FormField id="demo-msg" label="Operational scope / questions" error={demoErrors.message} required>
                    <textarea
                      id="demo-msg"
                      rows={3}
                      value={demoForm.message}
                      onChange={(e) => setDemoField("message", e.target.value)}
                      placeholder="Describe deployment environment, media feeds, or compliance review needs..."
                    />
                  </FormField>
                  <button type="submit" disabled={demoBusy} style={{ width: "100%" }}>
                    {demoBusy && <span className="spinner" aria-hidden="true" />}
                    Request evaluation briefing
                  </button>
                </form>
              )}
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
export default LandingPage;
