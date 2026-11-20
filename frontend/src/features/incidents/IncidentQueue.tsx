import { useEffect, useMemo, useState } from "react";
import type { Incident } from "../../types";
import { fmtTime, hasPrecisePin, LOCATION_LABEL } from "../../utils/format";
import { EmptyState, Panel, Skeleton, StatusBadge } from "../../components/Common";
import { SearchBar } from "../../components/forms/SearchBar";
import { FilterBar } from "../../components/forms/FilterBar";
import { Pagination } from "../../components/data-display/Pagination";

const PAGE_SIZE = 8;

const STATUS_OPTIONS = [
  "received",
  "processing",
  "awaiting_review",
  "ready_for_dispatch",
  "dispatched",
  "completed",
  "failed",
  "cancelled",
] as const;

type SortMode = "newest" | "oldest" | "status";

export function IncidentQueue({
  incidents,
  selectedId,
  onSelect,
  loading = false,
}: {
  incidents: Incident[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  loading?: boolean;
}) {
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [scenarioFilter, setScenarioFilter] = useState("all");
  const [locationFilter, setLocationFilter] = useState("all");
  const [sortMode, setSortMode] = useState<SortMode>("newest");
  const [offset, setOffset] = useState(0);

  useEffect(() => {
    setOffset(0);
  }, [search, statusFilter, scenarioFilter, locationFilter, sortMode]);

  const hasFilters =
    search.trim() !== "" ||
    statusFilter !== "all" ||
    scenarioFilter !== "all" ||
    locationFilter !== "all";

  const resetFilters = () => {
    setSearch("");
    setStatusFilter("all");
    setScenarioFilter("all");
    setLocationFilter("all");
    setSortMode("newest");
    setOffset(0);
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = incidents.filter((i) => {
      if (statusFilter !== "all" && i.status !== statusFilter) return false;
      if (scenarioFilter === "unclassified" && i.scenario !== null) return false;
      if (scenarioFilter !== "all" && scenarioFilter !== "unclassified" && i.scenario !== scenarioFilter) return false;
      if (locationFilter !== "all" && i.location.resolution_status !== locationFilter) return false;
      if (q) {
        const hay = `${i.id} ${i.reported_location ?? ""} ${i.scenario ?? ""} ${i.status}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    list.sort((a, b) => {
      if (sortMode === "status") {
        const cmp = a.status.localeCompare(b.status);
        return cmp !== 0 ? cmp : Date.parse(b.created_at) - Date.parse(a.created_at);
      }
      const diff = Date.parse(b.created_at) - Date.parse(a.created_at);
      return sortMode === "oldest" ? -diff : diff;
    });

    return list;
  }, [incidents, search, statusFilter, scenarioFilter, locationFilter, sortMode]);

  const paged = useMemo(() => filtered.slice(offset, offset + PAGE_SIZE), [filtered, offset]);

  return (
    <Panel title="Incident queue" badge={incidents.length > 0 ? <span className="pill pill-neutral">{filtered.length}</span> : undefined}>
      {loading && <Skeleton lines={5} />}
      {!loading && incidents.length === 0 && (
        <EmptyState title="No incidents yet" hint="Submit a radio transcript or audio clip above to open the first incident." />
      )}
      {!loading && incidents.length > 0 && (
        <>
          <div style={{ paddingTop: "var(--s-2)" }}>
            <div style={{ marginBottom: "var(--s-2)" }}>
              <SearchBar
                value={search}
                onChange={setSearch}
                placeholder="Search ID, location, scenario..."
                ariaLabel="Search incidents"
              />
            </div>
            <FilterBar onReset={resetFilters} hasActiveFilters={hasFilters}>
              <select
                aria-label="Filter status"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
              >
                <option value="all">All statuses</option>
                {STATUS_OPTIONS.map((st) => (
                  <option key={st} value={st}>
                    {st.replace(/_/g, " ")}
                  </option>
                ))}
              </select>
              <select
                aria-label="Filter scenario"
                value={scenarioFilter}
                onChange={(e) => setScenarioFilter(e.target.value)}
              >
                <option value="all">All scenarios</option>
                <option value="crowd">crowd</option>
                <option value="protest">protest</option>
                <option value="crime_scene">crime scene</option>
                <option value="unclassified">unclassified</option>
              </select>
              <select
                aria-label="Filter location status"
                value={locationFilter}
                onChange={(e) => setLocationFilter(e.target.value)}
              >
                <option value="all">All locations</option>
                <option value="unresolved">unresolved</option>
                <option value="ambiguous">ambiguous</option>
                <option value="resolved">resolved</option>
                <option value="operator_confirmed">operator confirmed</option>
              </select>
              <select
                aria-label="Sort incidents"
                value={sortMode}
                onChange={(e) => setSortMode(e.target.value as SortMode)}
              >
                <option value="newest">Newest first</option>
                <option value="oldest">Oldest first</option>
                <option value="status">By status</option>
              </select>
            </FilterBar>
          </div>
          {filtered.length === 0 ? (
            <EmptyState
              icon="search"
              title="No matching incidents"
              hint="Adjust search terms or clear active queue filters."
              action={{ label: "Reset filters", onClick: resetFilters }}
            />
          ) : (
            <>
              <div className="table-wrap">
                <table className="table queue-table">
                  <thead>
                    <tr>
                      <th>Incident</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {paged.map((i) => (
                      <tr key={i.id} className={i.id === selectedId ? "selected" : undefined} onClick={() => onSelect(i.id)}>
                        <td>
                          <button type="button" className={i.id === selectedId ? "queue-item selected" : "queue-item"} aria-label={`Incident ${i.id.slice(0, 8)}`}>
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
                              {hasPrecisePin(i)
                                ? LOCATION_LABEL[i.location.resolution_status]
                                : i.location.resolution_status === "ambiguous"
                                  ? LOCATION_LABEL.ambiguous
                                  : "location unresolved"}
                            </span>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {filtered.length > PAGE_SIZE && (
                <Pagination total={filtered.length} limit={PAGE_SIZE} offset={offset} onOffsetChange={setOffset} />
              )}
            </>
          )}
        </>
      )}
    </Panel>
  );
}
