import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PERMISSIONS } from "../../constants/permissions";
import type { NotificationItem, User } from "../../types";
import { HelpSupportPage } from "./HelpSupportPage";
import { NotificationsPage } from "./NotificationsPage";
import { ProfilePage } from "./ProfilePage";

const markAllReadSpy = vi.fn();
const logoutSpy = vi.fn(async () => {});

const OPERATOR: User = {
  id: "u-op",
  username: "operator",
  display_name: "Demo Operator",
  role: "operator",
  permissions: [PERMISSIONS.INCIDENT_VIEW, PERMISSIONS.DISPATCH_INITIATE],
};

const NOTIFS: NotificationItem[] = [
  {
    id: "n-1",
    eventType: "dispatch.status_changed",
    incidentId: "11111111-1111-1111-1111-111111111111",
    title: "Drone status: failed",
    detail: "Simulated motor timeout",
    severity: "critical",
    occurredAt: "2026-11-20T10:10:00Z",
    read: false,
  },
  {
    id: "n-2",
    eventType: "report.created",
    incidentId: "11111111-1111-1111-1111-111111111111",
    title: "Scenario report generated",
    detail: "Crowd report ready",
    severity: "ok",
    occurredAt: "2026-11-20T10:12:00Z",
    read: true,
  },
];

vi.mock("../../app/AuthContext", () => ({
  useAuth: () => ({
    user: OPERATOR,
    expiresAt: "2026-11-20T18:00:00Z",
    secondsUntilExpiry: 3600,
    logout: logoutSpy,
  }),
}));

vi.mock("../../app/providers/RealtimeProvider", () => ({
  useRealtime: () => ({
    wsState: "open" as const,
    lastEventAt: "2026-11-20T10:12:00Z",
    notifications: NOTIFS,
    unreadCount: 1,
    markAllRead: markAllReadSpy,
    subscribe: vi.fn(() => () => {}),
    onReconnectSubscribe: vi.fn(() => () => {}),
  }),
}));

beforeEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
});

describe("Account utility pages", () => {
  it("NotificationsPage filters by severity and invokes markAllRead", () => {
    render(
      <MemoryRouter>
        <NotificationsPage />
      </MemoryRouter>,
    );

    expect(screen.getByTestId("notifications-list")).toHaveTextContent("Drone status: failed");
    fireEvent.click(screen.getByRole("button", { name: /^CRITICAL$/i }));
    expect(screen.getByTestId("notifications-list")).not.toHaveTextContent("Scenario report generated");

    fireEvent.click(screen.getByRole("button", { name: /Mark all read/i }));
    expect(markAllReadSpy).toHaveBeenCalledTimes(1);
  });

  it("ProfilePage renders identity, permissions and saves local preferences", async () => {
    render(
      <MemoryRouter>
        <ProfilePage />
      </MemoryRouter>,
    );

    expect(screen.getByTestId("profile-permissions")).toHaveTextContent(PERMISSIONS.DISPATCH_INITIATE);
    fireEvent.change(screen.getByLabelText("Operator callsign"), { target: { value: "CTRL-09" } });
    fireEvent.click(screen.getByRole("button", { name: /Save Preferences/i }));
    expect(await screen.findByText(/Profile and workspace preferences updated locally/i)).toBeInTheDocument();
  });

  it("HelpSupportPage documents mandatory safety interlocks and simulation transparency", () => {
    render(
      <MemoryRouter>
        <HelpSupportPage />
      </MemoryRouter>,
    );

    expect(screen.getByText(/Capability & Simulation Transparency/i)).toBeInTheDocument();
    expect(screen.getByText(/FACE_MATCH_ENABLED=false/i)).toBeInTheDocument();
  });
});
