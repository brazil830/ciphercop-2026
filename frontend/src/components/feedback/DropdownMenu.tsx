import { ReactNode, useEffect, useRef, useState } from "react";

export interface DropdownOption {
  id: string;
  label: string;
  onSelect: () => void;
  danger?: boolean;
  disabled?: boolean;
}

export function DropdownMenu({
  trigger,
  items,
  align = "right",
}: {
  trigger: (open: boolean, toggle: () => void) => ReactNode;
  items: DropdownOption[];
  align?: "right" | "left";
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDocClick = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDocClick);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDocClick);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div className="dropdown" ref={rootRef}>
      {trigger(open, () => setOpen((o) => !o))}
      {open && (
        <div
          className="dropdown-menu"
          role="menu"
          style={align === "left" ? { left: 0, right: "auto" } : undefined}
        >
          {items.map((item) => (
            <button
              key={item.id}
              type="button"
              role="menuitem"
              className="dropdown-item"
              disabled={item.disabled}
              style={item.danger ? { color: "var(--c-critical)" } : undefined}
              onClick={() => {
                setOpen(false);
                item.onSelect();
              }}
            >
              {item.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
