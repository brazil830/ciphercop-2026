import { createElement } from "react";
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ApiError } from "../../api/client";
import { ErrorBanner } from "../../components/feedback/ErrorBanner";
import { classifyError } from "./errorClassifier";

describe("classifyError & ErrorBanner operational hardening", () => {
  it("classifies network, timeout, outage, auth, RBAC, conflict, feed, upload, validation, rate limit, and AI states", () => {
    expect(classifyError(new ApiError("NETWORK_ERROR", "Backend unreachable.", 0))).toMatchObject({
      category: "network",
      retryable: true,
      severity: "critical",
    });
    expect(classifyError(new ApiError("REQUEST_TIMEOUT", "Request timed out.", 408))).toMatchObject({
      category: "timeout",
      retryable: true,
    });
    expect(classifyError(new ApiError("SERVICE_UNAVAILABLE", "Down", 503))).toMatchObject({
      category: "outage",
      retryable: true,
      severity: "critical",
    });
    expect(classifyError(new ApiError("UNAUTHENTICATED", "Expired", 401))).toMatchObject({
      category: "auth",
      retryable: false,
    });
    expect(classifyError(new ApiError("FORBIDDEN", "Denied", 403))).toMatchObject({
      category: "permission",
      retryable: false,
    });
    expect(classifyError(new ApiError("DISPATCH_CONFLICT", "Mode locked", 409))).toMatchObject({
      category: "safety_conflict",
      retryable: false,
    });
    expect(classifyError(new ApiError("SOURCE_UNAVAILABLE", "Feed down", 422))).toMatchObject({
      category: "video_feed",
      retryable: true,
    });
    expect(classifyError(new ApiError("PAYLOAD_TOO_LARGE", "Too big", 413))).toMatchObject({
      category: "upload",
      retryable: false,
    });
    expect(classifyError(new ApiError("VALIDATION_ERROR", "Bad field", 422))).toMatchObject({
      category: "validation",
      retryable: false,
    });
    expect(classifyError(new ApiError("RATE_LIMITED", "Slow down", 429))).toMatchObject({
      category: "rate_limit",
      retryable: true,
    });
    expect(classifyError(new ApiError("ANALYSIS_FAILED", "Model failed", 500))).toMatchObject({
      category: "analysis",
      retryable: true,
    });
    expect(classifyError(null)).toBeNull();
  });

  it("renders actionable recovery guidance alongside error code and retry button in ErrorBanner", () => {
    const onRetry = vi.fn();
    render(
      createElement(ErrorBanner, {
        error: new ApiError("SERVICE_UNAVAILABLE", "Control room DB offline", 503, null, "req-12"),
        onRetry,
      }),
    );

    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent(/SERVICE_UNAVAILABLE/);
    expect(alert).toHaveTextContent(/Control-room API is temporarily unavailable/i);
    expect(screen.getByRole("button", { name: /Retry/i })).toBeInTheDocument();
  });
});
