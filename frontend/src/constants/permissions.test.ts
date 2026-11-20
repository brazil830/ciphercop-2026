import { describe, expect, it } from "vitest";
import { getBreadcrumbs, getVisibleNavigation } from "./navigation";
import { defaultRouteForRole, hasAllPermissions, hasAnyPermission, hasPermission, isScopedRole, PERMISSIONS } from "./permissions";
import type { User } from "../types";

const makeUser = (role: User["role"], permissions: string[]): User => ({
  id: `u-${role}`,
  username: role,
  display_name: role,
  role,
  permissions,
});

const OPERATOR = makeUser("operator", [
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
]);

const OFFICER = makeUser("field_officer", [
  PERMISSIONS.INCIDENT_VIEW,
  PERMISSIONS.REPORT_VIEW,
  PERMISSIONS.INPUT_SUBMIT_REPORT,
]);

const ADMIN = makeUser("admin", [
  PERMISSIONS.INCIDENT_VIEW,
  PERMISSIONS.REPORT_VIEW,
  PERMISSIONS.AUDIT_VIEW_ALL,
  PERMISSIONS.USER_MANAGE,
]);

describe("RBAC permissions & navigation", () => {
  it("evaluates single, any, and all permission checks safely", () => {
    expect(hasPermission(OPERATOR, PERMISSIONS.DISPATCH_INITIATE)).toBe(true);
    expect(hasPermission(OFFICER, PERMISSIONS.DISPATCH_INITIATE)).toBe(false);
    expect(hasAnyPermission(OFFICER, [PERMISSIONS.DISPATCH_VIEW, PERMISSIONS.REPORT_VIEW])).toBe(true);
    expect(hasAllPermissions(OPERATOR, [PERMISSIONS.INCIDENT_VIEW, PERMISSIONS.DISPATCH_INITIATE])).toBe(true);
    expect(hasAllPermissions(OFFICER, [PERMISSIONS.INCIDENT_VIEW, PERMISSIONS.DISPATCH_INITIATE])).toBe(false);
    expect(hasPermission(null, PERMISSIONS.INCIDENT_VIEW)).toBe(false);
  });

  it("identifies scoped roles and default landing routes", () => {
    expect(isScopedRole(OFFICER)).toBe(true);
    expect(isScopedRole(OPERATOR)).toBe(false);
    expect(defaultRouteForRole(OFFICER)).toBe("/reports");
    expect(defaultRouteForRole(OPERATOR)).toBe("/dashboard");
    expect(defaultRouteForRole(null)).toBe("/login");
  });

  it("scopes field_officer navigation strictly away from control-room and admin modules", () => {
    const ids = getVisibleNavigation(OFFICER).flatMap((s) => s.items.map((i) => i.id));
    expect(ids).toEqual(["incidents", "reports", "notifications", "profile", "help"]);
    expect(ids).not.toContain("dashboard");
    expect(ids).not.toContain("live-operations");
    expect(ids).not.toContain("admin-audit");
  });

  it("exposes operational routes + audit logs to operator, and admin modules to admin", () => {
    const opIds = getVisibleNavigation(OPERATOR).flatMap((s) => s.items.map((i) => i.id));
    expect(opIds).toContain("dashboard");
    expect(opIds).toContain("live-operations");
    expect(opIds).toContain("admin-audit");
    expect(opIds).not.toContain("admin-users");

    const adminIds = getVisibleNavigation(ADMIN).flatMap((s) => s.items.map((i) => i.id));
    expect(adminIds).toContain("admin-users");
    expect(adminIds).toContain("admin-roles");
    expect(adminIds).toContain("admin-audit");
    expect(adminIds).not.toContain("live-operations");
  });

  it("generates breadcrumbs for operational routes", () => {
    expect(getBreadcrumbs("/dashboard", OPERATOR)).toEqual([{ label: "Dashboard" }]);
    expect(getBreadcrumbs("/admin/audit-logs", OPERATOR)).toEqual([{ label: "Administration" }, { label: "Audit Logs", path: undefined }]);
  });
});
