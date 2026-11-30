import { Link } from "react-router-dom";
import { api } from "../../api/endpoints";
import { useAuth } from "../../app/AuthContext";
import { AvailabilityBadge, Badge, EmptyState, Panel, StatusBadge } from "../../components/Common";
import { PageHeader } from "../../components/navigation/PageHeader";
import { useFetch } from "../../hooks/useFetch";
import { loadUserPreferences } from "../../services/authentication/preferences";
import { fmtTime } from "../../utils/format";

export function OrganizationManagementPage() {
  const { user } = useAuth();
  const prefs = user ? loadUserPreferences(user.id) : null;
  const orgFetch = useFetch(() => api.adminOrganizations(), []);
  const primaryOrg = orgFetch.data?.primary ?? null;

  return (
    <div className="ops-page">
      <PageHeader
        title="Organization Management"
        subtitle="Local agency onboarding context and multi-agency tenant integration status."
        badge={<AvailabilityBadge availability={primaryOrg ? "live" : "backend_pending"} />}
      />

      <div className="ops-grid-2">
        <Panel
          title="Local Agency Workspace Profile"
          badge={<Badge tone="neutral">BROWSER PREFERENCES</Badge>}
          actions={
            <Link to="/onboarding" className="btn-secondary btn-sm">
              Edit in Onboarding
            </Link>
          }
        >
          {prefs ? (
            <dl className="fields">
              <dt>Agency Name</dt>
              <dd>{prefs.profile.agencyName || primaryOrg?.agency_name || "Not configured locally"}</dd>
              <dt>Jurisdiction</dt>
              <dd>{prefs.profile.jurisdiction || primaryOrg?.jurisdiction || "Not configured locally"}</dd>
              <dt>Agency Type</dt>
              <dd>{prefs.profile.agencyType.replace(/_/g, " ")}</dd>
              <dt>Assigned Callsign / Unit</dt>
              <dd>
                {prefs.profile.callsign || "—"} {prefs.profile.unit ? `· ${prefs.profile.unit}` : ""}
              </dd>
              <dt>Onboarding Completed</dt>
              <dd>{prefs.onboardingCompleted ? "Yes (local session)" : "Pending"}</dd>
            </dl>
          ) : (
            <EmptyState title="No local organization profile found" />
          )}
        </Panel>

        <Panel
          title="Multi-Agency Persistence & Verification"
          badge={<AvailabilityBadge availability={primaryOrg ? "live" : "backend_pending"} />}
        >
          {!primaryOrg ? (
            <EmptyState
              icon="shield"
              title="Organization registry pending"
              hint="Server-side agency tables, ORI/jurisdiction verification workflows, and cross-agency incident boundaries require backend database migrations and dedicated /admin/organizations APIs."
            />
          ) : (
            <dl className="fields" data-testid="server-organization-profile">
              <dt>Verified Agency Name</dt>
              <dd><strong>{primaryOrg.agency_name}</strong></dd>
              <dt>ORI Identifier</dt>
              <dd className="mono">{primaryOrg.ori_code}</dd>
              <dt>Jurisdiction</dt>
              <dd>{primaryOrg.jurisdiction}</dd>
              <dt>Verification Status</dt>
              <dd><StatusBadge status={primaryOrg.verification_status} /></dd>
              <dt>Command Contact</dt>
              <dd>{primaryOrg.contact_unit}</dd>
              <dt>Updated At</dt>
              <dd>{fmtTime(primaryOrg.updated_at)}</dd>
            </dl>
          )}
        </Panel>
      </div>
    </div>
  );
}
