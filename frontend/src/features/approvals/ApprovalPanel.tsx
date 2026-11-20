import { useState } from "react";
import { api } from "../../api/endpoints";
import { ErrorBanner, Panel } from "../../components/Common";
import type { Approval, Features, Incident, User } from "../../types";

/**
 * P2 supervisor approval view. Rendered only when the backend reports face matching as enabled; otherwise
 * the panel states that matching is disabled. The backend independently enforces scenario, approval and role.
 */
export function ApprovalPanel({ incident, features, user }: { incident: Incident; features: Features | null; user: User }) {
  const [approval, setApproval] = useState<Approval | null>(null);
  const [approvalId, setApprovalId] = useState("");
  const [reason, setReason] = useState("");
  const [error, setError] = useState<Error | null>(null);

  if (!features?.face_match_enabled) {
    return (
      <Panel title="Supervisor approval">
        <p data-testid="face-match-disabled">Face matching disabled. No face-recognition action is available in this deployment.</p>
      </Panel>
    );
  }

  const act = async (fn: () => Promise<Approval>) => {
    setError(null);
    try {
      setApproval(await fn());
    } catch (e) {
      setError(e as Error);
    }
  };
  const canRequest = user.permissions.includes("approval.request");
  const canDecide = user.permissions.includes("approval.decide");

  return (
    <Panel title="Supervisor approval (P2)">
      <ErrorBanner error={error} />
      {incident.scenario !== "crime_scene" ? (
        <p>Not available: face matching is limited to confirmed crime-scene incidents.</p>
      ) : (
        <>
          <p className="muted small">Any match is an unverified lead for human verification, never an identity assertion.</p>
          <input aria-label="Approval reason" placeholder="Stated purpose" value={reason} onChange={(e) => setReason(e.target.value)} />
          {canRequest && <button disabled={!reason.trim()} onClick={() => act(() => api.requestApproval(incident.id, reason.trim()))}>Request supervisor approval</button>}
          {canDecide && (
            <div className="row">
              <input aria-label="Approval id" placeholder="Approval id" value={approvalId} onChange={(e) => setApprovalId(e.target.value)} />
              <button disabled={!approvalId || !reason.trim()} onClick={() => act(() => api.decideApproval(approvalId, "approved", reason.trim()))}>Approve</button>
              <button disabled={!approvalId || !reason.trim()} onClick={() => act(() => api.decideApproval(approvalId, "rejected", reason.trim()))}>Reject</button>
            </div>
          )}
          {approval && (
            <p data-testid="approval-status">
              Approval {approval.approval_id}: <strong>{approval.status}</strong>
            </p>
          )}
        </>
      )}
    </Panel>
  );
}
