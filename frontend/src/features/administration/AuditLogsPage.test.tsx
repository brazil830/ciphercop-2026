import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PERMISSIONS } from "../../constants/permissions";
import type { AuditEvent, User } from "../../types";

const authState = {
  user: null as User | null,
};

vi.mock("../../app/AuthContext", () => ({
  useAuth: () => authState,
  can: (user: User | null, perm: string) => Boolean(user?.permissions?.includes(perm)),
}));

import { AuditLogsPage } from "./AuditLogsPage";

const ADMIN: User = {
  id: "u-admin",
  username: "admin",
  display_name: "System Administrator",
  role: "admin",
  permissions: [PERMISSIONS.INCIDENT_VIEW, PERMISSIONS.AUDIT_VIEW_ALL, PERMISSIONS.USER_MANAGE],
};

const EVENTS: AuditEvent[] = [
  {
    id: "aud-11112222",
    actor_user_id: "u-op-aaaa1111",
    incident_id: "11111111-1111-1111-1111-111111111111",
    action: "dispatch.requested",
    target_type: "dispatch",
    target_id: "d1111111",
    result: "success",
    reason: "Operator confirmed simulated flight",
    correlation_id: "req-corr-99",
    metadata: { simulated: true },
    created_at: "2026-11-20T10:05:00Z",
  },
  {
    id: "aud-33334444",
    actor_user_id: "u-fo-bbbb2222",
    incident_id: null,
    action: "dispatch.initiate",
    target_type: "incident",
    target_id: "11111111",
    result: "denied",
    reason: "Forbidden role",
    correlation_id: "req-corr-100",
    metadata: { role: "field_officer" },
    created_at: "2026-11-20T10:06:00Z",
  },
];

beforeEach(() => {
  authState.user = ADMIN;
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

describe("AuditLogsPage", () => {
  it("loads global audit logs, inspects metadata, filters by result, and exports CSV", async () => {
    const createObjectUrlSpy = vi.fn(() => "blob:audit");
    URL.createObjectURL = createObjectUrlSpy;
    URL.revokeObjectURL = vi.fn();
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});

    const fetchMock = vi.fn(async (url: string) => {
      const resultDenied = url.includes("result=denied");
      const items = resultDenied ? [EVENTS[1]] : EVENTS;
      return new Response(JSON.stringify({ items, total: items.length, limit: 50, offset: 0 }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    });
    vi.stubGlobal("fetch", fetchMock);

    render(
      <MemoryRouter>
        <AuditLogsPage />
      </MemoryRouter>,
    );

    expect(await screen.findByText(/GLOBAL SCOPE \(audit\.view_all\)/i)).toBeInTheDocument();
    await waitFor(() => expect(screen.getByTestId("global-audit-table")).toHaveTextContent("dispatch.requested"));
    expect(screen.getByTestId("audit-inspector")).toHaveTextContent("req-corr-99");

    fireEvent.change(screen.getByLabelText("Filter result"), { target: { value: "denied" } });
    await waitFor(() => expect(screen.getByTestId("global-audit-table")).toHaveTextContent("Forbidden role"));

    fireEvent.click(screen.getByRole("button", { name: /Export CSV/i }));
    expect(createObjectUrlSpy).toHaveBeenCalledTimes(1);
  });
});
