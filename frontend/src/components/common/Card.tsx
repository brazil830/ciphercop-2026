import { ReactNode } from "react";

export function Panel({ title, children, badge, actions }: { title: string; children: ReactNode; badge?: ReactNode; actions?: ReactNode }) {
  return (
    <section className="panel" aria-label={title}>
      <h3 className="panel-header">
        <span>{title}</span>
        {badge}
        {actions && <span className="spacer" />}
        {actions}
      </h3>
      {children}
    </section>
  );
}

export function StatCard({
  label,
  value,
  meta,
  badge,
  icon,
}: {
  label: string;
  value: string | number;
  meta?: string;
  badge?: ReactNode;
  icon?: ReactNode;
}) {
  return (
    <div className="stat-card">
      <div className="stat-card-top">
        <span>{label}</span>
        {icon ?? badge}
      </div>
      <div className="stat-card-value">{value}</div>
      {meta && <div className="stat-card-meta">{meta}</div>}
    </div>
  );
}
