import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PERMISSIONS } from "../constants/permissions";
import type { User } from "../types";

vi.mock("../features/map/MapView", () => ({ MapView: () => <div data-testid="map-stub" /> }));

import { App } from "./App";

const OPERATOR: User = {
  id: "u-op",
  username: "operator",
  display_name: "Demo Operator",
  role: "operator",
  permissions: [
    PERMISSIONS.INCIDENT_VIEW,
    PERMISSIONS.INCIDENT_CREATE,
    PERMISSIONS.INCIDENT_UPDATE,
    PERMISSIONS.INCIDENT_CLASSIFY,
    PERMISSIONS.INCIDENT_CORRECT_LOCATION,
    PERMISSIONS.INPUT_SUBMIT,
    PERMISSIONS.INPUT_SUBMIT_REPORT,
    PERMISSIONS.DISPATCH_INITIATE,
    PERMISSIONS.DISPATCH_VIEW,
    PERMISSIONS.REPORT_VIEW,
    PERMISSIONS.REPORT_CREATE,
    PERMISSIONS.REPORT_SHARE,
    PERMISSIONS.AUDIT_VIEW_LIMITED,
    PERMISSIONS.ANALYSIS_RUN,
  ],
};

const ADMIN: User = {
  id: "u-ad",
  username: "admin",
  display_name: "Demo Admin",
  role: "admin",
  permissions: [
    PERMISSIONS.INCIDENT_VIEW,
    PERMISSIONS.REPORT_VIEW,
    PERMISSIONS.AUDIT_VIEW_ALL,
    PERMISSIONS.USER_MANAGE,
  ],
};

const INCIDENT = {
  id: "11111111-1111-1111-1111-111111111111",
  status: "ready_for_dispatch",
  scenario: "crowd",
  reported_location: "Near Central Bus Stand",
  location: { latitude: 13.0827, longitude: 80.2707, resolution_status: "resolved", source: "walkie_talkie" },
  geometry: { type: "Point", coordinates: [80.2707, 13.0827] },
  h3_cell: "8861892539fffff",
  created_at: "2026-11-20T10:00:00Z",
  updated_at: "2026-11-20T10:00:00Z",
};

class DummySocket {
  onopen = null;
  onclose = null;
  onmessage = null;
  onerror = null;
  send() {}
  close() {}
}

function installE2EFetch(activeUser: User) {
  const json = (b: unknown, status = 200) =>
    new Response(JSON.stringify(b), { status, headers: { "Content-Type": "application/json" } });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      if (url.endsWith("/auth/session") && init?.method === "POST") {
        return json({
          access_token: "e2e-jwt-token",
          token_type: "bearer",
          expires_at: new Date(Date.now() + 3600_000).toISOString(),
          user: activeUser,
        });
      }
      if (url.endsWith("/auth/session") && init?.method === "DELETE") {
        return new Response(null, { status: 204 });
      }
      if (url.endsWith("/auth/ws-ticket")) {
        return json({ ticket: "ws-ticket-1", expires_at: new Date(Date.now() + 60_000).toISOString(), ttl_seconds: 30 });
      }
      if (url.endsWith("/health")) return json({ status: "ok" });
      if (url.endsWith("/features")) return json({ face_match_enabled: false, demo_mode: true, drone_mode: "simulation" });
      if (url.endsWith("/users/me")) return json(activeUser);
      if (url.includes("/incidents?")) return json({ items: [INCIDENT], total: 1, limit: 100, offset: 0 });
      if (url.endsWith(`/incidents/${INCIDENT.id}`)) return json({ ...INCIDENT, observations: [] });
      if (url.endsWith("/observations")) return json({ incident_id: INCIDENT.id, observations: [] });
      if (url.endsWith("/reports")) return json({ incident_id: INCIDENT.id, reports: [] });
      if (url.endsWith("/density")) {
        return json({
          incident_id: INCIDENT.id,
          estimates: [],
          comparison_status: null,
          selected_source: null,
          source_status: [],
          limitations: [],
        });
      }
      if (url.endsWith("/dispatches")) return json({ incident_id: INCIDENT.id, dispatches: [] });
      if (url.includes("/audit-events")) return json({ items: [], total: 0, limit: 200, offset: 0 });
      if (url.includes("/metrics")) {
        return json({ incident_id: INCIDENT.id, failed_stages: [], total_input_to_dispatch_s: 14.2, inputs: [] });
      }
      if (url.endsWith("/missions")) return json({ items: [], total: 0 });
      if (url.endsWith("/fleet/drones")) {
        return json({
          items: [],
          summary: { total: 3, simulated_units: 1, registered_hardware_units: 2, maintenance_units: 1 },
        });
      }
      if (url.endsWith("/emergency/responders")) return json({ items: [], total: 0 });
      if (url.includes("/ai-detections")) return json({ items: [], total: 0 });
      if (url.endsWith("/evidence-integrity")) {
        return json({
          incident_id: INCIDENT.id,
          chain_status: "verified",
          head_sha256: "a".repeat(64),
          total_artifacts: 1,
          verified_at: "2026-11-20T10:00:00Z",
          records: [],
        });
      }
      if (url.endsWith("/geofences")) return json({ items: [], total: 0 });
      if (url.endsWith("/video-feeds")) return json({ items: [], total: 0 });
      if (url.endsWith("/admin/users")) return json({ items: [activeUser], total: 1 });
      if (url.endsWith("/admin/organizations")) return json({ items: [], primary: null });
      if (url.endsWith("/admin/settings")) return json({ key: "governance_policy", settings: {}, updated_at: "2026-11-20T10:00:00Z" });
      if (url.endsWith("/notifications")) return json({ items: [], total: 0 });
      return json({ error: { code: "RESOURCE_NOT_FOUND", message: "Not found" } }, 404);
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

describe("End-to-End Router & Multi-Module Workflows", () => {
  it("completes operator sign-in, navigates across operational and utility modules, and logs out cleanly", async () => {
    installE2EFetch(OPERATOR);
    render(
      <MemoryRouter initialEntries={["/login"]}>
        <App />
      </MemoryRouter>,
    );

    const passwordInput = await screen.findByLabelText(/^Password$/i, {}, { timeout: 4000 });
    fireEvent.change(passwordInput, { target: { value: "operator-test-pass" } });
    fireEvent.click(screen.getByRole("button", { name: /^Sign in$/i }));

    expect(await screen.findByRole("heading", { name: /Command Center Dashboard/i }, { timeout: 4000 })).toBeInTheDocument();

    // Navigate via Sidebar across operational modules
    fireEvent.click(screen.getByRole("link", { name: /Mission Management/i }));
    expect(await screen.findByRole("heading", { name: /Mission Management/i }, { timeout: 4000 })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("link", { name: /Drone Fleet/i }));
    expect(await screen.findByRole("heading", { name: /Drone Fleet Management/i }, { timeout: 4000 })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("link", { name: /Live Operations/i }));
    expect(await screen.findByRole("heading", { name: /^Live Operations$/i }, { timeout: 4000 })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("link", { name: /Live Map/i }));
    expect(await screen.findByRole("heading", { name: /Live GIS Operations Map/i }, { timeout: 4000 })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("link", { name: /AI Surveillance/i }));
    expect(await screen.findByRole("heading", { name: /AI Surveillance & Human Verification/i }, { timeout: 4000 })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("link", { name: /Evidence Management/i }));
    expect(await screen.findByRole("heading", { name: /^Evidence Management$/i }, { timeout: 4000 })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("link", { name: /Emergency Response/i }));
    expect(await screen.findByRole("heading", { name: /Emergency Response Coordination/i }, { timeout: 4000 })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("link", { name: /Reports & Analytics/i }));
    expect(await screen.findByRole("heading", { name: /Reports & Operational Analytics/i }, { timeout: 4000 })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("link", { name: /Help & Support/i }));
    expect(await screen.findByRole("heading", { name: /Help, Governance & Operational Limitations/i }, { timeout: 4000 })).toBeInTheDocument();

    // Sign out via sidebar
    fireEvent.click(screen.getByRole("button", { name: /^Logout$/i }));
    expect(await screen.findByRole("button", { name: /^Sign in$/i }, { timeout: 4000 })).toBeInTheDocument();
  });

  it("navigates across admin governance modules for admin and renders 404 on unknown routes", async () => {
    installE2EFetch(ADMIN);
    sessionStorage.setItem("ciphercop.session", "tok-admin");
    const { unmount } = render(
      <MemoryRouter initialEntries={["/admin/users"]}>
        <App />
      </MemoryRouter>,
    );

    expect(await screen.findByRole("heading", { name: /User Management/i }, { timeout: 4000 })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("link", { name: /Organization Management/i }));
    expect(await screen.findByRole("heading", { name: /Organization Management/i }, { timeout: 4000 })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("link", { name: /Roles & Permissions/i }));
    expect(await screen.findByTestId("rbac-matrix-table", {}, { timeout: 4000 })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("link", { name: /System Settings/i }));
    expect(await screen.findByRole("heading", { name: /^System Settings$/i }, { timeout: 4000 })).toBeInTheDocument();
    unmount();

    sessionStorage.setItem("ciphercop.session", "tok-admin");
    render(
      <MemoryRouter initialEntries={["/non-existent-route"]}>
        <App />
      </MemoryRouter>,
    );
    expect(await screen.findByRole("heading", { name: /Page Not Found/i }, { timeout: 4000 })).toBeInTheDocument();
  });
});
