import { ArrowUpDown } from "lucide-react";
import { ReactNode } from "react";
import type { SortState } from "../../types";
import { Skeleton } from "../common/Skeleton";

export interface Column<T> {
  key: string;
  header: string;
  sortable?: boolean;
  align?: "left" | "right";
  render: (row: T) => ReactNode;
}

export function DataTable<T>({
  columns,
  rows,
  rowKey,
  loading = false,
  emptyMessage = "No records found.",
  sort,
  onSort,
  selectedKey,
  onRowClick,
  testId,
}: {
  columns: Column<T>[];
  rows: T[];
  rowKey: (row: T) => string;
  loading?: boolean;
  emptyMessage?: string;
  sort?: SortState;
  onSort?: (next: SortState) => void;
  selectedKey?: string | null;
  onRowClick?: (row: T) => void;
  testId?: string;
}) {
  const toggleSort = (key: string) => {
    if (!onSort) return;
    if (sort?.key === key) {
      onSort({ key, direction: sort.direction === "asc" ? "desc" : "asc" });
    } else {
      onSort({ key, direction: "asc" });
    }
  };

  if (loading && rows.length === 0) {
    return (
      <div style={{ padding: "var(--s-3)" }}>
        <Skeleton lines={5} />
      </div>
    );
  }

  return (
    <div className="table-wrap">
      <table className="table">
        <thead>
          <tr>
            {columns.map((col) => {
              const isSorted = sort?.key === col.key;
              const ariaSort =
                col.sortable && onSort
                  ? isSorted
                    ? sort?.direction === "asc"
                      ? "ascending"
                      : "descending"
                    : "none"
                  : undefined;
              return (
                <th
                  key={col.key}
                  scope="col"
                  aria-sort={ariaSort}
                  style={col.align === "right" ? { textAlign: "right" } : undefined}
                >
                  {col.sortable && onSort ? (
                    <button type="button" className="table-sort-btn" onClick={() => toggleSort(col.key)}>
                      <span>{col.header}</span>
                      <ArrowUpDown size={12} aria-hidden="true" />
                    </button>
                  ) : (
                    col.header
                  )}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody data-testid={testId}>
          {rows.map((row) => {
            const key = rowKey(row);
            const selected = selectedKey === key;
            return (
              <tr
                key={key}
                className={selected ? "selected" : undefined}
                style={onRowClick ? { cursor: "pointer" } : undefined}
                tabIndex={onRowClick ? 0 : undefined}
                aria-selected={onRowClick ? selected : undefined}
                onClick={onRowClick ? () => onRowClick(row) : undefined}
                onKeyDown={
                  onRowClick
                    ? (e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          onRowClick(row);
                        }
                      }
                    : undefined
                }
              >
                {columns.map((col) => (
                  <td key={col.key} style={col.align === "right" ? { textAlign: "right" } : undefined}>
                    {col.render(row)}
                  </td>
                ))}
              </tr>
            );
          })}
          {rows.length === 0 && (
            <tr>
              <td colSpan={columns.length} className="empty-cell">
                {emptyMessage}
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}
