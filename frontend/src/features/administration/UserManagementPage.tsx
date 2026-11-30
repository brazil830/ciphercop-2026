import { Link } from "react-router-dom";
import { api } from "../../api/endpoints";
import { useAuth } from "../../app/AuthContext";
import { AvailabilityBadge, Badge, EmptyState, Panel, StatCard } from "../../components/Common";
import { PageHeader } from "../../components/navigation/PageHeader";
import { ROLE_META } from "../../constants/permissions";
import { useFetch } from "../../hooks/useFetch";
import { fmtTime } from "../../utils/format";

export function UserManagementPage() {
  const { user } = useAuth();
  const usersFetch = useFetch(() => api.adminUsers(), []);
  const users = usersFetch.data?.items ?? [];

  return (
    <div className="ops-page">
      <PageHeader
        title="User Management"
        subtitle="Account directory boundaries, active operator session summary, and role provisioning status."
        badge={<AvailabilityBadge availability={users.length > 0 ? "live" : "backend_pending"} />}
      />

      <div className="stat-grid">
        <StatCard label="Directory Provisioning" value={users.length > 0 ? `${users.length} Active` : "Seed Only"} meta={users.length > 0 ? "Synced from GET /admin/users" : "User CRUD APIs pending"} />
        <StatCard label="Authenticated User" value={user?.username ?? "—"} meta={user?.display_name ?? "Session inactive"} />
        <StatCard label="Active Server Role" value={user ? ROLE_META[user.role].label : "—"} meta={user?.role ?? "—"} />
        <StatCard label="Granted Permissions" value={user?.permissions.length ?? 0} meta="Evaluated from GET /users/me" />
      </div>

      <div className="ops-grid-2">
        <Panel title="Current Authenticated Account" badge={<Badge tone="ok">ACTIVE SESSION</Badge>}>
          {user ? (
            <dl className="fields">
              <dt>Display Name</dt>
              <dd>{user.display_name}</dd>
              <dt>Username</dt>
              <dd className="mono">{user.username}</dd>
              <dt>User ID</dt>
              <dd className="mono">{user.id}</dd>
              <dt>Role</dt>
              <dd>
                {ROLE_META[user.role].label} (<code>{user.role}</code>)
              </dd>
            </dl>
          ) : (
            <EmptyState title="No active user profile" />
          )}
          <div className="row" style={{ marginTop: "var(--s-3)" }}>
            <Link to="/admin/roles" className="btn-secondary btn-sm">
              Inspect Roles & Permissions Matrix
            </Link>
          </div>
        </Panel>

        <Panel
          title="Multi-User Directory & Provisioning"
          badge={<AvailabilityBadge availability={users.length > 0 ? "live" : "backend_pending"} />}
        >
          {users.length === 0 ? (
            <EmptyState
              icon="shield"
              title="User administration endpoints pending"
              hint="Accounts are provisioned server-side via seeded startup fixtures (backend/app/infrastructure/database/seed.py). Listing all system accounts, creating/suspending users, and mutating user roles require backend CRUD endpoints (GET/POST/PATCH /admin/users). Credentials and synthetic directory rows are intentionally omitted."
            />
          ) : (
            <div className="ops-priority-list" data-testid="admin-users-list">
              {users.map((u) => (
                <article key={u.id} className="ops-priority-item">
                  <div className="ops-card-head">
                    <div className="row" style={{ margin: 0 }}>
                      <strong>{u.display_name}</strong>
                      <span className="mono small muted">{u.username}</span>
                    </div>
                    <Badge tone={u.is_active ? "ok" : "neutral"}>{ROLE_META[u.role]?.label ?? u.role}</Badge>
                  </div>
                  <div className="ops-meta-list">
                    <span>Role: <code>{u.role}</code></span>
                    <span>Permissions: <strong>{u.permissions.length}</strong></span>
                    <span>Provisioned: {fmtTime(u.created_at)}</span>
                  </div>
                </article>
              ))}
            </div>
          )}
        </Panel>
      </div>
    </div>
  );
}
