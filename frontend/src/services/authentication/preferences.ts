export type TelemetryUnits = "metric" | "aviation";
export type CoordinateFormat = "decimal" | "dms";

export interface UserPreferences {
  units: TelemetryUnits;
  coordFormat: CoordinateFormat;
  sidebarCollapsedDefault: boolean;
  onboardingCompleted: boolean;
  profile: {
    displayName: string;
    callsign: string;
    unit: string;
    phone: string;
    agencyName: string;
    jurisdiction: string;
    agencyType: string;
  };
}

const DEFAULT_PREFS: UserPreferences = {
  units: "metric",
  coordFormat: "decimal",
  sidebarCollapsedDefault: false,
  onboardingCompleted: false,
  profile: {
    displayName: "",
    callsign: "",
    unit: "",
    phone: "",
    agencyName: "",
    jurisdiction: "",
    agencyType: "police_department",
  },
};

function keyFor(userId: string): string {
  return `ciphercop.prefs.${userId}`;
}

export function loadUserPreferences(userId: string): UserPreferences {
  try {
    const raw = localStorage.getItem(keyFor(userId));
    if (!raw) return { ...DEFAULT_PREFS, profile: { ...DEFAULT_PREFS.profile } };
    const parsed = JSON.parse(raw) as Partial<UserPreferences>;
    return {
      ...DEFAULT_PREFS,
      ...parsed,
      profile: {
        ...DEFAULT_PREFS.profile,
        ...(parsed.profile ?? {}),
      },
    };
  } catch {
    return { ...DEFAULT_PREFS, profile: { ...DEFAULT_PREFS.profile } };
  }
}

export function saveUserPreferences(userId: string, prefs: UserPreferences): void {
  try {
    localStorage.setItem(keyFor(userId), JSON.stringify(prefs));
  } catch {
    /* ignore storage quota failures */
  }
}
