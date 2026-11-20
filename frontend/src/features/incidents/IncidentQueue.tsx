import type { Incident } from "../../types";
import { fmtTime, hasPrecisePin, LOCATION_LABEL } from "../../utils/format";
import { EmptyState, Panel, Skeleton, StatusBadge } from "../../components/Common";

export function IncidentQueue({ incidents, selectedId, onSelect, loading = false }: { incidents: Incident[]; selectedId: string | null; onSelect: (id: string) => void; loading?: boolean }) {
  return (
    <Panel title="Incident queue">
      {loading && <Skeleton lines={5} />}
      {!loading && incidents.length === 0 && <EmptyState title="No incidents yet" hint="Submit a radio transcript or audio clip above to open the first incident." />}
      {incidents.length > 0 && (
        <div className="table-wrap">
          <table className="table queue-table">
            <thead>
              <tr>
                <th>Incident</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {incidents.map((i) => (
                <tr key={i.id} className={i.id === selectedId ? "selected" : undefined} onClick={() => onSelect(i.id)}>
                  <td>
                    <button className={i.id === selectedId ? "queue-item selected" : "queue-item"} aria-label={`Incident ${i.id.slice(0, 8)}`}>
                      <span className="queue-title">{i.reported_location ?? "Location not extracted"}</span>
                      <span className="queue-meta">
                        {i.id.slice(0, 8)} · {fmtTime(i.created_at)}
                      </span>
                    </button>
                  </td>
                  <td>
                    <div className="queue-status">
                      <StatusBadge status={i.status} />
                      <span className="pill pill-neutral">{i.scenario ? i.scenario.replace(/_/g, " ") : "unclassified"}</span>
                      <span className={hasPrecisePin(i) ? "chip chip-ok" : "chip chip-warn"}>
                        {hasPrecisePin(i) ? LOCATION_LABEL[i.location.resolution_status] : i.location.resolution_status === "ambiguous" ? LOCATION_LABEL.ambiguous : "location unresolved"}
                      </span>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Panel>
  );
}
