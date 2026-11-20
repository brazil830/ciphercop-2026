import { ReactNode } from "react";
import { ApiError } from "../../api/client";
import { classifyError } from "../../services/api/errorClassifier";

export function ErrorBanner({ error, onRetry }: { error: ApiError | Error | null; onRetry?: () => void }) {
  if (!error) return null;
  const code = error instanceof ApiError ? error.code : "ERROR";
  const rid = error instanceof ApiError && error.requestId ? ` (request ${error.requestId})` : "";
  const classified = classifyError(error);

  return (
    <div className="banner banner-error" role="alert">
      <div>
        <strong>{code}</strong>: {error.message}
        {rid}
        {onRetry && (
          <button type="button" className="btn-secondary btn-sm btn-retry" onClick={onRetry}>
            Retry
          </button>
        )}
      </div>
      {classified && (
        <div className="small" style={{ marginTop: 4, opacity: 0.92 }}>
          {classified.guidance}
        </div>
      )}
    </div>
  );
}

export function ErrorState({
  title = "Unable to load data",
  error,
  onRetry,
  action,
}: {
  title?: string;
  error: ApiError | Error;
  onRetry?: () => void;
  action?: ReactNode;
}) {
  return (
    <div className="panel" role="alert">
      <h3>{title}</h3>
      <div>
        <ErrorBanner error={error} onRetry={onRetry} />
        {action}
      </div>
    </div>
  );
}
