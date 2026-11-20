import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PERMISSIONS } from "../constants/permissions";
import type { User } from "../types";

vi.mock("../features/map/MapView", () => ({ MapView: () => <div data-testid="map-stub" /> }));

import { App, navForRole } from "./App";

const OPERATOR: User = {
  id: "u-op",
  username: "operator",
  display_name: "Demo Operator",
  role: "operator",
  permissions: [
    PERMISSIONS.INCIDENT_VIEW,
    PERMISSIONS.INPUT_SUBMIT,
    PERMISSIONS.INPUT_SUBMIT_REPORT,
    PERMISSIONS.DISPATCH_INITIATE,
    PERMISSIONS.DISPATCH_VIEW,
    PERMISSIONS.REPORT_VIEW,
    PERMISSIONS.REPORT_CREATE,
    PERMISSIONS.REPORT_SHARE,
    PERMISSIONS.AUDIT_VIEW_LIMITED,
    PERMISSIONS.INCIDENT_CLASSIFY,
    PERMISSIONS.ANALYSIS_RUN,
  ],
};
const OFFICER: User = {
  id: "u-fo",
  username: "field_officer",
  display_name: "Demo Field Officer",
  role: "field_officer",
  permissions: [PERMISSIONS.INCIDENT_VIEW, PERMISSIONS.REPORT_VIEW, PERMISSIONS.INPUT_SUBMIT_REPORT],
};
const ADMIN: User = {
  id: "u-ad",
  username: "admin",
  display_name: "Demo Admin",
  role: "admin",
  permissions: [PERMISSIONS.INCIDENT_VIEW, PERMISSIONS.REPORT_VIEW, PERMISSIONS.AUDIT_VIEW_ALL, PERMISSIONS.USER_MANAGE],
};

const INCIDENT = {
  id: "11111111-1111-1111-1111-111111111111",
  status: "awaiting_review",
  scenario: "crowd",
  reported_location: "near the central bus stand",
  location: { latitude: 13.0827, longitude: 80.2707, resolution_status: "resolved", source: "walkie_talkie" },
  geometry: { type: "Point", coordinates: [80.2707, 13.0827] },
  h3_cell: null,
  created_at: "2026-11-19T10:00:00Z",
  updated_at: "2026-11-19T10:00:00Z",
};
const REPORT = {
  report_id: "r1",
  incident_id: INCIDENT.id,
  scenario: "crowd",
  summary: "Shared crowd report",
  findings: [],
  density: null,
  suggested_response: [],
  limitations: ["Density is an estimate."],
  annotations: [],
  created_by: "x",
  created_at: "2026-11-19T10:05:00Z",
};

class DummySocket {
  onopen = null;
  onclose = null;
  onmessage = null;
  onerror = null;
  send() {}
  close() {}
}

function installFetch(user: User) {
  const json = (b: unknown) => new Response(JSON.stringify(b), { status: 200, headers: { "Content-Type": "application/json" } });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      if (url.endsWith("/health")) return json({ status: "ok" });
      if (url.endsWith("/features")) return json({ face_match_enabled: false, demo_mode: true, drone_mode: "simulation" });
      if (url.endsWith("/users/me")) return json(user);
      if (url.includes("/incidents?")) return json({ items: [INCIDENT], total: 1, limit: 100, offset: 0 });
      if (url.endsWith(`/incidents/${INCIDENT.id}`)) return json({ ...INCIDENT, observations: [] });
      if (url.endsWith("/reports")) return json({ incident_id: INCIDENT.id, reports: [REPORT] });
      if (url.endsWith("/density")) return json({ incident_id: INCIDENT.id, estimates: [], comparison_status: null, selected_source: null, source_status: [], limitations: [] });
      if (url.endsWith("/dispatches")) return json({ incident_id: INCIDENT.id, dispatches: [] });
      if (url.includes("/audit-events")) return json({ items: [], total: 0, limit: 200, offset: 0 });
      if (url.includes("/metrics")) return json({ incident_id: INCIDENT.id, failed_stages: [], total_input_to_dispatch_s: null, inputs: [] });
      return new Response(JSON.stringify({ error: { code: "RESOURCE_NOT_FOUND", message: "nope" } }), { status: 404 });
    }),
  );
}

beforeEach(() => {
  vi.stubGlobal("WebSocket", DummySocket);
  sessionStorage.clear();
  localStorage.clear();
  window.history.replaceState({}, "", "/");
  delete document.documentElement.dataset.theme;
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe("role-aware navigation", () => {
  it("gives field officers only scoped incidents, reports and utility routes", () => {
    expect(navForRole(OFFICER)).toEqual(["incidents", "reports", "notifications", "profile", "help"]);
    expect(navForRole(OPERATOR)).toContain("dashboard");
    expect(navForRole(OPERATOR)).toContain("live-operations");
    expect(navForRole(OPERATOR)).not.toContain("admin-users");
    expect(navForRole(ADMIN)).toContain("admin-users");
    expect(navForRole(ADMIN)).not.toContain("live-operations");
  });
});

describe("role-based rendering & shell", () => {
  it("renders the public landing page at / and redirects protected routes to login when signed out", async () => {
    installFetch(OPERATOR);
    const { unmount } = render(<App />);
    expect(await screen.findByRole("heading", { name: /operational drone dispatch/i })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /access platform/i })).toBeInTheDocument();
    unmount();

    render(
      <MemoryRouter initialEntries={["/dashboard"]}>
        <App />
      </MemoryRouter>,
    );
    expect(await screen.findByRole("button", { name: /sign in/i })).toBeInTheDocument();
  });

  it("operator sees command center dashboard metrics, map and alerts on /dashboard", async () => {
    installFetch(OPERATOR);
    sessionStorage.setItem("ciphercop.session", "tok");
    render(
      <MemoryRouter initialEntries={["/dashboard"]}>
        <App />
      </MemoryRouter>,
    );
    expect(await screen.findByRole("heading", { name: /command center dashboard/i })).toBeInTheDocument();
    expect(await screen.findByText("0 real · 1 sim")).toBeInTheDocument();
    expect(screen.getByTestId("map-stub")).toBeInTheDocument();
    expect(screen.getByRole("region", { name: /emergency alerts/i })).toBeInTheDocument();
  });

  it("operator sees dispatch, density, audit, map and a face-matching-disabled notice on /incidents", async () => {
    installFetch(OPERATOR);
    sessionStorage.setItem("ciphercop.session", "tok");
    render(
      <MemoryRouter initialEntries={["/incidents"]}>
        <App />
      </MemoryRouter>,
    );
    fireEvent.click(await screen.findByRole("button", { name: /^Incident 11111111/ }));
    expect(await screen.findByRole("region", { name: /drone dispatch/i })).toBeInTheDocument();
    expect(screen.getByRole("region", { name: /^density$/i })).toBeInTheDocument();
    expect(screen.getByRole("region", { name: /audit timeline/i })).toBeInTheDocument();
    expect(screen.getByTestId("face-match-disabled")).toBeInTheDocument();
    expect(screen.getByTestId("map-stub")).toBeInTheDocument();
  });

  it("field officer sees only shared reports and field report form on /reports", async () => {
    installFetch(OFFICER);
    sessionStorage.setItem("ciphercop.session", "tok");
    render(
      <MemoryRouter initialEntries={["/reports"]}>
        <App />
      </MemoryRouter>,
    );
    fireEvent.click(await screen.findByRole("button", { name: /^Incident 11111111/ }));
    expect(await screen.findByText("Shared crowd report")).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByTestId("map-stub")).toBeNull());
    expect(screen.getByRole("region", { name: /submit field report/i })).toBeInTheDocument();
    expect(screen.queryByLabelText(/walkie-talkie audio/i)).toBeNull();
    expect(screen.queryByRole("region", { name: /drone dispatch/i })).toBeNull();
    expect(screen.queryByRole("region", { name: /^density$/i })).toBeNull();
    expect(screen.queryByRole("region", { name: /audit timeline/i })).toBeNull();
    expect(screen.queryByRole("region", { name: /supervisor approval/i })).toBeNull();
    expect(screen.queryByRole("button", { name: /generate report/i })).toBeNull();
  });

  it("blocks unauthorized deep-route access with a 403 access restricted panel", async () => {
    installFetch(OFFICER);
    sessionStorage.setItem("ciphercop.session", "tok");
    render(
      <MemoryRouter initialEntries={["/dashboard"]}>
        <App />
      </MemoryRouter>,
    );
    expect(await screen.findByTestId("access-denied")).toHaveTextContent(/access restricted/i);
  });

  it("toggles light and dark themes cleanly from the topbar", async () => {
    installFetch(OPERATOR);
    sessionStorage.setItem("ciphercop.session", "tok");
    render(
      <MemoryRouter initialEntries={["/dashboard"]}>
        <App />
      </MemoryRouter>,
    );
    const toggle = await screen.findByRole("button", { name: /switch to dark mode/i });
    expect(document.documentElement.dataset.theme).toBe("light");
    fireEvent.click(toggle);
    expect(document.documentElement.dataset.theme).toBe("dark");
  });
});
