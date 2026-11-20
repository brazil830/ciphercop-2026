# CipherCop 2026 — Enterprise UI/UX & Frontend Architecture Plan (`FRONTEND_REDESIGN_PLAN.md`)

**Baseline Inspected:** `frontend/` (React `18.3.1`, TypeScript `5.9.3`, Vite `5.4.21`, MapLibre GL `4.7.1`, `h3-js 4.5.0`)  
**Goal:** Re-architect the frontend into an authentic, enterprise-grade **Public Safety Drone Operations Platform** preserving 100% of existing working backend features while honestly separating live backend data, software simulations, and backend-pending interfaces.

---

## 1. Design Philosophy & Visual Direction

### 1.1 Reference Paradigm
Inspired by real-world **aviation operations centers, air traffic/UAS management consoles, CAD/emergency dispatch terminals, and enterprise GIS platforms**:
- High-information-density operational layouts with crisp visual hierarchy and restrained chrome.
- Tabular numeric alignment (`font-variant-numeric: tabular-nums`) on all coordinates, telemetry, timestamps, counts, confidence scores, and audit IDs.
- Explicit provenance markers everywhere: **Live Backend**, **Real AI Model (Whisper / YOLOv8n)**, **SIMULATED (Software Flight Engine / Seeded Cell Tower)**, and **Unavailable / Integration Pending**.

### 1.2 Explicit Anti-Patterns Excluded
- No glassmorphism, backdrop blurs, neon glows, or decorative gradients.
- No oversized hero typography, marketing fluff, or empty card grids.
- No fake live video loops pretending hardware connectivity or fabricated KPI numbers.
- No `window.alert()` / `confirm()` dialogs; all feedback uses accessible inline banners, modal dialogs, or toast notifications.

---

## 2. Centralized Design System & Tokens

Implemented in `frontend/src/styles/tokens.css`, `themes.css`, `base.css`, and `components.css`:

| Token Category | Light Mode (`[data-theme="light"]`) | Dark Mode (`[data-theme="dark"]`) |
|---|---|---|
| Navigation Rail | `#0f172a` (deep navy slate) | `#090e1a` (deep command slate) |
| App Canvas (`--c-bg`) | `#f1f4f8` | `#0d1320` |
| Surface / Card (`--c-surface`) | `#ffffff` | `#141c2b` |
| Elevated Surface (`--c-surface-2`) | `#f8fafc` | `#1b2538` |
| Primary Border (`--c-border`) | `#dce2ea` | `#27344a` |
| Primary Text (`--c-text`) | `#111827` | `#e6edf6` |
| Secondary Text (`--c-text-2`) | `#475569` | `#9aa8be` |
| Primary Action (`--c-accent`) | `#1d6fe0` (hover `#155bc0`) | `#3b82f6` (hover `#2563eb`) |
| Operational OK (`--c-ok`) | `#15803d` / soft `#dcfce7` | `#22c55e` / soft `rgba(34,197,94,.16)` |
| Warning (`--c-warn`) | `#b45309` / soft `#fef3c7` | `#f59e0b` / soft `rgba(245,158,11,.16)` |
| Critical Alert (`--c-critical`) | `#b91c1c` / soft `#fee2e2` | `#ef4444` / soft `rgba(239,68,68,.18)` |
| Simulation Tag (`--c-sim`) | `#854d0e` / soft `#fef9c3` / border `#eab308` | `#fbbf24` / soft `rgba(251,191,36,.15)` |

- **Typography:** System UI sans (`--font-sans`) + monospace (`--font-mono`) for coordinates, H3 cell IDs, UUIDs, correlation IDs, and telemetry readouts; restrained scale `11px`–`24px` (except landing H1 `36px–42px`).
- **Spacing & Radii:** Strict `4px`/`8px` spatial scale (`4, 8, 12, 16, 20, 24, 32, 48`); restrained radius (`--r-1: 2px`, `--r-2: 4px`, `--r-3: 6px`).
- **Z-Index Layers:** Base (`1`), Sticky Table Headers (`10`), Map Overlays (`20`), Sidebar/Header (`30`), Dropdown/Popover (`40`), Modal Backdrop/Dialog (`50`), Toast Stack (`60`).
- **Accessibility & Motion:** High-contrast focus ring (`2px solid var(--c-accent)`), `prefers-reduced-motion: reduce` support, WCAG 2.2 AA contrast compliance across light and dark modes.

---

## 3. Target Modular Frontend Architecture

Adapting the requested structure cleanly to `frontend/src/` while maintaining Vitest compatibility:

```text
frontend/src/
  app/
    providers/        AuthProvider, ThemeProvider, ToastProvider, RealtimeProvider, ErrorBoundary
    router/           AppRouter, ProtectedRoute, RoleRoute, routeConfig
    layouts/          PublicLayout, AuthLayout, ConsoleLayout (sidebar + topbar + breadcrumbs)
    configuration/    env config, feature flags, navigation definitions, RBAC permission map
  components/
    common/           Button, Badge, StatusBadge, SimulatedBadge, Card, Panel, EmptyState, Skeleton
    navigation/       Sidebar, Topbar, Breadcrumbs, PageHeader, Tabs
    data-display/     DataTable (sort/filter/pagination), StatCard, Timeline, KeyValueList
    forms/            FormField, Input, Select, Textarea, CoordinateInput, FileUpload, SearchBar
    feedback/         ErrorBanner, AlertBanner, Modal, ConfirmDialog, ToastContainer, ConnectionStatus
    maps/             MapView (MapLibre GL), mapData, LayerToggleControl, CoordinatePicker
    charts/           BarChart, TrendChart, GaugeBar (lightweight accessible SVG charts)
  features/
    landing/          Public Landing Page (Hero + 10 sections + Request Demo form)
    auth/             LoginScreen (fixed username + demo switcher), Register, Forgot/Reset, OTP/Email Verify, SessionExpiredModal
    onboarding/       6-step onboarding flow (Profile, Org, Verification, Role, Permissions, Preferences)
    dashboard/        Command Center Dashboard (KPIs, Live Map summary, Active Queue, Alerts, Timeline, Stats)
    live-operations/  Live Operations console (full GIS map, live telemetry, simulated video/pose view, flight controls)
    missions/         Mission Management (list, search/filter/sort/pagination, 10-step wizard, approval/cancel, history)
    drones/           Drone Fleet Management (inventory, health, battery/GPS/camera states, maintenance/flight history)
    ai-detection/     AI Surveillance (Whisper/YOLO live results + human verification queue for detections)
    incidents/        Incident Management (NewInput, IncidentQueue, ReviewPanel, EvidenceTimeline, PublicTipForm)
    emergency-response/ Emergency Response coordination (pending requests, team assignment, progress, comms state)
    live-map/         Full-screen GIS Console (layers, geofences, H3 cells, coordinate lookup, clustering)
    evidence/         Evidence Management (media/inputs gallery, provenance, access logs, integrity status, export)
    reports/          Reports & Analytics (scenario reports, field sharing, performance/utilization metrics, CSV/JSON export)
    administration/   Users, Organizations, Roles & Permissions matrix, Audit Logs (full filters), System Settings
    notifications/    Notification Center & Alert Rules
    profile/          User Profile & Preferences
    help/             Operational Runbook, Keyboard Shortcuts & Limitations Reference
  services/
    api/              httpClient (timeout/abort/error normalization), authApi, incidentsApi, inputsApi, analysisApi, dispatchesApi, reportsApi, auditApi, approvalsApi, systemApi
    authentication/   sessionManager (token lifecycle, expiry timer, 401 recovery)
    websocket/        wsManager (subscribe/unsubscribe, ping heartbeat, dedup, targeted event dispatch)
    providers/        devSimulation/ (explicitly labelled dev/simulation providers for backend-pending modules)
  hooks/              useFetch, useWebSocket, useDebounce, usePagination, useTheme, usePermissions, useFocusTrap
  types/              Canonical TS interfaces aligned with backend serializers + domain extensions
  schemas/            Pure form/input validation functions (coordinates, uploads, passwords, mission constraints)
  utilities/          format.ts (UTC timestamps, coords, confidence, durations), csvExport, staleDetection
  constants/          permissions.ts, statusMeta.ts, navigation.ts, demoFixtures.ts
  styles/             tokens.css, themes.css, base.css, components.css, layouts.css
```

---

## 4. Routing, Navigation Shell & Role-Based Access

### 4.1 Route Structure
- **Public (`PublicLayout`):** `/` (Landing Page — gated on Approval Gate #1; redirects or links to `/login`), `/login`, `/register`, `/forgot-password`, `/reset-password`, `/verify-otp`, `/verify-email`
- **Onboarding (`AuthLayout`):** `/onboarding`
- **Operations (`ConsoleLayout` via `ProtectedRoute`):**
  - `/dashboard` — Main Command Center Dashboard (for `field_officer`, defaults to scoped `/reports` or scoped dashboard view)
  - `/live-operations` — Live Operations Console
  - `/missions` — Mission Management (`/missions/new` 10-step wizard, `/missions/:id`)
  - `/fleet` — Drone Fleet Inventory (`/fleet/:id`)
  - `/ai-surveillance` — AI Surveillance & Human Verification
  - `/incidents` — Incident Management (`/incidents/:id`)
  - `/emergency` — Emergency Response Coordination
  - `/map` — Full-Screen Live GIS Map
  - `/evidence` — Evidence Management
  - `/reports` — Reports & Analytics (primary operational hub for `field_officer` shared reports)
  - `/admin/users`, `/admin/organizations`, `/admin/roles`, `/admin/audit-logs`, `/admin/settings`
  - `/notifications`, `/profile`, `/help`

### 4.2 Persistent Collapsible Navigation Shell
All 19 prompt navigation items grouped into 3 collapsible sections, filtered dynamically by server `user.permissions`:
1. **Primary Operations (1–10):** Dashboard, Live Operations, Mission Management, Drone Fleet, AI Surveillance, Incident Management, Emergency Response, Live Map, Evidence Management, Reports & Analytics.
2. **Administration (11–15):** User Management (`user.manage`), Organization Management (`user.manage`), Roles & Permissions (`user.manage` / `audit.view_all`), Audit Logs (`audit.view_limited` | `audit.view_all`), System Settings (`user.manage`).
3. **Account & Support (16–19):** Notifications, User Profile, Help & Support, Logout.

- **Topbar:** Active page breadcrumbs, Backend Health/Environment pill (`DEMO ENVIRONMENT`), WebSocket status (`Live` / `Reconnecting` / `Offline`), Stale-telemetry indicator, Theme switcher (Light/Dark), Unread critical alert counter, User badge (`display_name` + `role`).
- **Mobile (< 900px):** Collapsible drawer sidebar + persistent critical alert banner pinned above main content so urgent incidents/connection drops are never hidden.

---

## 5. Module Specifications & Backend Honesty Rules

Every module follows a strict **three-tier data honesty rule**:
1. **Live Backend Data:** Bound directly to existing `/api/v1/*` endpoints.
2. **Explicit Software Simulation:** Marked with persistent `SIMULATED` badges/banners (`drone-flight-engine-v1`, `cell_tower` simulator, `fixture-gazetteer`).
3. **Backend / Hardware Integration Pending:** Uses clean service abstractions with explicit **"Backend Integration Pending"** or **"Hardware Unavailable"** banners—never inventing fake hardware status, fake video streams, or fake authentication tokens.

Key improvements over existing UI:
- **Login (`LoginScreen`):** Replace 3-item `<select>` with standard username text input + quick-fill demo account chips (showing `operator`, `field_officer`, `supervisor`, `admin` only when `/features` returns `demo_mode: true`, with zero password hints).
- **Dashboard & Incidents:** Fix `FE-07` so `field_officer` can submit field reports (`input.submit_report`) while remaining strictly scoped to shared incidents/reports; add `POST /inputs/public-tips` form; add search, status/scenario/location filters, sorting, and pagination to Incident Queue; reset local form states on incident change (`FE-09`).
- **Live Operations & Dispatch:** Fix `FE-08` by allowing custom target coordinate selection on map or input, reusing `Idempotency-Key` across retries of the same dispatch confirmation, rendering all historical dispatches (not just `[0]`), adding stale-telemetry age counters (`> 10s`), and syncing 2D MapLibre + `Flight3D` canvas with dark-mode color support.
- **Reports & Audit:** Display full crime-scene perimeter GeoJSON inspection, interactive field-officer share controls, all findings/limitations/evidence links, and full cross-incident audit explorer under `/admin/audit-logs` with server-side filters + CSV/JSON export.

---

## 6. Operational Safety States, Accessibility & Performance

- **14 Dedicated Exceptional State Handlers (Prompt §13):** UI explicitly renders actionable recovery banners/states for drone connection failure, low battery (simulation/hardware threshold), GPS signal loss, mission rejection/cancellation, flight authorization failure (`403`/`409`), emergency landing (`cancelDispatch`), AI false-positive/needs-review triage, network disconnection (`NETWORK_ERROR`), video streaming failure (`SOURCE_UNAVAILABLE`), unauthorized access (`401`/`403`), evidence upload failure (`413`/`422`), stale telemetry, and backend outage (`503`).
- **WCAG 2.2 AA:** Semantic landmarks (`<header>`, `<nav>`, `<main>`, `<aside>`), keyboard-accessible map/table row actions, focus-trapped modals with `Escape` close & return-focus, `aria-live="polite"` / `role="alert"` announcements, contrast ratio >= 4.5:1.
- **Performance & Code Splitting:** Replace single `1.21 MB` eager bundle with `React.lazy` + `Suspense` route splitting (isolating `maplibre-gl` + `h3-js` + `Flight3D` + chart views), and replace `FE-03`'s blanket `refreshKey++` WS refetch with event-type-targeted cache invalidation (e.g., `drone.telemetry_updated` updates only telemetry/dispatch slices instead of refetching incidents, audit, and reports).
