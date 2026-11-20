import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

const login = vi.fn(async () => {});
vi.mock("./AuthContext", () => ({ useAuth: () => ({ login }) }));
import { LoginScreen } from "./LoginScreen";

describe("LoginScreen", () => {
  it("shows no environment-file or demo-password hint", () => {
    const { container } = render(<LoginScreen />);
    expect(container.textContent).not.toMatch(/\.env/);
    expect(container.textContent).not.toMatch(/DEMO_/);
  });

  it("calls login with the selected account and password on Sign in", async () => {
    render(<LoginScreen />);
    fireEvent.change(screen.getByLabelText(/password/i), { target: { value: "pw-123" } });
    fireEvent.click(screen.getByRole("button", { name: /sign in/i }));
    await waitFor(() => expect(login).toHaveBeenCalledWith("operator", "pw-123"));
  });

  it("toggles password visibility", () => {
    render(<LoginScreen />);
    const input = screen.getByLabelText(/password/i);
    expect(input).toHaveAttribute("type", "password");
    fireEvent.click(screen.getByRole("button", { name: "Show" }));
    expect(input).toHaveAttribute("type", "text");
  });
});