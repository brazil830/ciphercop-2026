const PATHS = {
  control: "M3 4h18v12H3zM8 20h8M12 16v4",
  reports: "M6 3h9l4 4v14H6zM14 3v5h5M9 13h7M9 17h7",
  inbox: "M3 13l3-8h12l3 8v6H3zM3 13h5l1 3h6l1-3h5",
  logout: "M10 4H5v16h5M15 8l4 4-4 4M19 12H9",
  eye: "M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 9a3 3 0 100 6 3 3 0 000-6z",
  shield: "M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z",
  search: "M11 4a7 7 0 100 14 7 7 0 000-14zM21 21l-5-5",
  alert: "M12 3l10 18H2zM12 10v5M12 18v.5",
  refresh: "M20 11a8 8 0 10-2.3 5.7M20 4v7h-7",
} as const;
export type IconName = keyof typeof PATHS;
export function Icon({ name, size = 18, title }: { name: IconName; size?: number; title?: string }) {
  return (
    <svg className="icon" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" role={title ? "img" : undefined} aria-hidden={title ? undefined : true} aria-label={title}>
      <path d={PATHS[name]} />
    </svg>
  );
}
