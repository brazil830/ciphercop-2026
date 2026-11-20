import type { Observation } from "../../types";
import { fmtConfidence, fmtTime } from "../../utils/format";
import { EmptyState, Panel, SimulatedBadge } from "../../components/Common";

const PRIORITY: Record<string, number> = { walkie_talkie: 1, cctv: 2, drone_feed: 2, public_info: 3, cell_tower: 3 };

function summarise(o: Observation): string {
  const v = o.value ?? {};
  switch (o.observation_type) {
    case "classification":
      return `Proposed scenario: ${v.proposed_scenario ?? "none"}`;
    case "location":
      return `Location "${v.location_text ?? "n/a"}": ${v.resolution_status ?? "unresolved"}${v.conflict ? " (conflict flagged)" : ""}`;
    case "location_conflict":
      return "Conflicting lower-priority location kept for review";
    case "source_status":
      return `Feed ${v.state ?? "unknown"}${v.reason ? `: ${v.reason}` : ""}`;
    default:
      return o.observation_type;
  }
}

export function EvidenceTimeline({ observations }: { observations: Observation[] }) {
  const sorted = [...observations].sort((a, b) => a.observed_at.localeCompare(b.observed_at));
  return (
    <Panel title="Source evidence timeline">
      {sorted.length === 0 && <EmptyState title="No evidence recorded" hint="Observations from radio, CCTV and drone sources appear here." />}
      <ol className="timeline">
        {sorted.map((o) => (
          <li key={o.id}>
            <div>
              <strong>{o.source}</strong> <span className="muted">priority {PRIORITY[o.source] ?? "?"}</span> · {fmtTime(o.observed_at)}
              {o.is_simulated && <> <SimulatedBadge /></>}
            </div>
            <div>{summarise(o)}</div>
            <div className="muted small">
              model {o.model_name ?? "n/a"} · confidence {fmtConfidence(o.confidence)} · review {o.review_status}
              {o.observation_type === "source_status" && o.value?.state !== "AVAILABLE" ? " · feed unavailable, no estimate produced" : ""}
              {" · limitations: model output is an estimate and needs operator verification"}
            </div>
          </li>
        ))}
      </ol>
    </Panel>
  );
}
