import type { Role, RoleMetadata, User } from "../types";

/** Mirrors backend/app/core/permissions.py exactly. Frontend checks only guide UX; backend enforces all routes. */
export const PERMISSIONS = {
  INCIDENT_VIEW: "incident.view",
  INCIDENT_CREATE: "incident.create",
  INCIDENT_UPDATE: "incident.update",
  INCIDENT_CLASSIFY: "incident.classify",
  INCIDENT_CORRECT_LOCATION: "incident.correct_location",
  DISPATCH_INITIATE: "dispatch.initiate",
  DISPATCH_VIEW: "dispatch.view",
  REPORT_VIEW: "report.view",
  REPORT_CREATE: "report.create",
  REPORT_SHARE: "report.share",
  INPUT_SUBMIT: "input.submit",
  INPUT_SUBMIT_REPORT: "input.submit_report",
  ANALYSIS_RUN: "analysis.run",
  APPROVAL_REQUEST: "approval.request",
  APPROVAL_DECIDE: "approval.decide",
  AUDIT_VIEW_LIMITED: "audit.view_limited",
  AUDIT_VIEW_ALL: "audit.view_all",
  USER_MANAGE: "user.manage",
} as const;

export type Permission = (typeof PERMISSIONS)[keyof typeof PERMISSIONS];

export const ROLE_META: Record<Role, RoleMetadata> = {
  operator: {
    role: "operator",
    label: "Control Room Operator",
    enterpriseMapping: "Control Room Officer / Drone Operator",
    description: "Ingests multi-source reports, verifies locations/classifications, runs density analysis, and initiates simulated drone dispatch.",
    defaultPath: "/dashboard",
    scoped: false,
  },
  field_officer: {
    role: "field_officer",
    label: "Field Officer",
    enterpriseMapping: "Police / Law Enforcement & Emergency Response Field Unit",
    description: "Submits field radio transcripts and views incidents/reports explicitly shared with their account.",
    defaultPath: "/reports",
    scoped: true,
  },
  supervisor: {
    role: "supervisor",
    label: "Command Supervisor",
    enterpriseMapping: "Senior Law Enforcement Oversight",
    description: "Full control-room operations plus global audit log oversight and sensitive approval decisions (P2).",
    defaultPath: "/dashboard",
    scoped: false,
  },
  admin: {
    role: "admin",
    label: "System Administrator",
    enterpriseMapping: "Super Administrator",
    description: "Platform governance, user/role administration, and full audit log visibility. Operational dispatch disabled by default.",
    defaultPath: "/dashboard",
    scoped: false,
  },
};

export interface RoleCapabilityRow {
  role: Role;
  modules: string;
  view: string;
  create: string;
  update: string;
  approve: string;
  operationalDispatch: string;
  evidenceAccess: string;
  adminAccess: string;
}

export const ROLE_CAPABILITY_MATRIX: RoleCapabilityRow[] = [
  {
    role: "operator",
    modules: "Dashboard, Live Ops, Missions, Fleet, AI, Incidents, Emergency, Map, Evidence, Reports, Limited Audit",
    view: "All control-room incidents & reports; own/created audit records",
    create: "Audio/video/manual inputs, incidents, simulated dispatches, reports",
    update: "Incident status, location resolution, scenario classification, report sharing",
    approve: "Request P2 approvals only (cannot decide)",
    operationalDispatch: "Allowed (simulation only, operator confirmation required)",
    evidenceAccess: "View incident observations, density metrics & shared reports",
    adminAccess: "Limited audit logs only",
  },
  {
    role: "field_officer",
    modules: "Shared Reports, Scoped Incident Field Reports, Notifications, Profile, Help",
    view: "Strictly scoped to reports & incidents explicitly shared with user",
    create: "Manual field transcripts & public tips (`input.submit_report`)",
    update: "None",
    approve: "None",
    operationalDispatch: "Denied (403 FORBIDDEN)",
    evidenceAccess: "Shared reports and associated density views only",
    adminAccess: "None",
  },
  {
    role: "supervisor",
    modules: "All Operational Modules + Global Audit Logs",
    view: "All incidents, reports, dispatches, and full audit trail",
    create: "Inputs, incidents, dispatches, reports, P2 approval requests",
    update: "Incident triage, classification, location resolution, report sharing",
    approve: "Decide P2 approvals (cannot self-approve own request)",
    operationalDispatch: "Allowed (simulation only)",
    evidenceAccess: "Full operational observation & report access",
    adminAccess: "Full audit logs (`audit.view_all`); no user management",
  },
  {
    role: "admin",
    modules: "Dashboard, Incidents, Reports, Administration (Users, Orgs, Roles, Audit Logs, Settings)",
    view: "Incidents, reports, full audit trail (`audit.view_all`)",
    create: "User/config administration (pending backend CRUD); configurable via ADMIN_EXTRA_PERMISSIONS",
    update: "System & user administration",
    approve: "Denied by default",
    operationalDispatch: "Denied by default",
    evidenceAccess: "Metadata/audit oversight (configurable)",
    adminAccess: "Full administration & audit logs",
  },
];

export function hasPermission(user: User | null | undefined, permission: string): boolean {
  return !!user && user.permissions.includes(permission);
}

export function hasAnyPermission(user: User | null | undefined, permissions?: readonly string[]): boolean {
  if (!permissions || permissions.length === 0) return !!user;
  return !!user && permissions.some((p) => user.permissions.includes(p));
}

export function hasAllPermissions(user: User | null | undefined, permissions?: readonly string[]): boolean {
  if (!permissions || permissions.length === 0) return !!user;
  return !!user && permissions.every((p) => user.permissions.includes(p));
}

export function isScopedRole(user: User | null | undefined): boolean {
  return user?.role === "field_officer";
}

export function defaultRouteForRole(user: User | null | undefined): string {
  if (!user) return "/login";
  return ROLE_META[user.role]?.defaultPath ?? "/dashboard";
}
