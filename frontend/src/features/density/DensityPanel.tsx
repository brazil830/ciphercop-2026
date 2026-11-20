import { useState } from "react";
import { api } from "../../api/endpoints";
import { EmptyState, ErrorBanner, Panel, SimulatedBadge, Skeleton } from "../../components/Common";
import type { ComparisonStatus, DensityEstimate, DensityResponse } from "../../types";
import { fmtConfidence, fmtTime } from "../../utils/format";

const COMPARISON_TEXT: Record<ComparisonStatus, string> = {
  close: "Estimates are close",
  material_difference: "Material difference between sources: higher-priority source selected, both retained",
  not_comparable: "Not comparable (different time window or area)",
  one_source_only: "Only one source available",
};

const SOURCE_LABEL: Record<string, string> = { cctv: "CCTV", cell_tower: "Cell tower", drone_feed: "Drone feed" };

export function EstimateCard({ e }: { e: DensityEstimate }) {
  return (
    <div className={e.preferred ? "estimate preferred" : "estimate"} data-testid={`estimate-${e.source}`}>
      <h5>
        {SOURCE_LABEL[e.source] ?? e.source} {e.is_simulated && <SimulatedBadge />} {e.preferred && <span className="chip chip-ok">selected</span>}
      </h5>
      <div className="big">{e.density_level ?? "n/a"}</div>
      <div>≈ {e.people_count_estimate ?? "n/a"} people (estimate)</div>
      <div className="muted small">
        confidence {fmtConfidence(e.confidence)} · {fmtTime(e.observed_at)} · model {e.model_name ?? "n/a"}
        {e.h3_cell ? ` · cell ${e.h3_cell}` : ""}
      </div>
    </div>
  );
}

export function DensityView({ density }: { density: DensityResponse }) {
  const latestBySource = new Map<string, DensityEstimate>();
  density.estimates.forEach((e) => {
    if (!latestBySource.has(e.source)) latestBySource.set(e.source, e); // newest first
  });
  const unavailable = density.source_status.filter((s) => s.state !== "AVAILABLE");
  return (
    <>
      {unavailable.map((s) => (
        <div className="banner banner-warn" role="status" key={s.input_id ?? s.observed_at} data-testid="feed-unavailable">
          Feed unavailable ({s.state}
          {s.reason ? `: ${s.reason}` : ""}). No estimate was produced from this source.
        </div>
      ))}
      {latestBySource.size === 0 && <EmptyState icon="search" title="No density estimate yet" hint="Run a CCTV analysis to produce one." />}
      <div className="estimates">
        {[...latestBySource.values()].map((e) => (
          <EstimateCard key={e.id} e={e} />
        ))}
      </div>
      <p data-testid="comparison-status" className="small">
        Comparison: <strong>{density.comparison_status ? density.comparison_status.replace(/_/g, " ") : "none"}</strong>
        {density.comparison_status ? ` - ${COMPARISON_TEXT[density.comparison_status]}` : ""}
      </p>
      <ul className="small muted">
        {density.limitations.map((l) => (
          <li key={l}>{l}</li>
        ))}
      </ul>
    </>
  );
}

export function DensityPanel({ incidentId, density, canRun, onChanged }: { incidentId: string; density: DensityResponse | null; canRun: boolean; onChanged: () => void }) {
  const [error, setError] = useState<Error | null>(null);
  const run = async (sources: string[]) => {
    setError(null);
    try {
      await api.runDensity(incidentId, sources);
      onChanged();
    } catch (e) {
      setError(e as Error);
    }
  };
  return (
    <Panel title="Density">
      <ErrorBanner error={error} />
      {density ? <DensityView density={density} /> : <Skeleton lines={3} />}
      {canRun && (
        <div className="row">
          <button onClick={() => run(["cctv"])}>Run CCTV analysis</button>
          <button onClick={() => run(["cctv", "cell_tower"])}>Compare with simulated cell tower</button>
        </div>
      )}
    </Panel>
  );
}
