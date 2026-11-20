import { useMemo, useState } from "react";
import { useAuth } from "../../app/AuthContext";
import { AvailabilityBadge, Badge, Panel } from "../../components/Common";
import { Column, DataTable } from "../../components/data-display/DataTable";
import { SearchBar } from "../../components/forms/SearchBar";
import { PageHeader } from "../../components/navigation/PageHeader";
import {
  PERMISSIONS,
  ROLE_CAPABILITY_MATRIX,
  ROLE_META,
  RoleCapabilityRow,
} from "../../constants/permissions";
import type { Role } from "../../types";

const ALL_PERMISSION_KEYS = Object.values(PERMISSIONS);

export function RolesPermissionsPage() {
  const { user } = useAuth();
  const [search, setSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState<"all" | Role>("all");

  const filteredMatrix = useMemo(() => {
    const q = search.trim().toLowerCase();
    return ROLE_CAPABILITY_MATRIX.filter((row) => {
      if (roleFilter !== "all" && row.role !== roleFilter) return false;
      if (!q) return true;
      return JSON.stringify(row).toLowerCase().includes(q) || ROLE_META[row.role].label.toLowerCase().includes(q);
    });
  }, [search, roleFilter]);

  const filteredPermissions = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return ALL_PERMISSION_KEYS;
    return ALL_PERMISSION_KEYS.filter((p) => p.toLowerCase().includes(q));
  }, [search]);

  const columns: Column<RoleCapabilityRow>[] = [
    {
      key: "role",
      header: "Canonical Role",
      render: (r) => (
        <div>
          <strong>{ROLE_META[r.role].label}</strong>
          <div className="small muted mono">{r.role}</div>
          <div className="small muted">{ROLE_META[r.role].enterpriseMapping}</div>
        </div>
      ),
    },
    { key: "modules", header: "Accessible Modules", render: (r) => <span className="small">{r.modules}</span> },
    { key: "view", header: "View Scope", render: (r) => <span className="small">{r.view}</span> },
    { key: "create", header: "Create / Update", render: (r) => <span className="small">{r.create} · {r.update}</span> },
    { key: "operationalDispatch", header: "Operational Dispatch", render: (r) => <span className="small">{r.operationalDispatch}</span> },
    { key: "adminAccess", header: "Governance & Admin", render: (r) => <span className="small">{r.approve} · {r.adminAccess}</span> },
  ];

  return (
    <div className="ops-page">
      <PageHeader
        title="Roles & Permissions Matrix"
        subtitle="Server-enforced RBAC capability mapping and 18 canonical permission tokens."
        badge={
          <div className="row" style={{ margin: 0 }}>
            <AvailabilityBadge availability="live" />
            <AvailabilityBadge availability="backend_pending" />
          </div>
        }
      />

      <div className="banner banner-info" role="status">
        Frontend navigation and route guards only guide the interface. Every API endpoint independently validates permissions in <code>backend/app/core/permissions.py</code>; dynamic custom role creation remains <strong>Backend Integration Pending</strong>.
      </div>

      <Panel title="Canonical Role Capabilities">
        <div className="ops-filter-row" style={{ paddingTop: "var(--s-2)" }}>
          <SearchBar value={search} onChange={setSearch} placeholder="Filter roles, permissions, capabilities..." ariaLabel="Search roles and permissions" />
          <div className="ops-chip-group" role="group" aria-label="Filter role">
            {(["all", "operator", "field_officer", "supervisor", "admin"] as const).map((r) => (
              <button
                key={r}
                type="button"
                aria-pressed={roleFilter === r}
                className={`ops-chip-btn ${roleFilter === r ? "active" : ""}`.trim()}
                onClick={() => setRoleFilter(r)}
              >
                {r === "all" ? "All Roles" : ROLE_META[r].label}
              </button>
            ))}
          </div>
        </div>
        <DataTable
          columns={columns}
          rows={filteredMatrix}
          rowKey={(r) => r.role}
          emptyMessage="No roles match the search filter."
          testId="rbac-matrix-table"
        />
      </Panel>

      <Panel
        title="Server Permission Catalog (18 Tokens)"
        badge={<Badge tone="info">{filteredPermissions.length} shown</Badge>}
      >
        <div className="ops-spec-grid" data-testid="permission-catalog">
          {filteredPermissions.map((perm) => {
            const granted = Boolean(user?.permissions.includes(perm));
            return (
              <div key={perm} className="ops-spec-card">
                <span className="mono">{perm}</span>
                <strong>
                  <Badge tone={granted ? "ok" : "neutral"}>{granted ? "Granted to current user" : "Not in your role"}</Badge>
                </strong>
              </div>
            );
          })}
        </div>
      </Panel>
    </div>
  );
}
