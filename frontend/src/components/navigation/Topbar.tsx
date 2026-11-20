import { ChevronLeft, ChevronRight, Menu, Moon, Sun } from "lucide-react";
import { useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../../app/AuthContext";
import { useRealtime } from "../../app/providers/RealtimeProvider";
import { useTheme } from "../../app/providers/ThemeProvider";
import { getBreadcrumbs } from "../../constants/navigation";
import { ROLE_META } from "../../constants/permissions";
import type { User } from "../../types";
import { SimulatedBadge } from "../common/Badge";
import { DropdownMenu } from "../feedback/DropdownMenu";
import { NotificationPanel } from "../feedback/NotificationPanel";
import { Breadcrumbs } from "./Breadcrumbs";

export function Topbar({
  user,
  sidebarCollapsed,
  onToggleCollapse,
  onOpenMobileMenu,
  onLogout,
}: {
  user: User;
  sidebarCollapsed: boolean;
  onToggleCollapse: () => void;
  onOpenMobileMenu: () => void;
  onLogout: () => void;
}) {
  const { features } = useAuth();
  const { wsState } = useRealtime();
  const { theme, toggleTheme } = useTheme();
  const { pathname } = useLocation();
  const navigate = useNavigate();

  const breadcrumbs = getBreadcrumbs(pathname, user);
  const roleLabel = ROLE_META[user.role]?.label ?? user.role.replace(/_/g, " ");

  return (
    <header className="topbar">
      <button
        type="button"
        className="btn-ghost btn-icon mobile-only"
        onClick={onOpenMobileMenu}
        aria-label="Open navigation menu"
      >
        <Menu size={18} aria-hidden="true" />
      </button>
      <button
        type="button"
        className="btn-ghost btn-icon desktop-only"
        onClick={onToggleCollapse}
        aria-label={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
        title={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
      >
        {sidebarCollapsed ? <ChevronRight size={16} aria-hidden="true" /> : <ChevronLeft size={16} aria-hidden="true" />}
      </button>

      <Breadcrumbs items={breadcrumbs} />
      <span className="spacer" />

      {features?.demo_mode !== false && <SimulatedBadge label="DEMO ENVIRONMENT" />}

      <span className={`conn conn-${wsState === "open" ? "ok" : "warn"}`} title="WebSocket real-time link status">
        <span className={`dot dot-${wsState === "open" ? "ok" : "warn"}`} aria-hidden="true" />
        <span>{wsState === "open" ? "Live" : "Reconnecting"}</span>
        <span className="muted small" data-testid="ws-state">
          {wsState}
        </span>
      </span>

      <button
        type="button"
        className="btn-ghost btn-icon"
        onClick={toggleTheme}
        aria-label={theme === "light" ? "Switch to dark mode" : "Switch to light mode"}
        title={theme === "light" ? "Switch to dark mode" : "Switch to light mode"}
      >
        {theme === "light" ? <Moon size={16} aria-hidden="true" /> : <Sun size={16} aria-hidden="true" />}
      </button>

      <NotificationPanel />

      <div className="user-menu">
        <DropdownMenu
          trigger={(open, toggle) => (
            <button
              type="button"
              className="btn-ghost btn-sm"
              onClick={toggle}
              aria-expanded={open}
              aria-label="Account menu"
            >
              <span className="avatar" aria-hidden="true">
                {user.display_name.slice(0, 1).toUpperCase()}
              </span>
              <div style={{ textAlign: "left" }}>
                <div className="user-name">{user.display_name}</div>
                <div className="user-role">{roleLabel}</div>
              </div>
            </button>
          )}
          items={[
            { id: "profile", label: "User Profile", onSelect: () => navigate("/profile") },
            { id: "help", label: "Help & Limitations", onSelect: () => navigate("/help") },
            { id: "logout", label: "Sign out", danger: true, onSelect: onLogout },
          ]}
        />
        <button type="button" className="btn-secondary btn-sm" onClick={onLogout}>
          Sign out
        </button>
      </div>
    </header>
  );
}
