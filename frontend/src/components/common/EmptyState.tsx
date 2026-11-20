import { ReactNode } from "react";
import { Icon, IconName } from "../Icon";

export function EmptyState({
  title,
  hint,
  icon = "inbox",
  action,
}: {
  title: string;
  hint?: string;
  icon?: IconName | ReactNode;
  action?: { label: string; onClick: () => void };
}) {
  return (
    <div className="empty-state">
      {typeof icon === "string" ? <Icon name={icon as IconName} size={28} /> : icon}
      <div className="empty-title">{title}</div>
      {hint && <div className="empty-hint">{hint}</div>}
      {action && (
        <button type="button" className="btn-secondary btn-sm" onClick={action.onClick}>
          {action.label}
        </button>
      )}
    </div>
  );
}
