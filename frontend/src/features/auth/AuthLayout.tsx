import { Moon, Shield, Sun } from "lucide-react";
import { ReactNode } from "react";
import { Link, useInRouterContext } from "react-router-dom";
import { SimulatedBadge } from "../../components/Common";
import { useOptionalTheme } from "../../app/providers/ThemeProvider";

export function SafeLink({ to, className, children }: { to: string; className?: string; children: ReactNode }) {
  const inRouter = useInRouterContext();
  if (inRouter) {
    return (
      <Link to={to} className={className}>
        {children}
      </Link>
    );
  }
  return (
    <a href={to} className={className}>
      {children}
    </a>
  );
}

export function AuthLayout({
  title = "CipherCop Operations Portal",
  subtitle = "Incident intake, geospatial verification, density analysis, and human-authorized drone dispatch.",
  imageSrc = "/images/control-room-ops.jpg",
  imageAlt = "Public safety dispatchers monitoring live geospatial maps and drone telemetry in a modern control room",
  children,
}: {
  title?: string;
  subtitle?: string;
  imageSrc?: string;
  imageAlt?: string;
  children: ReactNode;
}) {
  const themeCtx = useOptionalTheme();

  return (
    <div className="login-page">
      <aside className="login-brand">
        <div className="row" style={{ margin: 0, justifyContent: "space-between", width: "100%" }}>
          <SafeLink to="/" className="brand" >
            <span className="brand-mark" aria-hidden="true">
              <Shield size={16} />
            </span>
            <span style={{ color: "#ffffff" }}>CipherCop</span>
          </SafeLink>
          {themeCtx && (
            <button
              type="button"
              className="btn-ghost btn-sm"
              onClick={themeCtx.toggleTheme}
              aria-label={themeCtx.theme === "light" ? "Switch to dark mode" : "Switch to light mode"}
              style={{ color: "#cbd5e1" }}
            >
              {themeCtx.theme === "light" ? <Moon size={15} /> : <Sun size={15} />}
            </button>
          )}
        </div>
        <div className="login-brand-body">
          <div className="login-brand-visual">
            <img src={imageSrc} alt={imageAlt} />
          </div>
          <div>
            <h1>{title}</h1>
            <p>{subtitle}</p>
          </div>
        </div>
        <div className="login-meta">
          <div className="row" style={{ margin: 0 }}>
            <SimulatedBadge label="SIMULATED DATA" />
            <SafeLink to="/" className="small">
              Return to platform overview
            </SafeLink>
          </div>
        </div>
      </aside>
      <main className="login-main">
        <div className="login-card">{children}</div>
      </main>
    </div>
  );
}
