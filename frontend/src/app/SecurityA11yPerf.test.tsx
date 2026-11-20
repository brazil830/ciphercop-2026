import { act, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Column, DataTable } from "../components/data-display/DataTable";
import { Modal } from "../components/feedback/Modal";
import { PERMISSIONS } from "../constants/permissions";
import type { SortState, User } from "../types";

vi.mock("../features/map/MapView", () => ({ MapView: () => <div data-testid="map-stub" /> }));

import { App } from "./App";

const OPERATOR: User = {
  id: "u-op",
  username: "operator",
  display_name: "Demo Operator",
  role: "operator",
  permissions: [
    PERMISSIONS.INCIDENT_VIEW,
    PERMISSIONS.DISPATCH_VIEW,
    PERMISSIONS.REPORT_VIEW,
    PERMISSIONS.AUDIT_VIEW_LIMITED,
  ],
};

class DummySocket {
  onopen = null;
  onclose = null;
  onmessage = null;
  onerror = null;
  send() {}
  close() {}
}

beforeEach(() => {
  vi.stubGlobal("WebSocket", DummySocket);
  sessionStorage.clear();
  localStorage.clear();
  window.history.replaceState({}, "", "/");
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("Phase 9 — Security, WCAG 2.2 AA Accessibility & Operational Resilience", () => {
  it("renders skip links and focusable <main> landmarks on both public and console layouts", async () => {
    const json = (b: unknown) =>
      new Response(JSON.stringify(b), { status: 200, headers: { "Content-Type": "application/json" } });
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url.endsWith("/health")) return json({ status: "ok" });
        if (url.endsWith("/features")) return json({ face_match_enabled: false, demo_mode: true, drone_mode: "simulation" });
        if (url.endsWith("/users/me")) return json(OPERATOR);
        if (url.includes("/incidents?")) return json({ items: [], total: 0, limit: 100, offset: 0 });
        if (url.includes("/audit-events")) return json({ items: [], total: 0, limit: 200, offset: 0 });
        return json({});
      }),
    );

    const { unmount } = render(
      <MemoryRouter initialEntries={["/"]}>
        <App />
      </MemoryRouter>,
    );

    const publicSkip = await screen.findByRole("link", { name: /Skip to content/i });
    expect(publicSkip).toHaveAttribute("href", "#public-main");
    const publicMain = document.getElementById("public-main");
    expect(publicMain?.tagName).toBe("MAIN");
    expect(publicMain).toHaveAttribute("tabindex", "-1");
    unmount();

    sessionStorage.setItem("ciphercop.session", "tok-a11y");
    render(
      <MemoryRouter initialEntries={["/dashboard"]}>
        <App />
      </MemoryRouter>,
    );

    const consoleSkip = await screen.findByRole("link", { name: /Skip to main content/i });
    expect(consoleSkip).toHaveAttribute("href", "#main-content");
    const consoleMain = document.getElementById("main-content");
    expect(consoleMain?.tagName).toBe("MAIN");
    expect(consoleMain).toHaveAttribute("tabindex", "-1");
  });

  it("traps Tab / Shift+Tab focus inside Modal and closes on Escape", () => {
    const onClose = vi.fn();
    render(
      <Modal
        open={true}
        title="Confirm Dispatch Authorization"
        onClose={onClose}
        footer={
          <>
            <button type="button">Cancel Action</button>
            <button type="button">Authorize Flight</button>
          </>
        }
      >
        <input aria-label="Confirmation reason" />
      </Modal>,
    );

    const closeBtn = screen.getByRole("button", { name: "Close dialog" });
    const authorizeBtn = screen.getByRole("button", { name: "Authorize Flight" });

    // Tab on the last focusable element wraps back to the first focusable element
    authorizeBtn.focus();
    expect(document.activeElement).toBe(authorizeBtn);
    fireEvent.keyDown(window, { key: "Tab", shiftKey: false });
    expect(document.activeElement).toBe(closeBtn);

    // Shift+Tab on the first focusable element wraps to the last focusable element
    closeBtn.focus();
    fireEvent.keyDown(window, { key: "Tab", shiftKey: true });
    expect(document.activeElement).toBe(authorizeBtn);

    // Escape closes the modal
    fireEvent.keyDown(window, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("exposes aria-sort on sortable DataTable columns and supports Enter/Space keyboard row selection", () => {
    interface Row {
      id: string;
      name: string;
    }
    const rows: Row[] = [
      { id: "r-1", name: "Alpha Incident" },
      { id: "r-2", name: "Bravo Incident" },
    ];
    const columns: Column<Row>[] = [
      { key: "name", header: "Incident Name", sortable: true, render: (r) => r.name },
      { key: "id", header: "ID", sortable: false, render: (r) => r.id },
    ];
    let sort: SortState = { key: "name", direction: "asc" };
    const onSort = vi.fn((next: SortState) => {
      sort = next;
    });
    const onRowClick = vi.fn();

    const { rerender } = render(
      <DataTable
        columns={columns}
        rows={rows}
        rowKey={(r) => r.id}
        sort={sort}
        onSort={onSort}
        selectedKey="r-1"
        onRowClick={onRowClick}
      />,
    );

    const headers = screen.getAllByRole("columnheader");
    expect(headers[0]).toHaveAttribute("aria-sort", "ascending");
    expect(headers[1]).not.toHaveAttribute("aria-sort");

    fireEvent.click(screen.getByRole("button", { name: /Incident Name/i }));
    expect(onSort).toHaveBeenCalledWith({ key: "name", direction: "desc" });

    rerender(
      <DataTable
        columns={columns}
        rows={rows}
        rowKey={(r) => r.id}
        sort={sort}
        onSort={onSort}
        selectedKey="r-1"
        onRowClick={onRowClick}
      />,
    );
    expect(screen.getAllByRole("columnheader")[0]).toHaveAttribute("aria-sort", "descending");

    const dataRows = screen.getAllByRole("row").slice(1);
    expect(dataRows[0]).toHaveAttribute("aria-selected", "true");
    expect(dataRows[1]).toHaveAttribute("aria-selected", "false");

    fireEvent.keyDown(dataRows[1], { key: "Enter" });
    expect(onRowClick).toHaveBeenCalledWith(rows[1]);
  });

  it("safely encodes untrusted HTML/script strings in incident views without XSS execution and surfaces offline alerts", async () => {
    const xssPayload = '<script>window.__xss=1</script><img src="x" onerror="window.__xss=1">';
    const maliciousIncident = {
      id: "99999999-1111-1111-1111-111111111111",
      status: "awaiting_review",
      scenario: "crowd",
      reported_location: xssPayload,
      location: { latitude: 13.0827, longitude: 80.2707, resolution_status: "resolved", source: "walkie_talkie" },
      geometry: { type: "Point", coordinates: [80.2707, 13.0827] },
      h3_cell: null,
      created_at: "2026-11-20T10:00:00Z",
      updated_at: "2026-11-20T10:00:00Z",
    };

    const json = (b: unknown) =>
      new Response(JSON.stringify(b), { status: 200, headers: { "Content-Type": "application/json" } });
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url.endsWith("/health")) return json({ status: "ok" });
        if (url.endsWith("/features")) return json({ face_match_enabled: false, demo_mode: true, drone_mode: "simulation" });
        if (url.endsWith("/users/me")) return json(OPERATOR);
        if (url.includes("/incidents?")) return json({ items: [maliciousIncident], total: 1, limit: 100, offset: 0 });
        if (url.includes("/dispatches")) return json({ dispatches: [] });
        if (url.includes("/audit-events")) return json({ items: [], total: 0, limit: 200, offset: 0 });
        return json({});
      }),
    );

    sessionStorage.setItem("ciphercop.session", "tok-xss");
    const { container } = render(
      <MemoryRouter initialEntries={["/dashboard"]}>
        <App />
      </MemoryRouter>,
    );

    // Wait for the malicious location text to render as escaped plain text
    expect((await screen.findAllByText(xssPayload)).length).toBeGreaterThanOrEqual(1);
    expect(container.querySelector("script")).toBeNull();
    expect(container.querySelector('img[src="x"]')).toBeNull();

    // Trigger browser offline event -> critical alert strip appears
    act(() => {
      window.dispatchEvent(new Event("offline"));
    });
    expect(await screen.findByTestId("browser-offline-strip")).toHaveAttribute("role", "alert");

    act(() => {
      window.dispatchEvent(new Event("online"));
    });
    expect(screen.queryByTestId("browser-offline-strip")).toBeNull();
  });
});
