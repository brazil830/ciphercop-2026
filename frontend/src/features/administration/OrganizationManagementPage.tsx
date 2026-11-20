import { Link } from "react-router-dom";
import { useAuth } from "../../app/AuthContext";
import { AvailabilityBadge, Badge, EmptyState, Panel } from "../../components/Common";
import { PageHeader } from "../../components/navigation/PageHeader";
import { loadUserPreferences } from "../../services/authentication/preferences";

export function OrganizationManagementPage() {
  const { user } = useAuth();
  const prefs = user ? loadUserPreferences(user.id) : null;

  return (
    <div className="ops-page">
      <PageHeader
        title="Organization Management"
        subtitle="Local agency onboarding context and multi-agency tenant integration status."
        badge={<AvailabilityBadge availability="backend_pending" />}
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
              <dd>{prefs.profile.agencyName || "Not configured locally"}</dd>
              <dt>Jurisdiction</dt>
              <dd>{prefs.profile.jurisdiction || "Not configured locally"}</dd>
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
          badge={<AvailabilityBadge availability="backend_pending" />}
        >
          <EmptyState
            icon="shield"
            title="Organization registry pending"
            hint="Server-side agency tables, ORI/jurisdiction verification workflows, and cross-agency incident boundaries require backend database migrations and dedicated /admin/organizations APIs."
          />
        </Panel>
      </div>
    </div>
  );
}
