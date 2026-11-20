import { Menu, Moon, Shield, Sun, X } from "lucide-react";
import { useState } from "react";
import { Link, Outlet } from "react-router-dom";
import { defaultRouteForRole } from "../../constants/permissions";
import { useAuth } from "../AuthContext";
import { useOptionalTheme } from "../providers/ThemeProvider";

export function PublicLayout() {
  const { user, logout } = useAuth();
  const themeCtx = useOptionalTheme();
  const [mobileOpen, setMobileOpen] = useState(false);

  const navLinks = [
    { label: "Home", href: "/#top" },
    { label: "Platform", href: "/#platform" },
    { label: "Solutions", href: "/#solutions" },
    { label: "Features", href: "/#features" },
    { label: "About", href: "/#about" },
    { label: "Contact", href: "/#contact" },
  ];

  return (
    <div className="public-page" id="top">
      <a href="#public-main" className="skip-link">
        Skip to content
      </a>
      <header className="public-header">
        <div className="public-container public-header-inner">
          <Link to="/" className="public-brand">
            <span className="brand-mark" aria-hidden="true">
              <Shield size={16} />
            </span>
            <span>CipherCop</span>
          </Link>

          <nav className="public-nav" aria-label="Public navigation">
            {navLinks.map((item) => (
              <a key={item.label} href={item.href}>
                {item.label}
              </a>
            ))}
          </nav>

          <div className="public-header-actions">
            {themeCtx && (
              <button
                type="button"
                className="btn-ghost btn-icon"
                onClick={themeCtx.toggleTheme}
                aria-label={themeCtx.theme === "light" ? "Switch to dark mode" : "Switch to light mode"}
                style={{ color: "#e2e8f0" }}
              >
                {themeCtx.theme === "light" ? <Moon size={16} /> : <Sun size={16} />}
              </button>
            )}
            {user ? (
              <>
                <Link to={defaultRouteForRole(user)} className="btn btn-primary btn-sm">
                  Open Console
                </Link>
                <button type="button" className="btn-secondary btn-sm" onClick={() => void logout()}>
                  Sign out
                </button>
              </>
            ) : (
              <>
                <Link to="/login" className="btn btn-secondary btn-sm">
                  Login
                </Link>
                <Link to="/register" className="btn btn-primary btn-sm">
                  Get Started
                </Link>
              </>
            )}
            <button
              type="button"
              className="btn-ghost btn-icon mobile-only"
              onClick={() => setMobileOpen((o) => !o)}
              aria-expanded={mobileOpen}
              aria-label="Toggle public menu"
              style={{ color: "#ffffff" }}
            >
              {mobileOpen ? <X size={18} /> : <Menu size={18} />}
            </button>
          </div>
        </div>
        <nav className={`public-mobile-nav ${mobileOpen ? "open" : ""}`} aria-label="Mobile public navigation">
          {navLinks.map((item) => (
            <a key={item.label} href={item.href} onClick={() => setMobileOpen(false)}>
              {item.label}
            </a>
          ))}
        </nav>
      </header>

      <main id="public-main" tabIndex={-1} style={{ flex: 1 }}>
        <Outlet />
      </main>

      <footer className="public-footer">
        <div className="public-container">
          <div className="footer-grid">
            <div>
              <div className="public-brand" style={{ marginBottom: "var(--s-2)" }}>
                <span className="brand-mark" aria-hidden="true">
                  <Shield size={16} />
                </span>
                <span>CipherCop Operations</span>
              </div>
              <p className="small">
                Public safety aerial operations, multi-source geospatial triage, and human-in-the-loop incident reporting platform for authorized agencies.
              </p>
            </div>
            <div>
              <div className="footer-title">Platform</div>
              <ul className="footer-links">
                <li><a href="/#platform">Platform Overview</a></li>
                <li><a href="/#solutions">Drone Fleet &amp; Telemetry</a></li>
                <li><a href="/#features">AI-Assisted Detection</a></li>
                <li><a href="/#about">Security &amp; Compliance</a></li>
              </ul>
            </div>
            <div>
              <div className="footer-title">Access</div>
              <ul className="footer-links">
                <li><Link to="/login">Operator Sign In</Link></li>
                <li><Link to="/register">Agency Access Request</Link></li>
                <li><Link to="/forgot-password">Password Recovery</Link></li>
                <li><Link to="/verify-otp">MFA / OTP Verification</Link></li>
              </ul>
            </div>
            <div>
              <div className="footer-title">Operational Notice</div>
              <p className="small">
                Flight simulation and synthetic telecom cross-checks are explicitly labelled. No autonomous enforcement or unapproved biometric identification is performed.
              </p>
            </div>
          </div>
          <div className="footer-bottom">
            <span>CipherCop 2026 Public Safety Drone Operations Platform</span>
            <span>Human-in-the-loop authorization required for all operational dispatches</span>
          </div>
        </div>
      </footer>
    </div>
  );
}
