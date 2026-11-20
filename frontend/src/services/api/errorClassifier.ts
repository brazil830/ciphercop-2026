import { ApiError } from "../../api/client";

export interface ClassifiedError {
  category: string;
  title: string;
  guidance: string;
  retryable: boolean;
  severity: "critical" | "warn" | "info";
}

export function classifyError(error: Error | null | undefined): ClassifiedError | null {
  if (!error) return null;
  const code = error instanceof ApiError ? error.code : "ERROR";
  const status = error instanceof ApiError ? error.status : 0;

  if (code === "NETWORK_ERROR" || (error instanceof ApiError && status === 0 && code !== "REQUEST_ABORTED")) {
    return {
      category: "network",
      title: "Network Connection Lost",
      guidance: "Verify backend server reachability and your network connection, then retry.",
      retryable: true,
      severity: "critical",
    };
  }
  if (code === "REQUEST_TIMEOUT" || status === 408) {
    return {
      category: "timeout",
      title: "Request Timed Out",
      guidance: "The server took too long to respond. Retry once backend load stabilizes.",
      retryable: true,
      severity: "warn",
    };
  }
  if (code === "SERVICE_UNAVAILABLE" || status === 502 || status === 503 || status === 504) {
    return {
      category: "outage",
      title: "Backend Service Unavailable",
      guidance: "Control-room API is temporarily unavailable. Wait briefly and select Retry.",
      retryable: true,
      severity: "critical",
    };
  }
  if (code === "UNAUTHENTICATED" || status === 401) {
    return {
      category: "auth",
      title: "Session Expired or Unauthenticated",
      guidance: "Your access token is missing or expired. Sign in again to resume operations.",
      retryable: false,
      severity: "critical",
    };
  }
  if (code === "FORBIDDEN" || status === 403) {
    return {
      category: "permission",
      title: "Access or Authorization Denied",
      guidance: "Your server role lacks permission for this action, or approval prerequisites were not met.",
      retryable: false,
      severity: "critical",
    };
  }
  if (code === "CONFLICT" || code === "DISPATCH_CONFLICT" || code === "SCENARIO_NOT_ELIGIBLE" || status === 409) {
    return {
      category: "safety_conflict",
      title: "Operational Safety Interlock Conflict",
      guidance: "Confirm prerequisite state (resolved location, simulation mode, or scenario eligibility) before retrying.",
      retryable: false,
      severity: "warn",
    };
  }
  if (code === "SOURCE_UNAVAILABLE") {
    return {
      category: "video_feed",
      title: "Video / Sensor Feed Unavailable",
      guidance: "Target feed is offline or unreachable. Select a valid recorded fixture or verify camera connectivity.",
      retryable: true,
      severity: "warn",
    };
  }
  if (code === "PAYLOAD_TOO_LARGE" || status === 413) {
    return {
      category: "upload",
      title: "Evidence Upload Exceeds Size Limit",
      guidance: "Upload a smaller audio or evidence file within configured server limits.",
      retryable: false,
      severity: "warn",
    };
  }
  if (code === "VALIDATION_ERROR" && status === 429) {
    return {
      category: "rate_limit",
      title: "Rate Limit Active",
      guidance: "Too many rapid requests were sent. Wait briefly before submitting again.",
      retryable: true,
      severity: "warn",
    };
  }
  if (code === "RATE_LIMITED" || status === 429) {
    return {
      category: "rate_limit",
      title: "Rate Limit Active",
      guidance: "Too many rapid requests were sent. Wait briefly before submitting again.",
      retryable: true,
      severity: "warn",
    };
  }
  if (code === "VALIDATION_ERROR" || status === 422) {
    return {
      category: "validation",
      title: "Input Validation Error",
      guidance: "Review highlighted field ranges, coordinate bounds, or required selections.",
      retryable: false,
      severity: "warn",
    };
  }
  if (code === "ANALYSIS_FAILED") {
    return {
      category: "analysis",
      title: "AI Analysis Stage Failed",
      guidance: "Automated inference failed on this input; submit a clean clip or enter manual review data.",
      retryable: true,
      severity: "warn",
    };
  }
  return {
    category: "general",
    title: "Operation Failed",
    guidance: "Inspect the error code above and retry or escalate if the issue persists.",
    retryable: true,
    severity: "critical",
  };
}
