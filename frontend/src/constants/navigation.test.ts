import { describe, expect, it } from "vitest";
import type { Role, User } from "../types";
import {
  getBreadcrumbs,
  getRouteMeta,
  getRouteTitle,
  getVisibleNavigation,
  isNavItemVisible,
  NAV_ITEMS,
} from "./navigation";
import { PERMISSIONS } from "./permissions";

const ROLE_PERMS: Record<Role, string[]> = {
  operator: [
    PERMISSIONS.INCIDENT_VIEW,
    PERMISSIONS.INCIDENT_CREATE,
    PERMISSIONS.INCIDENT_UPDATE,
    PERMISSIONS.INCIDENT_CLASSIFY,
    PERMISSIONS.INCIDENT_CORRECT_LOCATION,
    PERMISSIONS.DISPATCH_INITIATE,
    PERMISSIONS.DISPATCH_VIEW,
    PERMISSIONS.REPORT_VIEW,
    PERMISSIONS.REPORT_CREATE,
    PERMISSIONS.REPORT_SHARE,
    PERMISSIONS.INPUT_SUBMIT,
    PERMISSIONS.INPUT_SUBMIT_REPORT,
    PERMISSIONS.ANALYSIS_RUN,
    PERMISSIONS.APPROVAL_REQUEST,
    PERMISSIONS.AUDIT_VIEW_LIMITED,
  ],
  field_officer: [
    PERMISSIONS.INCIDENT_VIEW,
    PERMISSIONS.REPORT_VIEW,
    PERMISSIONS.INPUT_SUBMIT_REPORT,
  ],
  supervisor: [
    PERMISSIONS.INCIDENT_VIEW,
    PERMISSIONS.INCIDENT_CREATE,
    PERMISSIONS.INCIDENT_UPDATE,
    PERMISSIONS.INCIDENT_CLASSIFY,
    PERMISSIONS.INCIDENT_CORRECT_LOCATION,
    PERMISSIONS.DISPATCH_INITIATE,
    PERMISSIONS.DISPATCH_VIEW,
    PERMISSIONS.REPORT_VIEW,
    PERMISSIONS.REPORT_CREATE,
    PERMISSIONS.REPORT_SHARE,
    PERMISSIONS.INPUT_SUBMIT,
    PERMISSIONS.INPUT_SUBMIT_REPORT,
    PERMISSIONS.ANALYSIS_RUN,
    PERMISSIONS.APPROVAL_REQUEST,
    PERMISSIONS.APPROVAL_DECIDE,
    PERMISSIONS.AUDIT_VIEW_ALL,
  ],
  admin: [
    PERMISSIONS.INCIDENT_VIEW,
    PERMISSIONS.REPORT_VIEW,
    PERMISSIONS.AUDIT_VIEW_ALL,
    PERMISSIONS.USER_MANAGE,
  ],
};

function makeUser(role: Role): User {
  return {
    id: `u-${role}`,
    username: role,
    display_name: role.toUpperCase(),
    role,
    permissions: ROLE_PERMS[role],
  };
}

describe("navigation configuration and RBAC filtering", () => {
  it("defines all 18 route navigation items (+ Logout action = 19 items)", () => {
    expect(NAV_ITEMS).toHaveLength(18);
    const paths = new Set(NAV_ITEMS.map((item) => item.path));
    expect(paths.size).toBe(18);
  });

  it("filters navigation items accurately by role and scoped status", () => {
    const operator = makeUser("operator");
    const fieldOfficer = makeUser("field_officer");
    const admin = makeUser("admin");

    const opSections = getVisibleNavigation(operator);
    const opPaths = opSections.flatMap((s) => s.items.map((i) => i.path));
    expect(opPaths).toContain("/dashboard");
    expect(opPaths).toContain("/live-operations");
    expect(opPaths).toContain("/admin/audit-logs");
    expect(opPaths).not.toContain("/admin/users");

    const foSections = getVisibleNavigation(fieldOfficer);
    const foPaths = foSections.flatMap((s) => s.items.map((i) => i.path));
    expect(foPaths).toContain("/incidents");
    expect(foPaths).toContain("/reports");
    expect(foPaths).not.toContain("/dashboard");
    expect(foPaths).not.toContain("/live-operations");
    expect(foPaths).not.toContain("/admin/audit-logs");

    const adminSections = getVisibleNavigation(admin);
    const adminPaths = adminSections.flatMap((s) => s.items.map((i) => i.path));
    expect(adminPaths).toContain("/admin/users");
    expect(adminPaths).toContain("/admin/roles");
    expect(adminPaths).toContain("/admin/audit-logs");
    expect(adminPaths).not.toContain("/live-operations");

    expect(isNavItemVisible(NAV_ITEMS[0], null)).toBe(false);
  });

  it("resolves route titles, metadata, and breadcrumbs cleanly", () => {
    const operator = makeUser("operator");
    const fieldOfficer = makeUser("field_officer");

    expect(getRouteMeta("/missions")?.label).toBe("Mission Management");
    expect(getRouteTitle("/admin/roles")).toBe("Roles & Permissions");
    expect(getRouteTitle("/unknown-path")).toBe("CipherCop Control Room");

    expect(getBreadcrumbs("/dashboard", operator)).toEqual([{ label: "Dashboard" }]);
    expect(getBreadcrumbs("/admin/audit-logs", operator)).toEqual([
      { label: "Administration" },
      { label: "Audit Logs", path: undefined },
    ]);
    expect(getBreadcrumbs("/unknown", fieldOfficer)).toEqual([
      { label: "Console", path: "/reports" },
      { label: "Not Found" },
    ]);
  });
});
