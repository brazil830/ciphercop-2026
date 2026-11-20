import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../../app/AuthContext";
import { useTheme } from "../../app/providers/ThemeProvider";
import { useToast } from "../../app/providers/ToastProvider";
import { AvailabilityBadge, Badge, Panel, StatusBadge } from "../../components/Common";
import { FormField } from "../../components/forms/FormField";
import { PageHeader } from "../../components/navigation/PageHeader";
import { defaultRouteForRole, ROLE_META } from "../../constants/permissions";
import {
  hasValidationErrors,
  validateOnboardingOrg,
  validateOnboardingProfile,
  ValidationErrors,
} from "../../schemas/auth";
import {
  CoordinateFormat,
  loadUserPreferences,
  saveUserPreferences,
  TelemetryUnits,
  UserPreferences,
} from "../../services/authentication/preferences";

const STEPS = [
  "User Profile",
  "Organization",
  "Org Verification",
  "Role Verification",
  "Permissions",
  "Preferences",
] as const;

export function OnboardingPage() {
  const { user, verificationStatus, setVerificationStatus } = useAuth();
  const { theme, setTheme } = useTheme();
  const { notify } = useToast();
  const navigate = useNavigate();

  const [step, setStep] = useState(0);
  const [prefs, setPrefs] = useState<UserPreferences>(() => {
    const loaded = loadUserPreferences(user?.id ?? "guest");
    return {
      ...loaded,
      profile: {
        ...loaded.profile,
        displayName: loaded.profile.displayName || user?.display_name || "",
      },
    };
  });
  const [profileErrors, setProfileErrors] = useState<ValidationErrors<{ displayName: string; callsign: string; unit: string }>>({});
  const [orgErrors, setOrgErrors] = useState<ValidationErrors<{ agencyName: string; jurisdiction: string; agencyType: string }>>({});

  if (!user) return null;

  const roleMeta = ROLE_META[user.role];

  const updateProfile = (field: keyof UserPreferences["profile"], value: string) => {
    setPrefs((prev) => ({ ...prev, profile: { ...prev.profile, [field]: value } }));
  };

  const nextStep = () => {
    if (step === 0) {
      const errs = validateOnboardingProfile(prefs.profile);
      setProfileErrors(errs);
      if (hasValidationErrors(errs)) return;
    }
    if (step === 1) {
      const errs = validateOnboardingOrg(prefs.profile);
      setOrgErrors(errs);
      if (hasValidationErrors(errs)) return;
    }
    setStep((s) => Math.min(STEPS.length - 1, s + 1));
  };

  const finish = () => {
    if (verificationStatus !== "verified") {
      notify({
        tone: "warn",
        title: "Verification required",
        message: "Unverified accounts cannot enter restricted operational modules.",
      });
      return;
    }
    const nextPrefs = { ...prefs, onboardingCompleted: true };
    setPrefs(nextPrefs);
    saveUserPreferences(user.id, nextPrefs);
    notify({ tone: "ok", title: "Onboarding saved", message: "Console preferences applied." });
    navigate(defaultRouteForRole(user));
  };

  return (
    <div>
      <PageHeader
        title="Operator Onboarding & Verification"
        subtitle="Complete profile setup, inspect agency verification, confirm assigned RBAC permissions, and configure console defaults."
        badge={
          verificationStatus === "verified" ? (
            <StatusBadge status="confirmed" kind="ok" />
          ) : (
            <StatusBadge status="pending" kind="warn" />
          )
        }
      />

      {verificationStatus !== "verified" && (
        <div className="banner banner-warn" role="alert" data-testid="unverified-restriction-banner">
          <strong>Restricted Access Active:</strong> Your account verification state is pending. Operational modules remain locked until verification is confirmed.
        </div>
      )}

      <div className="stepper" role="tablist" aria-label="Onboarding steps">
        {STEPS.map((label, idx) => (
          <button
            key={label}
            type="button"
            role="tab"
            aria-selected={idx === step}
            className={`step-pill ${idx === step ? "current" : idx < step ? "done" : ""}`}
            onClick={() => idx <= step && setStep(idx)}
          >
            <span className="step-num">{idx + 1}</span>
            <span>{label}</span>
          </button>
        ))}
      </div>

      {step === 0 && (
        <Panel title="Step 1 — User Profile Setup" badge={<Badge tone="info">Local Prefs</Badge>}>
          <FormField id="ob-display" label="Operational display name" error={profileErrors.displayName} required>
            <input id="ob-display" value={prefs.profile.displayName} onChange={(e) => updateProfile("displayName", e.target.value)} />
          </FormField>
          <FormField id="ob-callsign" label="Radio callsign" error={profileErrors.callsign} required>
            <input id="ob-callsign" value={prefs.profile.callsign} onChange={(e) => updateProfile("callsign", e.target.value)} placeholder="e.g. UNIT-CTRL-01" />
          </FormField>
          <FormField id="ob-unit" label="Division / Unit" error={profileErrors.unit} required>
            <input id="ob-unit" value={prefs.profile.unit} onChange={(e) => updateProfile("unit", e.target.value)} placeholder="e.g. Aerial Command Desk" />
          </FormField>
          <FormField id="ob-phone" label="Duty contact extension (optional)">
            <input id="ob-phone" value={prefs.profile.phone} onChange={(e) => updateProfile("phone", e.target.value)} />
          </FormField>
        </Panel>
      )}

      {step === 1 && (
        <Panel title="Step 2 — Organization Details" badge={<AvailabilityBadge availability="backend_pending" />}>
          <FormField id="ob-agency" label="Agency or Department Name" error={orgErrors.agencyName} required>
            <input id="ob-agency" value={prefs.profile.agencyName} onChange={(e) => updateProfile("agencyName", e.target.value)} placeholder="e.g. Metropolitan Police Aviation Unit" />
          </FormField>
          <FormField id="ob-jurisdiction" label="Operational Jurisdiction" error={orgErrors.jurisdiction} required>
            <input id="ob-jurisdiction" value={prefs.profile.jurisdiction} onChange={(e) => updateProfile("jurisdiction", e.target.value)} placeholder="e.g. Central District" />
          </FormField>
          <FormField id="ob-type" label="Organization Type" error={orgErrors.agencyType} required>
            <select id="ob-type" value={prefs.profile.agencyType} onChange={(e) => updateProfile("agencyType", e.target.value)}>
              <option value="police_department">Police / Law Enforcement</option>
              <option value="emergency_response">Emergency Management</option>
              <option value="government_aviation">Government Public Safety Aviation</option>
            </select>
          </FormField>
        </Panel>
      )}

      {step === 2 && (
        <Panel title="Step 3 — Organization Verification" badge={<AvailabilityBadge availability="backend_pending" />}>
          <p>
            Provisioned server identities authenticated via <code>POST /auth/session</code> enter as verified personnel.
            Standalone organization verification workflows require backend directory integration.
          </p>
          <dl className="fields">
            <dt>Account Subject</dt>
            <dd className="mono">{user.username}</dd>
            <dt>Verification Status</dt>
            <dd>
              <StatusBadge status={verificationStatus === "verified" ? "confirmed" : "pending"} />
            </dd>
          </dl>
          <div className="row">
            <button
              type="button"
              className="btn-secondary btn-sm"
              onClick={() => setVerificationStatus(verificationStatus === "verified" ? "pending_verification" : "verified")}
            >
              {verificationStatus === "verified" ? "Preview unverified restriction" : "Restore verified state"}
            </button>
          </div>
        </Panel>
      )}

      {step === 3 && (
        <Panel title="Step 4 — Role Verification" badge={<Badge tone="ok">Server Enforced</Badge>}>
          <p className="muted small">
            Roles are read from the database on every request and cannot be modified or self-elevated from the client.
          </p>
          <dl className="fields">
            <dt>Assigned Server Role</dt>
            <dd><strong>{roleMeta.label}</strong> (<code>{user.role}</code>)</dd>
            <dt>Enterprise Mapping</dt>
            <dd>{roleMeta.enterpriseMapping}</dd>
            <dt>Operational Scope</dt>
            <dd>{roleMeta.description}</dd>
          </dl>
        </Panel>
      )}

      {step === 4 && (
        <Panel title="Step 5 — Server-Granted Permissions" badge={<Badge tone="ok">{user.permissions.length} granted</Badge>}>
          <p className="muted small">
            Effective permissions returned by <code>GET /users/me</code>. Backend routes validate each permission independently.
          </p>
          <div className="row">
            {user.permissions.map((perm) => (
              <Badge key={perm} tone="info">
                <code>{perm}</code>
              </Badge>
            ))}
          </div>
        </Panel>
      )}

      {step === 5 && (
        <Panel title="Step 6 — Dashboard Preferences" badge={<Badge tone="info">Saved Locally</Badge>}>
          <FormField id="ob-theme" label="Console Color Theme">
            <select id="ob-theme" value={theme} onChange={(e) => setTheme(e.target.value as "light" | "dark")}>
              <option value="light">Light Mode (Daylight Command)</option>
              <option value="dark">Dark Mode (Night Control Room)</option>
            </select>
          </FormField>
          <FormField id="ob-units" label="Telemetry Units">
            <select
              id="ob-units"
              value={prefs.units}
              onChange={(e) => setPrefs((p) => ({ ...p, units: e.target.value as TelemetryUnits }))}
            >
              <option value="metric">Metric (metres, m/s)</option>
              <option value="aviation">Aviation (feet, knots)</option>
            </select>
          </FormField>
          <FormField id="ob-coords" label="Coordinate Display">
            <select
              id="ob-coords"
              value={prefs.coordFormat}
              onChange={(e) => setPrefs((p) => ({ ...p, coordFormat: e.target.value as CoordinateFormat }))}
            >
              <option value="decimal">WGS84 Decimal Degrees</option>
              <option value="dms">Degrees / Minutes / Seconds</option>
            </select>
          </FormField>
          <label className="row" style={{ marginTop: "var(--s-2)" }}>
            <input
              type="checkbox"
              checked={prefs.sidebarCollapsedDefault}
              onChange={(e) => setPrefs((p) => ({ ...p, sidebarCollapsedDefault: e.target.checked }))}
            />
            <span>Collapse sidebar navigation by default</span>
          </label>
        </Panel>
      )}

      <div className="row" style={{ justifyContent: "space-between", marginTop: "var(--s-4)" }}>
        <button type="button" className="btn-secondary" disabled={step === 0} onClick={() => setStep((s) => Math.max(0, s - 1))}>
          Previous step
        </button>
        {step < STEPS.length - 1 ? (
          <button type="button" className="btn-primary" onClick={nextStep}>
            Next step
          </button>
        ) : (
          <button type="button" className="btn-primary" onClick={finish}>
            Complete onboarding &amp; open console
          </button>
        )}
      </div>
    </div>
  );
}
