import {
  AlertTriangle,
  Bell,
  Building2,
  ChevronDown,
  ChevronRight,
  Compass,
  Cpu,
  Crosshair,
  FileText,
  FolderLock,
  HelpCircle,
  LayoutDashboard,
  LogOut,
  Map as MapIcon,
  Radio,
  ScrollText,
  Settings,
  Shield,
  ShieldCheck,
  Siren,
  User as UserIcon,
  Users,
  X,
} from "lucide-react";
import { useState } from "react";
import { NavLink } from "react-router-dom";
import { getVisibleNavigation, NavIconKey, NavSectionId } from "../../constants/navigation";
import type { User } from "../../types";

const NAV_ICONS: Record<NavIconKey, typeof LayoutDashboard> = {
  dashboard: LayoutDashboard,
  live_ops: Radio,
  missions: Compass,
  fleet: Crosshair,
  ai: Cpu,
  incidents: AlertTriangle,
  emergency: Siren,
  map: MapIcon,
  evidence: FolderLock,
  reports: FileText,
  users: Users,
  orgs: Building2,
  roles: ShieldCheck,
  audit: ScrollText,
  settings: Settings,
  notifications: Bell,
  profile: UserIcon,
  help: HelpCircle,
};

export function Sidebar({
  user,
  collapsed,
  mobileOpen,
  onCloseMobile,
  onLogout,
}: {
  user: User;
  collapsed: boolean;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  onLogout: () => void;
}) {
  const sections = getVisibleNavigation(user);
  const [openSections, setOpenSections] = useState<Record<NavSectionId, boolean>>({
    operations: true,
    administration: true,
    account: true,
  });

  const toggleSection = (id: NavSectionId) => {
    setOpenSections((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  return (
    <>
      <div
        className={`sidebar-backdrop ${mobileOpen ? "open" : ""}`}
        aria-hidden={!mobileOpen}
        onClick={onCloseMobile}
      />
      <aside
        className={`sidebar ${collapsed ? "collapsed" : ""} ${mobileOpen ? "mobile-open" : ""}`}
        aria-label="Primary navigation"
      >
        <div className="brand">
          <span className="brand-mark" aria-hidden="true">
            <Shield size={16} />
          </span>
          <span className="brand-text">CipherCop</span>
          <span className="spacer mobile-only" />
          <button
            type="button"
            className="btn-ghost btn-sm mobile-only"
            onClick={onCloseMobile}
            aria-label="Close navigation menu"
            style={{ color: "#ffffff" }}
          >
            <X size={16} />
          </button>
        </div>

        <div className="sidebar-scroll">
          <nav className="nav" aria-label="Primary">
            {sections.map((section) => {
              const expanded = collapsed || openSections[section.id];
              return (
                <div key={section.id} className="nav-group">
                  <button
                    type="button"
                    className="nav-group-toggle"
                    aria-expanded={expanded}
                    onClick={() => toggleSection(section.id)}
                  >
                    <span>{section.label}</span>
                    {expanded ? <ChevronDown size={12} aria-hidden="true" /> : <ChevronRight size={12} aria-hidden="true" />}
                  </button>
                  {expanded &&
                    section.items.map((item) => {
                      const LucideIcon = NAV_ICONS[item.icon];
                      return (
                        <NavLink
                          key={item.id}
                          to={item.path}
                          title={item.label}
                          className="nav-item"
                          onClick={onCloseMobile}
                        >
                          <LucideIcon size={16} aria-hidden="true" />
                          <span className="nav-label">{item.label}</span>
                        </NavLink>
                      );
                    })}
                </div>
              );
            })}
          </nav>
        </div>

        <div className="sidebar-foot">
          <button type="button" className="nav-item sidebar-logout" onClick={onLogout} title="Logout">
            <LogOut size={16} aria-hidden="true" />
            <span className="nav-label">Logout</span>
          </button>
          <div className="sidebar-foot-text">Simulated drone &amp; cell-tower data</div>
        </div>
      </aside>
    </>
  );
}
