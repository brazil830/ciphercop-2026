import { useEffect, useState } from "react";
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
      {report.annotations.length > 0 && (
        <div className="banner banner-warn">
          Suggested perimeter annotation ({report.annotations.length} GeoJSON feature
          {report.annotations.length === 1 ? "" : "s"}) is for officer review and is not an enforced cordon.
          <details style={{ marginTop: "var(--s-1)" }}>
            <summary className="small">Inspect perimeter GeoJSON</summary>
            <pre className="ops-mono-pre" style={{ marginTop: "var(--s-1)" }}>
              {JSON.stringify(report.annotations, null, 2)}
            </pre>
          </details>
        </div>
      )}
      <h5>Limitations</h5>
      <ul data-testid="limitations">
        {report.limitations.map((l) => (
          <li key={l}>{l}</li>
        ))}
      </ul>
    </article>
  );
}

export function ReportPanel({
  incidentId,
  reports,
  canCreate,
  canShare,
  canView,
  onChanged,
}: {
  incidentId: string;
  reports: Report[];
  canCreate: boolean;
  canShare: boolean;
  canView: boolean;
  onChanged: () => void;
}) {
  const [selectedReportId, setSelectedReportId] = useState<string>("");
  const [error, setError] = useState<Error | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [officer, setOfficer] = useState("field_officer");

  useEffect(() => {
    setSelectedReportId("");
    setError(null);
    setNote(null);
  }, [incidentId]);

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

  const activeReport = reports.find((r) => r.report_id === selectedReportId) ?? reports[0];

  const shareTargets = officer
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

  return (
    <Panel title="Reports">
      <ErrorBanner error={error} />
      {error && canCreate && (
        <button type="button" onClick={() => run(() => api.createReport(incidentId))}>
          Retry report generation
        </button>
      )}
      {note && <p className="banner banner-ok">{note}</p>}
      {canCreate && (
        <div className="row">
          <button type="button" className="btn-primary" onClick={() => run(() => api.createReport(incidentId))}>
            Generate report
          </button>
        </div>
      )}
      {!canView && <p className="muted">Your role cannot view reports.</p>}
      {canView && reports.length === 0 && (
        <EmptyState
          icon="reports"
          title="No report available"
          hint={canCreate ? "Generate a report from the confirmed evidence." : "Only reports shared with you are listed."}
        />
      )}
      {reports.length > 1 && (
        <label style={{ marginBottom: "var(--s-2)" }}>
          Report history ({reports.length})
          <select
            aria-label="Report history"
            value={activeReport?.report_id ?? ""}
            onChange={(e) => setSelectedReportId(e.target.value)}
          >
            {reports.map((r) => (
              <option key={r.report_id} value={r.report_id}>
                {r.report_id.slice(0, 8)} · {r.scenario.replace(/_/g, " ")} · {fmtTime(r.created_at)}
              </option>
            ))}
          </select>
        </label>
      )}
      {activeReport && <ReportView report={activeReport} />}
      {activeReport && canShare && (
        <div className="row">
          <select
            aria-label="Preset officer"
            value={officer === "field_officer" ? "field_officer" : "custom"}
            onChange={(e) => {
              if (e.target.value !== "custom") setOfficer(e.target.value);
            }}
            style={{ maxWidth: 160 }}
          >
            <option value="field_officer">field_officer (seed)</option>
            <option value="custom">Custom username(s)</option>
          </select>
          <input
            aria-label="Officer username"
            value={officer}
            onChange={(e) => setOfficer(e.target.value)}
            placeholder="Comma-separated usernames"
          />
          <button
            type="button"
            disabled={shareTargets.length === 0}
            onClick={() =>
              run(
                () => api.shareReport(activeReport.report_id, shareTargets),
                `Shared with ${shareTargets.join(", ")}`,
              )
            }
          >
            Share with field officer
          </button>
        </div>
      )}
    </Panel>
  );
}
