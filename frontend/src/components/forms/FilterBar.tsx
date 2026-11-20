import { ReactNode } from "react";

export function FilterBar({ children, onReset, hasActiveFilters = false }: { children: ReactNode; onReset?: () => void; hasActiveFilters?: boolean }) {
  return (
    <div className="filter-bar" role="region" aria-label="Filters">
      {children}
      {onReset && hasActiveFilters && (
        <button type="button" className="btn-ghost btn-sm" onClick={onReset}>
          Reset filters
        </button>
      )}
    </div>
  );
}
