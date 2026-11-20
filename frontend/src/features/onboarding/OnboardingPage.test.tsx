import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import { ThemeProvider } from "../../app/providers/ThemeProvider";
import { ToastProvider } from "../../app/providers/ToastProvider";

const setVerificationMock = vi.fn();
vi.mock("../../app/AuthContext", () => ({
  useAuth: () => ({
    user: {
      id: "u-op",
      username: "operator",
      display_name: "Demo Operator",
      role: "operator",
      permissions: ["incident.view", "dispatch.initiate"],
    },
    verificationStatus: "verified",
    setVerificationStatus: setVerificationMock,
  }),
}));

import { OnboardingPage } from "./OnboardingPage";

describe("OnboardingPage", () => {
  it("steps through profile, organization, verification, role, permissions and preferences", () => {
    render(
      <MemoryRouter>
        <ThemeProvider>
          <ToastProvider>
            <OnboardingPage />
          </ToastProvider>
        </ThemeProvider>
      </MemoryRouter>,
    );

    // Step 1 validation blocks empty callsign/unit
    fireEvent.click(screen.getByRole("button", { name: /next step/i }));
    expect(screen.getByText(/operator callsign is required/i)).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/radio callsign/i), { target: { value: "CTRL-01" } });
    fireEvent.change(screen.getByLabelText(/division \/ unit/i), { target: { value: "Aerial Ops" } });
    fireEvent.click(screen.getByRole("button", { name: /next step/i }));

    // Step 2 Organization
    fireEvent.change(screen.getByLabelText(/agency or department name/i), { target: { value: "Metro Police" } });
    fireEvent.change(screen.getByLabelText(/operational jurisdiction/i), { target: { value: "Central" } });
    fireEvent.click(screen.getByRole("button", { name: /next step/i }));

    // Step 3 Org Verification
    expect(screen.getByText(/step 3 — organization verification/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /next step/i }));

    // Step 4 Role Verification
    expect(screen.getByText(/Control Room Operator/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /next step/i }));

    // Step 5 Permissions
    expect(screen.getByText("dispatch.initiate")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /next step/i }));

    // Step 6 Preferences
    fireEvent.click(screen.getByRole("button", { name: /complete onboarding/i }));
    expect(localStorage.getItem("ciphercop.prefs.u-op")).toContain("CTRL-01");
  });
});
