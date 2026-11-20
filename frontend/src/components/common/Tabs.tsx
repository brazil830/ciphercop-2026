export interface TabOption<T extends string> {
  id: T;
  label: string;
  badge?: string | number;
}

export function Tabs<T extends string>({
  tabs,
  active,
  onChange,
  ariaLabel = "View tabs",
}: {
  tabs: readonly TabOption<T>[];
  active: T;
  onChange: (id: T) => void;
  ariaLabel?: string;
}) {
  return (
    <div className="tabs" role="tablist" aria-label={ariaLabel}>
      {tabs.map((t) => {
        const selected = t.id === active;
        return (
          <button
            key={t.id}
            type="button"
            role="tab"
            className="tab"
            aria-selected={selected}
            onClick={() => onChange(t.id)}
          >
            <span>{t.label}</span>
            {t.badge !== undefined && <span className="pill pill-neutral">{t.badge}</span>}
          </button>
        );
      })}
    </div>
  );
}
