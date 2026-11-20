import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";

vi.mock("../../app/AuthContext", () => ({
  useAuth: () => ({ user: null, logout: vi.fn() }),
}));

import { PublicLayout } from "../../app/layouts/PublicLayout";
import { LandingPage } from "./LandingPage";

function renderLanding() {
  return render(
    <MemoryRouter>
      <LandingPage />
    </MemoryRouter>,
  );
}

describe("LandingPage & PublicLayout", () => {
  it("renders all public header links and operational sections with realistic imagery", () => {
    render(
      <MemoryRouter>
        <PublicLayout />
      </MemoryRouter>,
    );
    for (const label of ["Home", "Platform", "Solutions", "Features", "About", "Contact"]) {
      expect(screen.getAllByRole("link", { name: label }).length).toBeGreaterThan(0);
    }
    expect(screen.getByRole("link", { name: "Login" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Get Started" })).toBeInTheDocument();

    renderLanding();
    expect(screen.getByRole("heading", { name: /operational drone dispatch/i })).toBeInTheDocument();
    expect(screen.getByAltText(/quadcopter hovering/i)).toHaveAttribute("src", "/images/hero-drone-ops.jpg");
    expect(screen.getByAltText(/dispatchers monitoring/i)).toHaveAttribute("src", "/images/control-room-ops.jpg");
    expect(screen.getByAltText(/overhead aerial survey/i)).toHaveAttribute("src", "/images/aerial-monitoring.jpg");
  });

  it("switches scenario capability tabs cleanly", () => {
    renderLanding();
    fireEvent.click(screen.getByRole("tab", { name: /protest monitoring/i }));
    expect(screen.getByText(/409 SCENARIO_NOT_ELIGIBLE/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("tab", { name: /crime scene assessment/i }));
    expect(screen.getByText(/suggested 75 m GeoJSON map perimeter/i)).toBeInTheDocument();
  });

  it("validates and records demo requests as backend integration pending", async () => {
    renderLanding();
    fireEvent.click(screen.getByRole("button", { name: /request evaluation briefing/i }));
    expect(screen.getByText(/full name is required/i)).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/full name/i), { target: { value: "R. Menon" } });
    fireEvent.change(screen.getByLabelText(/agency \/ department/i), { target: { value: "City Police" } });
    fireEvent.change(screen.getByLabelText(/official email/i), { target: { value: "menon@police.gov" } });
    fireEvent.change(screen.getByLabelText(/operational scope/i), { target: { value: "Evaluating crowd density and map workflows." } });
    fireEvent.click(screen.getByRole("button", { name: /request evaluation briefing/i }));

    await waitFor(() => expect(screen.getByTestId("demo-request-result")).toBeInTheDocument());
    expect(screen.getByTestId("demo-request-result")).toHaveTextContent(/Backend Integration Pending/i);
  });
});
