import { lazy, Suspense } from "react";
import { Navigate, Route, Routes } from "react-router-dom";
import { Skeleton } from "../../components/Common";
import { defaultRouteForRole, isScopedRole, PERMISSIONS } from "../../constants/permissions";
import { useAuth } from "../AuthContext";
import { LoginScreen } from "../LoginScreen";
import { ConsoleLayout } from "../layouts/ConsoleLayout";
import { PublicLayout } from "../layouts/PublicLayout";
import { NotFoundView } from "./ModuleScaffold";
import { ProtectedRoute, RoleRoute } from "./ProtectedRoute";

const LandingPage = lazy(() => import("../../features/landing/LandingPage"));
const RegisterPage = lazy(() => import("../../features/auth/RegisterPage").then((m) => ({ default: m.RegisterPage })));
const ForgotPasswordPage = lazy(() => import("../../features/auth/ForgotPasswordPage").then((m) => ({ default: m.ForgotPasswordPage })));
const ResetPasswordPage = lazy(() => import("../../features/auth/ResetPasswordPage").then((m) => ({ default: m.ResetPasswordPage })));
const OtpVerificationPage = lazy(() => import("../../features/auth/OtpVerificationPage").then((m) => ({ default: m.OtpVerificationPage })));
const EmailVerificationPage = lazy(() => import("../../features/auth/EmailVerificationPage").then((m) => ({ default: m.EmailVerificationPage })));
const OnboardingPage = lazy(() => import("../../features/onboarding/OnboardingPage").then((m) => ({ default: m.OnboardingPage })));
const DashboardPage = lazy(() => import("../../features/dashboard/DashboardPage").then((m) => ({ default: m.DashboardPage })));
const MissionsPage = lazy(() => import("../../features/missions/MissionsPage").then((m) => ({ default: m.MissionsPage })));
const DroneFleetPage = lazy(() => import("../../features/drones/DroneFleetPage").then((m) => ({ default: m.DroneFleetPage })));
const EmergencyResponsePage = lazy(() =>
  import("../../features/emergency-response/EmergencyResponsePage").then((m) => ({ default: m.EmergencyResponsePage })),
);
const LiveOperationsPage = lazy(() =>
  import("../../features/live-operations/LiveOperationsPage").then((m) => ({ default: m.LiveOperationsPage })),
);
const LiveMapPage = lazy(() => import("../../features/map/LiveMapPage").then((m) => ({ default: m.LiveMapPage })));
const AiSurveillancePage = lazy(() =>
  import("../../features/ai-surveillance/AiSurveillancePage").then((m) => ({ default: m.AiSurveillancePage })),
);
const EvidenceManagementPage = lazy(() =>
  import("../../features/evidence/EvidenceManagementPage").then((m) => ({ default: m.EvidenceManagementPage })),
);
const ReportsAnalyticsPage = lazy(() =>
  import("../../features/analytics/ReportsAnalyticsPage").then((m) => ({ default: m.ReportsAnalyticsPage })),
);
const AuditLogsPage = lazy(() =>
  import("../../features/administration/AuditLogsPage").then((m) => ({ default: m.AuditLogsPage })),
);
const RolesPermissionsPage = lazy(() =>
  import("../../features/administration/RolesPermissionsPage").then((m) => ({ default: m.RolesPermissionsPage })),
);
const UserManagementPage = lazy(() =>
  import("../../features/administration/UserManagementPage").then((m) => ({ default: m.UserManagementPage })),
);
const OrganizationManagementPage = lazy(() =>
  import("../../features/administration/OrganizationManagementPage").then((m) => ({
    default: m.OrganizationManagementPage,
  })),
);
const SystemSettingsPage = lazy(() =>
  import("../../features/administration/SystemSettingsPage").then((m) => ({ default: m.SystemSettingsPage })),
);
const NotificationsPage = lazy(() =>
  import("../../features/account/NotificationsPage").then((m) => ({ default: m.NotificationsPage })),
);
const ProfilePage = lazy(() =>
  import("../../features/account/ProfilePage").then((m) => ({ default: m.ProfilePage })),
);
const HelpSupportPage = lazy(() =>
  import("../../features/account/HelpSupportPage").then((m) => ({ default: m.HelpSupportPage })),
);
const ControlRoomWorkspace = lazy(() =>
  import("../../features/incidents/ControlRoomWorkspace").then((m) => ({ default: m.ControlRoomWorkspace })),
);

function RouteLoading() {
  return (
    <div style={{ padding: "var(--s-6)" }}>
      <Skeleton lines={5} />
    </div>
  );
}

function PublicLoginRoute() {
  const { user } = useAuth();
  if (user) return <Navigate to={defaultRouteForRole(user)} replace />;
  return <LoginScreen />;
}

function ReportsRoute() {
  const { user } = useAuth();
  return isScopedRole(user) ? <ControlRoomWorkspace mode="reports" /> : <ReportsAnalyticsPage />;
}

export function AppRouter() {
  return (
    <Suspense fallback={<RouteLoading />}>
      <Routes>
        <Route element={<PublicLayout />}>
          <Route path="/" element={<LandingPage />} />
        </Route>

        <Route path="/login" element={<PublicLoginRoute />} />
        <Route path="/register" element={<RegisterPage />} />
        <Route path="/forgot-password" element={<ForgotPasswordPage />} />
        <Route path="/reset-password" element={<ResetPasswordPage />} />
        <Route path="/verify-otp" element={<OtpVerificationPage />} />
        <Route path="/verify-email" element={<EmailVerificationPage />} />

        <Route element={<ProtectedRoute />}>
          <Route element={<ConsoleLayout />}>
            <Route
              path="/onboarding"
              element={
                <RoleRoute requireVerified={false}>
                  <OnboardingPage />
                </RoleRoute>
              }
            />
            <Route
              path="/dashboard"
              element={
                <RoleRoute disallowScopedRole requiredAnyPermissions={[PERMISSIONS.INCIDENT_VIEW]}>
                  <DashboardPage />
                </RoleRoute>
              }
            />
            <Route
              path="/incidents"
              element={
                <RoleRoute requiredAnyPermissions={[PERMISSIONS.INCIDENT_VIEW, PERMISSIONS.INPUT_SUBMIT_REPORT]}>
                  <ControlRoomWorkspace mode="incidents" />
                </RoleRoute>
              }
            />
            <Route
              path="/reports"
              element={
                <RoleRoute requiredAnyPermissions={[PERMISSIONS.REPORT_VIEW]}>
                  <ReportsRoute />
                </RoleRoute>
              }
            />
            <Route
              path="/live-operations"
              element={
                <RoleRoute disallowScopedRole requiredAnyPermissions={[PERMISSIONS.DISPATCH_VIEW]}>
                  <LiveOperationsPage />
                </RoleRoute>
              }
            />
            <Route
              path="/missions"
              element={
                <RoleRoute disallowScopedRole requiredAnyPermissions={[PERMISSIONS.DISPATCH_VIEW]}>
                  <MissionsPage />
                </RoleRoute>
              }
            />
            <Route
              path="/fleet"
              element={
                <RoleRoute disallowScopedRole requiredAnyPermissions={[PERMISSIONS.DISPATCH_VIEW]}>
                  <DroneFleetPage />
                </RoleRoute>
              }
            />
            <Route
              path="/ai-surveillance"
              element={
                <RoleRoute disallowScopedRole requiredAnyPermissions={[PERMISSIONS.ANALYSIS_RUN, PERMISSIONS.INCIDENT_CLASSIFY]}>
                  <AiSurveillancePage />
                </RoleRoute>
              }
            />
            <Route
              path="/emergency"
              element={
                <RoleRoute disallowScopedRole requiredAnyPermissions={[PERMISSIONS.INCIDENT_UPDATE, PERMISSIONS.DISPATCH_VIEW]}>
                  <EmergencyResponsePage />
                </RoleRoute>
              }
            />
            <Route
              path="/map"
              element={
                <RoleRoute disallowScopedRole requiredAnyPermissions={[PERMISSIONS.INCIDENT_VIEW]}>
                  <LiveMapPage />
                </RoleRoute>
              }
            />
            <Route
              path="/evidence"
              element={
                <RoleRoute disallowScopedRole requiredAnyPermissions={[PERMISSIONS.INCIDENT_VIEW]}>
                  <EvidenceManagementPage />
                </RoleRoute>
              }
            />
            <Route
              path="/admin/users"
              element={
                <RoleRoute disallowScopedRole requiredAnyPermissions={[PERMISSIONS.USER_MANAGE]}>
                  <UserManagementPage />
                </RoleRoute>
              }
            />
            <Route
              path="/admin/organizations"
              element={
                <RoleRoute disallowScopedRole requiredAnyPermissions={[PERMISSIONS.USER_MANAGE]}>
                  <OrganizationManagementPage />
                </RoleRoute>
              }
            />
            <Route
              path="/admin/roles"
              element={
                <RoleRoute disallowScopedRole requiredAnyPermissions={[PERMISSIONS.USER_MANAGE]}>
                  <RolesPermissionsPage />
                </RoleRoute>
              }
            />
            <Route
              path="/admin/audit-logs"
              element={
                <RoleRoute disallowScopedRole requiredAnyPermissions={[PERMISSIONS.AUDIT_VIEW_LIMITED, PERMISSIONS.AUDIT_VIEW_ALL]}>
                  <AuditLogsPage />
                </RoleRoute>
              }
            />
            <Route
              path="/admin/settings"
              element={
                <RoleRoute disallowScopedRole requiredAnyPermissions={[PERMISSIONS.USER_MANAGE]}>
                  <SystemSettingsPage />
                </RoleRoute>
              }
            />
            <Route path="/notifications" element={<NotificationsPage />} />
            <Route path="/profile" element={<ProfilePage />} />
            <Route path="/help" element={<HelpSupportPage />} />
            <Route path="*" element={<NotFoundView />} />
          </Route>
        </Route>

        <Route path="*" element={<NotFoundView />} />
      </Routes>
    </Suspense>
  );
}
