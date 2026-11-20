import type { Incident } from "../../types";
import { fmtTime, hasPrecisePin, LOCATION_LABEL } from "../../utils/format";
import { Panel } from "../../components/Common";

export function IncidentQueue({ incidents, selectedId, onSelect }: { incidents: Incident[]; selectedId: string | null; onSelect: (id: string) => void }) {
  return (
    <Panel title="Incident queue">
      {incidents.length === 0 && <p className="muted">No incidents yet.</p>}
      <ul className="queue">
        {incidents.map((i) => (
          <li key={i.id}>
            <button className={i.id === selectedId ? "queue-item selected" : "queue-item"} onClick={() => onSelect(i.id)} aria-label={`Incident ${i.id.slice(0, 8)}`}>
              <span className="queue-title">{i.reported_location ?? "Location not extracted"}</span>
              <span className="queue-meta">
                {i.scenario ?? "unclassified"} · {i.status.replace(/_/g, " ")} · {fmtTime(i.created_at)}
              </span>
              <span className={hasPrecisePin(i) ? "chip chip-ok" : "chip chip-warn"}>
                {hasPrecisePin(i) ? LOCATION_LABEL[i.location.resolution_status] : i.location.resolution_status === "ambiguous" ? LOCATION_LABEL.ambiguous : "location unresolved"}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </Panel>
  );
}
