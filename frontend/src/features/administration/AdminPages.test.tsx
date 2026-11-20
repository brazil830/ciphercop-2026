import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PERMISSIONS } from "../../constants/permissions";
import type { User } from "../../types";
import { OrganizationManagementPage } from "./OrganizationManagementPage";
import { RolesPermissionsPage } from "./RolesPermissionsPage";
import { SystemSettingsPage } from "./SystemSettingsPage";
import { UserManagementPage } from "./UserManagementPage";

const authState = {
  user: null as User | null,
};

vi.mock("../../app/AuthContext", () => ({
  useAuth: () => authState,
  can: (user: User | null, perm: string) => Boolean(user?.permissions?.includes(perm)),
}));

const ADMIN: User = {
  id: "u-admin",
  username: "admin",
  display_name: "System Administrator",
  role: "admin",
  permissions: [PERMISSIONS.INCIDENT_VIEW, PERMISSIONS.AUDIT_VIEW_ALL, PERMISSIONS.USER_MANAGE],
};

beforeEach(() => {
  localStorage.clear();
  authState.user = ADMIN;
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("Administration pages", () => {
  it("RolesPermissionsPage filters the 4 canonical roles and displays all 18 permission tokens", () => {
    render(
      <MemoryRouter>
        <RolesPermissionsPage />
      </MemoryRouter>,
    );

    expect(screen.getByTestId("rbac-matrix-table")).toHaveTextContent("Control Room Operator");
    expect(screen.getByTestId("permission-catalog").children).toHaveLength(18);

    fireEvent.click(screen.getByRole("button", { name: "Field Officer" }));
    expect(screen.getByTestId("rbac-matrix-table")).not.toHaveTextContent("Control Room Operator");
    expect(screen.getByTestId("rbac-matrix-table")).toHaveTextContent("Field Officer");
  });

  it("UserManagementPage & OrganizationManagementPage honestly display current session/local context and pending backend boundaries", () => {
    render(
      <MemoryRouter>
        <UserManagementPage />
        <OrganizationManagementPage />
      </MemoryRouter>,
    );

    expect(screen.getByText("User administration endpoints pending")).toBeInTheDocument();
    expect(screen.getByText("Organization registry pending")).toBeInTheDocument();
    expect(screen.getAllByText("System Administrator").length).toBeGreaterThanOrEqual(1);
  });

  it("SystemSettingsPage fetches live runtime flags from /health and /features and saves display prefs", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        const json = (b: unknown) =>
          new Response(JSON.stringify(b), { status: 200, headers: { "Content-Type": "application/json" } });
        if (url.endsWith("/health")) return json({ status: "ok" });
        if (url.endsWith("/features")) return json({ drone_mode: "simulation", demo_mode: true, face_match_enabled: false });
        return json({});
      }),
    );

    render(
      <MemoryRouter>
        <SystemSettingsPage />
      </MemoryRouter>,
    );

    await waitFor(() => expect(screen.getByTestId("runtime-features-dl")).toHaveTextContent("simulation"));
    expect(screen.getByTestId("runtime-features-dl")).toHaveTextContent("DISABLED BY DEFAULT");

    fireEvent.change(screen.getByLabelText("Telemetry units"), { target: { value: "aviation" } });
    fireEvent.click(screen.getByRole("button", { name: /Save Display Preferences/i }));
    expect(await screen.findByText(/Workspace display preferences saved locally/i)).toBeInTheDocument();
  });
});
