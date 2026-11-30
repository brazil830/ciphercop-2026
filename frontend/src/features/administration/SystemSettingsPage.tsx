import { useCallback, useState } from "react";
import { RefreshCw } from "lucide-react";
import { api } from "../../api/endpoints";
import { useAuth } from "../../app/AuthContext";
import { useOptionalTheme } from "../../app/providers/ThemeProvider";
import { AvailabilityBadge, Badge, ErrorBanner, Panel, Skeleton } from "../../components/Common";
import { PageHeader } from "../../components/navigation/PageHeader";
import { useFetch } from "../../hooks/useFetch";
import {
  CoordinateFormat,
  loadUserPreferences,
  saveUserPreferences,
  TelemetryUnits,
} from "../../services/authentication/preferences";

export function SystemSettingsPage() {
  const { user } = useAuth();
  const themeCtx = useOptionalTheme();
  const [refreshTick, setRefreshTick] = useState(0);

  const initialPrefs = user ? loadUserPreferences(user.id) : null;
  const [units, setUnits] = useState<TelemetryUnits>(initialPrefs?.units ?? "metric");
  const [coordFormat, setCoordFormat] = useState<CoordinateFormat>(initialPrefs?.coordFormat ?? "decimal");
  const [savedNotice, setSavedNotice] = useState<string | null>(null);

  const reloadAll = useCallback(() => {
    setRefreshTick((k) => k + 1);
  }, []);

  const healthFetch = useFetch(() => api.health(), [refreshTick]);
  const featuresFetch = useFetch(() => api.features(), [refreshTick]);
  const adminSettingsFetch = useFetch(() => api.adminSettings(), [refreshTick]);
  const policySettings = adminSettingsFetch.data?.settings ?? null;

  const saveDisplaySettings = () => {
    if (!user) return;
    const current = loadUserPreferences(user.id);
    saveUserPreferences(user.id, {
      ...current,
      units,
      coordFormat,
    });
    setSavedNotice("Workspace display preferences saved locally.");
  };

  return (
    <div className="ops-page">
      <PageHeader
        title="System Settings"
        subtitle="Live server runtime flags, local display preferences, and backend governance status."
        badge={
          <div className="row" style={{ margin: 0 }}>
            <AvailabilityBadge availability="live" />
          </div>
        }
        actions={
          <button type="button" className="btn-secondary btn-sm" onClick={reloadAll} aria-label="Refresh settings">
            <RefreshCw size={13} aria-hidden="true" />
            <span>Refresh Runtime Flags</span>
          </button>
        }
      />

      <ErrorBanner error={healthFetch.error ?? featuresFetch.error} onRetry={reloadAll} />
      {savedNotice && (
        <div className="banner banner-ok" role="status">
          {savedNotice}
        </div>
      )}

      <div className="ops-grid-2">
        <Panel title="Live Server Runtime Configuration (Read-Only)" badge={<AvailabilityBadge availability="live" />}>
          {featuresFetch.loading && !featuresFetch.data ? (
            <Skeleton lines={4} />
          ) : (
            <dl className="fields" data-testid="runtime-features-dl">
              <dt>API Health Endpoint</dt>
              <dd>
                <Badge tone={healthFetch.data?.status === "ok" ? "ok" : "warn"}>
                  {healthFetch.data?.status ?? "checking"}
                </Badge>
              </dd>
              <dt>Drone Execution Mode</dt>
              <dd className="mono">{featuresFetch.data?.drone_mode ?? "unknown"}</dd>
              <dt>Demo Fixtures Enabled</dt>
              <dd>{String(featuresFetch.data?.demo_mode ?? false)}</dd>
              <dt>Face Matching (P2 Gate)</dt>
              <dd>
                <Badge tone={featuresFetch.data?.face_match_enabled ? "warn" : "neutral"}>
                  {featuresFetch.data?.face_match_enabled ? "ENABLED (Approval Required)" : "DISABLED BY DEFAULT"}
                </Badge>
              </dd>
            </dl>
          )}
        </Panel>

        <Panel title="Operator Display Preferences (Browser Storage)">
          <div className="ops-check-list">
            <label>
              UI Color Theme
              <select
                aria-label="Color theme"
                value={themeCtx?.theme ?? "light"}
                onChange={(e) => themeCtx?.setTheme(e.target.value as "light" | "dark")}
              >
                <option value="light">Light Operations Theme</option>
                <option value="dark">Dark Command Theme</option>
              </select>
            </label>
            <label>
              Telemetry Units
              <select
                aria-label="Telemetry units"
                value={units}
                onChange={(e) => setUnits(e.target.value as TelemetryUnits)}
              >
                <option value="metric">Metric (m, m/s)</option>
                <option value="aviation">Aviation (ft, knots)</option>
              </select>
            </label>
            <label>
              Coordinate Format
              <select
                aria-label="Coordinate format"
                value={coordFormat}
                onChange={(e) => setCoordFormat(e.target.value as CoordinateFormat)}
              >
                <option value="decimal">WGS84 Decimal Degrees</option>
                <option value="dms">Degrees / Minutes / Seconds</option>
              </select>
            </label>
          </div>
          <div className="row" style={{ marginTop: "var(--s-3)" }}>
            <button type="button" className="btn-primary btn-sm" onClick={saveDisplaySettings}>
              Save Display Preferences
            </button>
          </div>
        </Panel>
      </div>

      <Panel
        title="Server Configuration & Retention Policies"
        badge={<AvailabilityBadge availability={policySettings ? "live" : "backend_pending"} />}
      >
        {policySettings && Object.keys(policySettings).length > 0 ? (
          <dl className="fields" data-testid="server-policy-settings">
            <dt>Evidence Retention Window</dt>
            <dd>{policySettings.evidence_retention_days ?? 90} days</dd>
            <dt>Audit Trail Retention Window</dt>
            <dd>{policySettings.audit_log_retention_days ?? 365} days</dd>
            <dt>Stale Telemetry Threshold</dt>
            <dd>{policySettings.stale_telemetry_alert_sec ?? 10} seconds</dd>
            <dt>Max Operational Altitude</dt>
            <dd>{policySettings.max_altitude_limit_m ?? 120} m AGL</dd>
          </dl>
        ) : (
          <p className="small muted" style={{ margin: 0 }}>
            Runtime flags are read directly from server environment settings via <code>GET /features</code> and <code>GET /health</code>. Mutating retention windows, webhook endpoints, and system thresholds at runtime requires dedicated backend admin configuration endpoints.
          </p>
        )}
      </Panel>
    </div>
  );
}
