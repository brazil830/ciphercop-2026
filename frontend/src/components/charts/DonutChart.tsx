export interface DonutSegment {
  key: string;
  label: string;
  value: number;
  color: string;
}

export function DonutChart({
  segments,
  centerValue,
  centerLabel,
  emptyMessage = "No breakdown data available.",
  size = 132,
}: {
  segments: DonutSegment[];
  centerValue?: string | number;
  centerLabel?: string;
  emptyMessage?: string;
  size?: number;
}) {
  const nonZero = segments.filter((s) => s.value > 0);
  const total = nonZero.reduce((sum, s) => sum + s.value, 0);

  if (total === 0) {
    return <p className="muted small">{emptyMessage}</p>;
  }

  const strokeWidth = 18;
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  let offset = 0;

  const summary = nonZero.map((s) => `${s.label}: ${s.value}`).join(", ");

  return (
    <div className="dash-donut-wrap">
      <div className="dash-donut-svg-box" style={{ width: size, height: size }}>
        <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img" aria-label={`Breakdown chart: ${summary}`}>
          <circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            stroke="var(--c-surface-2)"
            strokeWidth={strokeWidth}
          />
          {nonZero.map((seg) => {
            const len = (seg.value / total) * circumference;
            const dashOffset = -offset;
            offset += len;
            return (
              <circle
                key={seg.key}
                cx={size / 2}
                cy={size / 2}
                r={radius}
                fill="none"
                stroke={seg.color}
                strokeWidth={strokeWidth}
                strokeDasharray={`${len} ${circumference - len}`}
                strokeDashoffset={dashOffset}
                transform={`rotate(-90 ${size / 2} ${size / 2})`}
              />
            );
          })}
        </svg>
        <div className="dash-donut-center" aria-hidden="true">
          <strong>{centerValue ?? total}</strong>
          {centerLabel && <span>{centerLabel}</span>}
        </div>
      </div>
      <ul className="dash-chart-legend">
        {segments.map((seg) => {
          const pct = total > 0 ? Math.round((seg.value / total) * 100) : 0;
          return (
            <li key={seg.key} className="dash-legend-item">
              <span className="dash-legend-swatch" style={{ backgroundColor: seg.color }} aria-hidden="true" />
              <span className="dash-legend-label">{seg.label}</span>
              <span className="num muted">
                {seg.value} ({pct}%)
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
