import { ReactNode } from "react";

export interface TimelineEntry {
  id: string;
  header: ReactNode;
  body: ReactNode;
  meta?: ReactNode;
}

export function Timeline({ entries, emptyMessage = "No timeline entries yet." }: { entries: TimelineEntry[]; emptyMessage?: string }) {
  if (entries.length === 0) {
    return <p className="muted small">{emptyMessage}</p>;
  }
  return (
    <ol className="timeline">
      {entries.map((entry) => (
        <li key={entry.id}>
          <div>{entry.header}</div>
          <div>{entry.body}</div>
          {entry.meta && <div className="muted small">{entry.meta}</div>}
        </li>
      ))}
    </ol>
  );
}
