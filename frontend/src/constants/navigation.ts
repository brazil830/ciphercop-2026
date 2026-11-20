import type { User } from "../types";
import { hasAnyPermission, isScopedRole, PERMISSIONS } from "./permissions";

export type NavSectionId = "operations" | "administration" | "account";

export type NavIconKey =
  | "dashboard"
  | "live_ops"
  | "missions"
  | "fleet"
  | "ai"
  | "incidents"
  | "emergency"
  | "map"
  | "evidence"
  | "reports"
  | "users"
  | "orgs"
  | "roles"
  | "audit"
  | "settings"
  | "notifications"
  | "profile"
  | "help";

export interface NavItemConfig {
  id: string;
  label: string;
  path: string;
  section: NavSectionId;
  icon: NavIconKey;
  description: string;
  requiredAnyPermissions?: readonly string[];
  hideForScopedRole?: boolean;
}

export interface NavSectionConfig {
  id: NavSectionId;
  label: string;
  items: NavItemConfig[];
}

/** Complete 18 route navigation items (+ Logout action = 19 items per Prompt section 6). */
export const NAV_ITEMS: NavItemConfig[] = [
  // Primary Operations (1-10)
  {
    id: "dashboard",
    label: "Dashboard",
    path: "/dashboard",
    section: "operations",
    icon: "dashboard",
    description: "Main command-center operational overview and triage console",
    requiredAnyPermissions: [PERMISSIONS.INCIDENT_VIEW],
    hideForScopedRole: true,
  },
  {
    id: "live-operations",
    label: "Live Operations",
    path: "/live-operations",
    section: "operations",
    icon: "live_ops",
    description: "Live telemetry, interactive flight map, and safety controls",
    requiredAnyPermissions: [PERMISSIONS.DISPATCH_VIEW],
    hideForScopedRole: true,
  },
  {
    id: "missions",
    label: "Mission Management",
    path: "/missions",
    section: "operations",
    icon: "missions",
    description: "Mission planning, dispatch workflow, and mission lifecycle",
    requiredAnyPermissions: [PERMISSIONS.DISPATCH_VIEW],
    hideForScopedRole: true,
  },
  {
    id: "fleet",
    label: "Drone Fleet",
    path: "/fleet",
    section: "operations",
    icon: "fleet",
    description: "Drone inventory, simulation unit telemetry, and hardware status",
    requiredAnyPermissions: [PERMISSIONS.DISPATCH_VIEW],
    hideForScopedRole: true,
  },
  {
    id: "ai-surveillance",
    label: "AI Surveillance",
    path: "/ai-surveillance",
    section: "operations",
    icon: "ai",
    description: "Whisper speech, YOLO person density, and human verification",
    requiredAnyPermissions: [PERMISSIONS.ANALYSIS_RUN, PERMISSIONS.INCIDENT_CLASSIFY],
    hideForScopedRole: true,
  },
  {
    id: "incidents",
    label: "Incident Management",
    path: "/incidents",
    section: "operations",
    icon: "incidents",
    description: "Incident queue, evidence timeline, and field report intake",
    requiredAnyPermissions: [PERMISSIONS.INCIDENT_VIEW, PERMISSIONS.INPUT_SUBMIT_REPORT],
  },
  {
    id: "emergency",
    label: "Emergency Response",
    path: "/emergency",
    section: "operations",
    icon: "emergency",
    description: "Priority emergency coordination and response assignment",
    requiredAnyPermissions: [PERMISSIONS.INCIDENT_UPDATE, PERMISSIONS.DISPATCH_VIEW],
    hideForScopedRole: true,
  },
  {
    id: "map",
    label: "Live Map",
    path: "/map",
    section: "operations",
    icon: "map",
    description: "Interactive GIS layers, H3 density cells, and perimeters",
    requiredAnyPermissions: [PERMISSIONS.INCIDENT_VIEW],
    hideForScopedRole: true,
  },
  {
    id: "evidence",
    label: "Evidence Management",
    path: "/evidence",
    section: "operations",
    icon: "evidence",
    description: "Protected observations, input provenance, and access audit",
    requiredAnyPermissions: [PERMISSIONS.INCIDENT_VIEW],
    hideForScopedRole: true,
  },
  {
    id: "reports",
    label: "Reports & Analytics",
    path: "/reports",
    section: "operations",
    icon: "reports",
    description: "Scenario reports, field sharing, and operational analytics",
    requiredAnyPermissions: [PERMISSIONS.REPORT_VIEW],
  },

  // Administration (11-15)
  {
    id: "admin-users",
    label: "User Management",
    path: "/admin/users",
    section: "administration",
    icon: "users",
    description: "Operator, supervisor, and field officer account administration",
    requiredAnyPermissions: [PERMISSIONS.USER_MANAGE],
    hideForScopedRole: true,
  },
  {
    id: "admin-organizations",
    label: "Organization Management",
    path: "/admin/organizations",
    section: "administration",
    icon: "orgs",
    description: "Agency units, jurisdiction verification, and command centers",
    requiredAnyPermissions: [PERMISSIONS.USER_MANAGE],
    hideForScopedRole: true,
  },
  {
    id: "admin-roles",
    label: "Roles & Permissions",
    path: "/admin/roles",
    section: "administration",
    icon: "roles",
    description: "Centralized RBAC capability matrix and server role enforcement",
    requiredAnyPermissions: [PERMISSIONS.USER_MANAGE],
    hideForScopedRole: true,
  },
  {
    id: "admin-audit",
    label: "Audit Logs",
    path: "/admin/audit-logs",
    section: "administration",
    icon: "audit",
    description: "Append-only operational and security audit event log",
    requiredAnyPermissions: [PERMISSIONS.AUDIT_VIEW_LIMITED, PERMISSIONS.AUDIT_VIEW_ALL],
    hideForScopedRole: true,
  },
  {
    id: "admin-settings",
    label: "System Settings",
    path: "/admin/settings",
    section: "administration",
    icon: "settings",
    description: "Runtime feature flags, simulation boundaries, and retention status",
    requiredAnyPermissions: [PERMISSIONS.USER_MANAGE],
    hideForScopedRole: true,
  },

  // Account & Support (16-18; Logout is #19 action in sidebar footer)
  {
    id: "notifications",
    label: "Notifications",
    path: "/notifications",
    section: "account",
    icon: "notifications",
    description: "Real-time operational alerts and WebSocket event stream",
  },
  {
    id: "profile",
    label: "User Profile",
    path: "/profile",
    section: "account",
    icon: "profile",
    description: "Authenticated account details, permissions, and preferences",
  },
  {
    id: "help",
    label: "Help & Support",
    path: "/help",
    section: "account",
    icon: "help",
    description: "Control-room runbook, safety guardrails, and known limitations",
  },
];

const SECTION_LABELS: Record<NavSectionId, string> = {
  operations: "Operations",
  administration: "Administration",
  account: "Account & Support",
};

export function isNavItemVisible(item: NavItemConfig, user: User | null | undefined): boolean {
  if (!user) return false;
  if (item.hideForScopedRole && isScopedRole(user)) return false;
  return hasAnyPermission(user, item.requiredAnyPermissions);
}

export function getVisibleNavigation(user: User | null | undefined): NavSectionConfig[] {
  const order: NavSectionId[] = ["operations", "administration", "account"];
  return order
    .map((id) => ({
      id,
      label: SECTION_LABELS[id],
      items: NAV_ITEMS.filter((item) => item.section === id && isNavItemVisible(item, user)),
    }))
    .filter((section) => section.items.length > 0);
}

export function getRouteMeta(pathname: string): NavItemConfig | undefined {
  return NAV_ITEMS.find((item) => pathname === item.path || pathname.startsWith(`${item.path}/`));
}

export function getRouteTitle(pathname: string): string {
  return getRouteMeta(pathname)?.label ?? "CipherCop Control Room";
}

export interface BreadcrumbItem {
  label: string;
  path?: string;
}

export function getBreadcrumbs(pathname: string, user: User | null | undefined): BreadcrumbItem[] {
  const homePath = isScopedRole(user) ? "/reports" : "/dashboard";
  const meta = getRouteMeta(pathname);
  if (!meta) return [{ label: "Console", path: homePath }, { label: "Not Found" }];
  if (meta.path === homePath) return [{ label: meta.label }];
  return [
    { label: SECTION_LABELS[meta.section] },
    { label: meta.label, path: meta.path !== pathname ? meta.path : undefined },
  ];
}
