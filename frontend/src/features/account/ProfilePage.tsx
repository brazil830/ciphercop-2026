import { FormEvent, useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../../app/AuthContext";
import { useOptionalTheme } from "../../app/providers/ThemeProvider";
import { AvailabilityBadge, Badge, Panel } from "../../components/Common";
import { PageHeader } from "../../components/navigation/PageHeader";
import { ROLE_META } from "../../constants/permissions";
import {
  CoordinateFormat,
  loadUserPreferences,
  saveUserPreferences,
  TelemetryUnits,
} from "../../services/authentication/preferences";
import { fmtTime } from "../../utils/format";

export function ProfilePage() {
  const { user, expiresAt, secondsUntilExpiry, logout } = useAuth();
  const themeCtx = useOptionalTheme();
  const initialPrefs = user ? loadUserPreferences(user.id) : null;

  const [callsign, setCallsign] = useState(initialPrefs?.profile.callsign ?? "");
  const [unit, setUnit] = useState(initialPrefs?.profile.unit ?? "");
  const [units, setUnits] = useState<TelemetryUnits>(initialPrefs?.units ?? "metric");
  const [coordFormat, setCoordFormat] = useState<CoordinateFormat>(initialPrefs?.coordFormat ?? "decimal");
  const [collapsedDefault, setCollapsedDefault] = useState(initialPrefs?.sidebarCollapsedDefault ?? false);
  const [notice, setNotice] = useState<string | null>(null);

  if (!user) return null;

  const roleMeta = ROLE_META[user.role];

  const handleSave = (e: FormEvent) => {
    e.preventDefault();
    const current = loadUserPreferences(user.id);
    saveUserPreferences(user.id, {
      ...current,
      units,
      coordFormat,
      sidebarCollapsedDefault: collapsedDefault,
      profile: {
        ...current.profile,
        callsign: callsign.trim(),
        unit: unit.trim(),
      },
    });
    setNotice("Profile and workspace preferences updated locally.");
  };

  return (
    <div className="ops-page">
      <PageHeader
        title="User Profile & Session"
        subtitle="Authenticated server identity, RBAC token permissions, and local operator preferences."
        badge={<AvailabilityBadge availability="live" />}
        actions={
          <div className="row" style={{ margin: 0 }}>
            <Link to="/onboarding" className="btn-secondary btn-sm">
              Onboarding Wizard
            </Link>
            <button type="button" className="btn-danger btn-sm" onClick={() => void logout()}>
              Sign out
            </button>
          </div>
        }
      />

      {notice && (
        <div className="banner banner-ok" role="status">
          {notice}
        </div>
      )}

      <div className="ops-grid-2">
        <Panel title="Server Account Identity (GET /users/me)" badge={<Badge tone="ok">{roleMeta.label}</Badge>}>
          <dl className="fields">
            <dt>Display Name</dt>
            <dd>{user.display_name}</dd>
            <dt>Username</dt>
            <dd className="mono">{user.username}</dd>
            <dt>User ID</dt>
            <dd className="mono">{user.id}</dd>
            <dt>Role Mapping</dt>
            <dd>{roleMeta.enterpriseMapping}</dd>
            <dt>Session Expires At</dt>
            <dd className="num">{expiresAt ? fmtTime(expiresAt) : "Not tracked"}</dd>
            <dt>Remaining Session TTL</dt>
            <dd className="num">
              {secondsUntilExpiry !== null ? `${Math.floor(secondsUntilExpiry / 60)}m ${secondsUntilExpiry % 60}s` : "—"}
            </dd>
          </dl>
          <h4 style={{ marginTop: "var(--s-3)" }}>Granted Server Permissions ({user.permissions.length})</h4>
          <div className="row" data-testid="profile-permissions">
            {user.permissions.map((perm) => (
              <Badge key={perm} tone="info">
                {perm}
              </Badge>
            ))}
          </div>
        </Panel>

        <Panel title="Workspace Preferences (Browser Local)">
          <form onSubmit={handleSave} className="ops-check-list">
            <label>
              Operator Callsign
              <input aria-label="Operator callsign" value={callsign} onChange={(e) => setCallsign(e.target.value)} placeholder="e.g. CTRL-12" />
            </label>
            <label>
              Assigned Division / Unit
              <input aria-label="Assigned unit" value={unit} onChange={(e) => setUnit(e.target.value)} placeholder="e.g. North Precinct Aerial Unit" />
            </label>
            <label>
              Color Theme
              <select
                aria-label="Profile color theme"
                value={themeCtx?.theme ?? "light"}
                onChange={(e) => themeCtx?.setTheme(e.target.value as "light" | "dark")}
              >
                <option value="light">Light Operations</option>
                <option value="dark">Dark Command</option>
              </select>
            </label>
            <label>
              Telemetry Units
              <select aria-label="Profile telemetry units" value={units} onChange={(e) => setUnits(e.target.value as TelemetryUnits)}>
                <option value="metric">Metric (m, m/s)</option>
                <option value="aviation">Aviation (ft, knots)</option>
              </select>
            </label>
            <label>
              Coordinate Format
              <select aria-label="Profile coordinate format" value={coordFormat} onChange={(e) => setCoordFormat(e.target.value as CoordinateFormat)}>
                <option value="decimal">WGS84 Decimal</option>
                <option value="dms">DMS</option>
              </select>
            </label>
            <label className="ops-check-row">
              <input
                type="checkbox"
                checked={collapsedDefault}
                onChange={(e) => setCollapsedDefault(e.target.checked)}
              />
              <span className="small">Collapse primary navigation sidebar by default</span>
            </label>
            <div>
              <button type="submit" className="btn-primary btn-sm">
                Save Preferences
              </button>
            </div>
          </form>
        </Panel>
      </div>
    </div>
  );
}
