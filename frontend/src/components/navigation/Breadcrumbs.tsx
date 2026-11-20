import { ChevronRight } from "lucide-react";
import { Link } from "react-router-dom";
import type { BreadcrumbItem } from "../../constants/navigation";

export function Breadcrumbs({ items }: { items: BreadcrumbItem[] }) {
  return (
    <nav className="breadcrumbs" aria-label="Breadcrumb">
      {items.map((item, idx) => {
        const last = idx === items.length - 1;
        return (
          <span key={`${item.label}-${idx}`} style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
            {idx > 0 && <ChevronRight size={13} aria-hidden="true" />}
            {!last && item.path ? (
              <Link to={item.path}>{item.label}</Link>
            ) : (
              <span className={last ? "crumb-current" : undefined} aria-current={last ? "page" : undefined}>
                {item.label}
              </span>
            )}
          </span>
        );
      })}
    </nav>
  );
}
