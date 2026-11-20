import { Link } from "react-router-dom";
import { AvailabilityBadge, Panel } from "../../components/Common";
import { PageHeader } from "../../components/navigation/PageHeader";
import { defaultRouteForRole } from "../../constants/permissions";
import type { ModuleAvailability } from "../../types";
import { useAuth } from "../AuthContext";

export function ModuleScaffold({
  title,
  subtitle,
  phase,
  availability,
  notes,
}: {
  title: string;
  subtitle: string;
  phase: string;
  availability: ModuleAvailability;
  notes: string[];
}) {
  const { user } = useAuth();
  const home = defaultRouteForRole(user);

  return (
    <div>
      <PageHeader
        title={title}
        subtitle={subtitle}
        badge={<AvailabilityBadge availability={availability} />}
        actions={
          <Link to={home} className="btn btn-secondary btn-sm">
            Open active console
          </Link>
        }
      />
      <Panel title={`Module Implementation Status (${phase})`} badge={<AvailabilityBadge availability={availability} />}>
        <p className="muted">
          This route and navigation surface are active in the Phase 1 enterprise shell. Full module implementation is scheduled for <strong>{phase}</strong>.
        </p>
        <ul>
          {notes.map((n) => (
            <li key={n}>{n}</li>
          ))}
        </ul>
      </Panel>
    </div>
  );
}

export function NotFoundView() {
  const { user } = useAuth();
  const target = user ? defaultRouteForRole(user) : "/login";
  return (
    <div>
      <PageHeader title="Page Not Found" subtitle="The requested operational route does not exist." />
      <Panel title="404 — Route Not Found">
        <p className="muted">Verify the URL or use the sidebar navigation to select an authorized module.</p>
        <div className="row">
          <Link to={target} className="btn btn-primary">
            Go to workspace
          </Link>
        </div>
      </Panel>
    </div>
  );
}
