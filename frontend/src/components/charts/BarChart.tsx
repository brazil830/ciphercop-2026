export type BarTone = "accent" | "ok" | "warn" | "critical" | "neutral" | "sim";

export interface BarItem {
  key: string;
  label: string;
  value: number;
  tone?: BarTone;
  display?: string;
}

const TONE_COLOR: Record<BarTone, string> = {
  accent: "var(--c-accent)",
  ok: "var(--c-ok)",
  warn: "var(--c-warn)",
  critical: "var(--c-critical)",
  neutral: "var(--c-neutral)",
  sim: "var(--c-sim-border)",
};

export function BarChart({
  bars,
  emptyMessage = "No metrics available.",
}: {
  bars: BarItem[];
  emptyMessage?: string;
}) {
  if (bars.length === 0) {
    return <p className="muted small">{emptyMessage}</p>;
  }

  const max = Math.max(1, ...bars.map((b) => b.value));

  return (
    <div className="dash-bar-list">
      {bars.map((bar) => {
        const pct = Math.min(100, Math.max(0, Math.round((bar.value / max) * 100)));
        const fill = TONE_COLOR[bar.tone ?? "accent"];
        return (
          <div key={bar.key} className="dash-bar-row">
            <div className="dash-bar-meta">
              <span className="small">{bar.label}</span>
              <span className="small num muted">{bar.display ?? bar.value}</span>
            </div>
            <div
              className="metric-bar-track"
              role="progressbar"
              aria-valuenow={bar.value}
              aria-valuemin={0}
              aria-valuemax={max}
              aria-label={bar.label}
            >
              <div className="metric-bar-fill" style={{ width: `${pct}%`, background: fill }} />
            </div>
          </div>
        );
      })}
    </div>
  );
}
