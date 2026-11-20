export function MetricBar({ label, value, max, display }: { label: string; value: number; max: number; display?: string }) {
  const pct = max > 0 ? Math.min(100, Math.max(0, Math.round((value / max) * 100))) : 0;
  return (
    <div style={{ marginBottom: "var(--s-2)" }}>
      <div className="row" style={{ marginTop: 0, marginBottom: 4, justifyContent: "space-between" }}>
        <span className="small">{label}</span>
        <span className="small num muted">{display ?? value}</span>
      </div>
      <div className="metric-bar-track" role="progressbar" aria-valuenow={value} aria-valuemin={0} aria-valuemax={max} aria-label={label}>
        <div className="metric-bar-fill" style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}
