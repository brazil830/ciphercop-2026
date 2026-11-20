import { ReactNode } from "react";
import { Link, Navigate, Outlet, useLocation } from "react-router-dom";
import { Panel, Skeleton } from "../../components/Common";
import { PageHeader } from "../../components/navigation/PageHeader";
import { defaultRouteForRole, hasAnyPermission, isScopedRole } from "../../constants/permissions";
import { useAuth } from "../AuthContext";

export function ProtectedRoute({ children }: { children?: ReactNode }) {
  const { user, isRestoring } = useAuth();
  const location = useLocation();

  if (isRestoring) {
    return (
      <div className="login-main" style={{ minHeight: "100vh" }}>
        <div className="login-card">
          <h2>Restoring session...</h2>
          <Skeleton lines={4} />
        </div>
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  }

  return children ? <>{children}</> : <Outlet />;
}

export function RoleRoute({
  requiredAnyPermissions,
  disallowScopedRole = false,
  requireVerified = true,
  children,
}: {
  requiredAnyPermissions?: readonly string[];
  disallowScopedRole?: boolean;
  requireVerified?: boolean;
  children: ReactNode;
}) {
  const { user, verificationStatus } = useAuth();
  if (!user) return <Navigate to="/login" replace />;

  if (requireVerified && verificationStatus !== "verified") {
    return <Navigate to="/onboarding" replace />;
  }

  const deniedByScope = disallowScopedRole && isScopedRole(user);
  const deniedByPermission = !hasAnyPermission(user, requiredAnyPermissions);

  if (deniedByScope || deniedByPermission) {
    const home = defaultRouteForRole(user);
    return (
      <div role="alert" data-testid="access-denied">
        <PageHeader
          title="Access Restricted"
          subtitle="Your current account role does not have permission to open this operational module."
        />
        <Panel title="403 — Authorization Required">
          <p>
            Signed in as <strong>{user.display_name}</strong> ({user.role.replace(/_/g, " ")}).
            Every restricted endpoint is independently enforced on the backend.
          </p>
          <div className="row">
            <Link to={home} className="btn btn-primary">
              Return to authorized workspace
            </Link>
          </div>
        </Panel>
      </div>
    );
  }

  return <>{children}</>;
}
