import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { Link, Outlet } from "react-router-dom";
import { Sidebar } from "../../components/navigation/Sidebar";
import { Topbar } from "../../components/navigation/Topbar";
import { ToastContainer } from "../../components/feedback/ToastContainer";
import { isScopedRole } from "../../constants/permissions";
import { loadUserPreferences } from "../../services/authentication/preferences";
import { useAuth } from "../AuthContext";
import { RealtimeProvider, useRealtime } from "../providers/RealtimeProvider";

const SIDEBAR_KEY = "ciphercop.sidebarCollapsed";

interface ScopedRealtimeContextValue {
  setScopedIncidentIds: (ids: string[]) => void;
}

const ScopedRealtimeCtx = createContext<ScopedRealtimeContextValue>({
  setScopedIncidentIds: () => {},
});

export function useScopedRealtime() {
  return useContext(ScopedRealtimeCtx);
}

function ConnectivityBanner() {
  const { wsState } = useRealtime();
  const { secondsUntilExpiry, logout } = useAuth();
  const [isOnline, setIsOnline] = useState<boolean>(() => (typeof navigator === "undefined" ? true : navigator.onLine));

  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, []);

  const expiringSoon = secondsUntilExpiry !== null && secondsUntilExpiry > 0 && secondsUntilExpiry <= 300;

  if (isOnline && wsState !== "closed" && !expiringSoon) return null;

  return (
    <>
      {!isOnline && (
        <div className="critical-alert-strip" role="alert" data-testid="browser-offline-strip">
          <span>Browser network offline. Commands cannot reach the server until connectivity is restored.</span>
        </div>
      )}
      {wsState === "closed" && (
        <div className="critical-alert-strip" role="alert" data-testid="ws-disconnected-strip">
          <span>Real-time WebSocket disconnected. Attempting automatic reconnect; state will resync via REST.</span>
        </div>
      )}
      {expiringSoon && (
        <div className="critical-alert-strip" role="alert" data-testid="session-expiring-strip">
          <span>Session expires in {Math.ceil((secondsUntilExpiry ?? 0) / 60)} min. Re-authenticate before initiating critical dispatches.</span>
          <button type="button" className="btn-secondary btn-sm" onClick={() => void logout()}>
            Sign out &amp; renew
          </button>
        </div>
      )}
    </>
  );
}

export function ConsoleLayout() {
  const { user, token, verificationStatus, logout } = useAuth();
  const [collapsed, setCollapsed] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem(SIDEBAR_KEY);
      if (saved !== null) return saved === "true";
      if (user) return loadUserPreferences(user.id).sidebarCollapsedDefault;
    } catch {
      /* ignore */
    }
    return false;
  });
  const [mobileOpen, setMobileOpen] = useState(false);
  const [scopedIncidentIds, setScopedIncidentIds] = useState<string[]>([]);

  useEffect(() => {
    try {
      localStorage.setItem(SIDEBAR_KEY, String(collapsed));
    } catch {
      /* ignore */
    }
  }, [collapsed]);

  const handleSetIds = useCallback((ids: string[]) => {
    setScopedIncidentIds((prev) => (prev.join(",") === ids.join(",") ? prev : ids));
  }, []);

  if (!user) return null;
  const scoped = isScopedRole(user);

  return (
    <RealtimeProvider token={token} scopeAll={!scoped} incidentIds={scoped ? scopedIncidentIds : undefined}>
      <ScopedRealtimeCtx.Provider value={{ setScopedIncidentIds: handleSetIds }}>
        <a href="#main-content" className="skip-link">
          Skip to main content
        </a>
        <div className="shell">
          <Sidebar
            user={user}
            collapsed={collapsed}
            mobileOpen={mobileOpen}
            onCloseMobile={() => setMobileOpen(false)}
            onLogout={() => void logout()}
          />
          <div className="main">
            <Topbar
              user={user}
              sidebarCollapsed={collapsed}
              onToggleCollapse={() => setCollapsed((c) => !c)}
              onOpenMobileMenu={() => setMobileOpen(true)}
              onLogout={() => void logout()}
            />
            <ConnectivityBanner />
            {verificationStatus !== "verified" && (
              <div className="critical-alert-strip" role="alert">
                <span>Account verification is pending. Complete verification in onboarding to access operational modules.</span>
                <Link to="/onboarding" className="btn btn-secondary btn-sm">
                  Open Onboarding
                </Link>
              </div>
            )}
            <main id="main-content" tabIndex={-1} className="workspace">
              <Outlet />
            </main>
          </div>
          <ToastContainer />
        </div>
      </ScopedRealtimeCtx.Provider>
    </RealtimeProvider>
  );
}
