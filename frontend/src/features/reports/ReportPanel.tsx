import { useState } from "react";
import { api } from "../../api/endpoints";
import { EmptyState, ErrorBanner, Panel } from "../../components/Common";
import type { Report } from "../../types";
import { fmtTime } from "../../utils/format";

export function ReportView({ report }: { report: Report }) {
  return (
    <article className="report">
      <h4>
        {report.scenario.replace("_", " ")} report · {fmtTime(report.created_at)}
      </h4>
      <p>{report.summary}</p>
      <h5>Findings</h5>
      <ul>
        {report.findings
          .filter((f) => f.text)
          .map((f, i) => (
            <li key={i}>{f.text as string}</li>
          ))}
      </ul>
      <h5>Suggested response (suggestions only; operator decides)</h5>
      <ul>
        {report.suggested_response.map((s, i) => (
          <li key={i}>{s.text}</li>
        ))}
      </ul>
      {report.annotations.length > 0 && <p className="banner banner-warn">Suggested perimeter annotation is for officer review and is not an enforced cordon.</p>}
      <h5>Limitations</h5>
      <ul data-testid="limitations">
        {report.limitations.map((l) => (
          <li key={l}>{l}</li>
        ))}
      </ul>
    </article>
  );
}

export function ReportPanel({ incidentId, reports, canCreate, canShare, canView, onChanged }: { incidentId: string; reports: Report[]; canCreate: boolean; canShare: boolean; canView: boolean; onChanged: () => void }) {
  const [error, setError] = useState<Error | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [officer, setOfficer] = useState("field_officer");

  const run = async (fn: () => Promise<unknown>, done?: string) => {
    setError(null);
    setNote(null);
    try {
      await fn();
      if (done) setNote(done);
      onChanged();
    } catch (e) {
      setError(e as Error);
    }
  };
  const latest = reports[0];
  return (
    <Panel title="Reports">
      <ErrorBanner error={error} />
      {error && canCreate && (
        <button onClick={() => run(() => api.createReport(incidentId))}>Retry report generation</button>
      )}
      {note && <p className="banner banner-ok">{note}</p>}
      {canCreate && (
        <div className="row">
          <button className="btn-primary" onClick={() => run(() => api.createReport(incidentId))}>
            Generate report
          </button>
        </div>
      )}
      {!canView && <p className="muted">Your role cannot view reports.</p>}
      {canView && reports.length === 0 && (
        <EmptyState icon="reports" title="No report available" hint={canCreate ? "Generate a report from the confirmed evidence." : "Only reports shared with you are listed."} />
      )}
      {latest && <ReportView report={latest} />}
      {latest && canShare && (
        <div className="row">
          <input aria-label="Officer username" value={officer} onChange={(e) => setOfficer(e.target.value)} />
          <button onClick={() => run(() => api.shareReport(latest.report_id, [officer]), `Shared with ${officer}`)}>Share with field officer</button>
        </div>
      )}
    </Panel>
  );
}
