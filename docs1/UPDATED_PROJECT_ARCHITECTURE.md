# CipherCop 2026 — Updated Project Architecture (`UPDATED_PROJECT_ARCHITECTURE.md`)

**Date:** 2026-11-20  
**Architecture Pattern:** Modular Full-Stack Monolith (FastAPI `/api/v1` Backend + Feature-Modular React 18 TypeScript SPA)

---

## 1. High-Level System Architecture

```mermaid
flowchart TD
    subgraph Client["Frontend SPA (React 18 + TypeScript + Vite 5)"]
        Router["AppRouter (React.lazy Code-Split Routes)"]
        Providers["AppProviders (Theme, Toast, Auth, Realtime WS, ErrorBoundary)"]
        Shell["ConsoleLayout (19-Item Collapsible Sidebar + Topbar + ConnectivityBanner)"]
        Modules["Feature Modules (Dashboard, Missions, Fleet, Live Ops, Map, AI, Incidents, Emergency, Evidence, Reports, Admin)"]
        HttpClient["Centralized HTTP Client (AbortController Timeout, GET Retry, Error Classifier)"]
        WSClient["useWebSocket Hook (Single-Use Ticket Auth, 30s Ping, Dedup, Targeted Refresh)"]
    end

    subgraph Server["FastAPI Backend (/api/v1 Modular Monolith)"]
        MW["SecurityHeadersMiddleware + RequestIdMiddleware + CORSMiddleware + RateLimiter"]
        Auth["Auth & RBAC Engine (PBKDF2 240k, HS256 JWT, RevokedToken, WsTicketStore)"]
        REST["33 Active REST Endpoints + 4 P2-Gated Endpoints"]
        WSHub["WebSocket Hub (/api/v1/ws + In-Memory EventBus)"]
        Pipeline["Worker Runner (4-Thread Pool / Inline Sync Mode)"]
        ML["Local ML & Simulation Adapters (Whisper base.pt, YOLOv8n yolov8n.pt, 3D Flight Engine, FixtureGeocoder)"]
        DB[("SQLite / PostgreSQL + PostGIS (14 SQLAlchemy ORM Models, Immutable AuditEvent)")]
    end

    Router --> Providers --> Shell --> Modules
    Modules --> HttpClient --> MW
    Providers --> WSClient --> WSHub
    MW --> Auth --> REST
    REST --> Pipeline --> ML
    REST --> DB
    Pipeline --> DB
    Pipeline --> WSHub
```

---

## 2. Frontend Directory Architecture (`frontend/src/`)

```text
frontend/src/
├── api/
│   ├── client.ts                # Fetch wrapper: Bearer auth, AbortController timeout, GET-only retries, ApiError
│   ├── client.test.ts           # 9 unit/integration tests for HTTP error parsing, retries, timeouts, and endpoints
│   └── endpoints.ts             # Complete typed API contract for all 33 active + 4 P2-gated backend endpoints
├── app/
│   ├── App.tsx                  # Root application entrypoint with BrowserRouter auto-detection & navForRole helper
│   ├── AuthContext.tsx          # Session persistence, token expiry countdown, 401 auto-logout, verification state
│   ├── LoginScreen.tsx          # Enterprise sign-in with arbitrary username input, demo role chips, and password toggle
│   ├── styles.css               # Master CSS aggregator importing modular design-system stylesheets
│   ├── layouts/
│   │   ├── PublicLayout.tsx     # Public header, mobile menu, skip-link (#public-main), and institutional footer
│   │   └── ConsoleLayout.tsx    # Protected shell: Sidebar, Topbar, ConnectivityBanner, skip-link (#main-content), ToastContainer
│   ├── providers/
│   │   ├── AppProviders.tsx     # Composite provider tree
│   │   ├── ErrorBoundary.tsx    # Top-level runtime exception boundary with recovery action
│   │   ├── RealtimeProvider.tsx # WebSocket ticket exchange, event subscription bus, and live NotificationItem store
│   │   ├── ThemeProvider.tsx    # Light/Dark mode persistence and document[data-theme] synchronization
│   │   └── ToastProvider.tsx    # Accessible toast notification queue
│   └── router/
│       ├── AppRouter.tsx        # Lazy-loaded route table across 24 public, auth, onboarding, console, and admin routes
│       ├── ModuleScaffold.tsx   # 404 NotFoundView and reusable scaffold view
│       └── ProtectedRoute.tsx   # Authentication guard + RoleRoute (403 Access Restricted & scoped-role enforcement)
├── components/
│   ├── Common.tsx               # Shared operational badges (StatusBadge, SimulatedBadge, AvailabilityBadge, Panel)
│   ├── charts/                  # MetricBar.tsx, DonutChart.tsx (SVG), BarChart.tsx
│   ├── common/                  # Button.tsx, Badge.tsx, Card.tsx, EmptyState.tsx, Skeleton.tsx, Tabs.tsx
│   ├── data-display/            # DataTable.tsx (aria-sort + keyboard row selection), Pagination.tsx, Timeline.tsx
│   ├── feedback/                # ErrorBanner.tsx, Modal.tsx (Tab focus trap), ConfirmDialog.tsx, DropdownMenu.tsx, NotificationPanel.tsx, ToastContainer.tsx
│   ├── forms/                   # FormField.tsx, SearchBar.tsx, FilterBar.tsx
│   ├── maps/                    # Re-exported MapView & mapData helpers
│   └── navigation/              # Breadcrumbs.tsx, PageHeader.tsx, Sidebar.tsx, Topbar.tsx
├── constants/
│   ├── navigation.ts            # 18 route items (+ Logout = 19) across Operations, Administration, Account & Support
│   ├── permissions.ts           # Canonical 18 server permissions, 4 roles, ROLE_CAPABILITY_MATRIX, RBAC helpers
│   └── statusMeta.ts            # Status tone and label mappings
├── features/
│   ├── account/                 # NotificationsPage.tsx, ProfilePage.tsx, HelpSupportPage.tsx
│   ├── administration/          # AuditLogsPage.tsx, RolesPermissionsPage.tsx, UserManagementPage.tsx, OrganizationManagementPage.tsx, SystemSettingsPage.tsx
│   ├── ai-surveillance/         # AiSurveillancePage.tsx
│   ├── analytics/               # ReportsAnalyticsPage.tsx, exportUtils.ts (RFC-4180 + formula-safe CSV/JSON export)
│   ├── approvals/               # ApprovalPanel.tsx (P2 gate awareness)
│   ├── audit/                   # AuditPanel.tsx (incident-scoped audit viewer)
│   ├── auth/                    # RegisterPage.tsx, ForgotPasswordPage.tsx, ResetPasswordPage.tsx, OtpVerificationPage.tsx, EmailVerificationPage.tsx
│   ├── dashboard/               # DashboardPage.tsx, dashboardMetrics.ts
│   ├── density/                 # DensityPanel.tsx
│   ├── drone/                   # DispatchPanel.tsx, Flight3D.tsx (dark-mode aware 3D canvas), TelemetryView.tsx
│   ├── drones/                  # DroneFleetPage.tsx
│   ├── emergency-response/      # EmergencyResponsePage.tsx
│   ├── evidence/                # EvidenceManagementPage.tsx
│   ├── incidents/               # ControlRoomWorkspace.tsx, IncidentQueue.tsx, NewInput.tsx, ReviewPanel.tsx, EvidenceTimeline.tsx
│   ├── landing/                 # LandingPage.tsx
│   ├── live-operations/         # LiveOperationsPage.tsx
│   ├── map/                     # MapView.tsx (MapLibre GL + H3), LiveMapPage.tsx, mapData.ts
│   ├── missions/                # MissionsPage.tsx, MissionWizard.tsx, missionUtils.ts
│   ├── onboarding/              # OnboardingPage.tsx
│   └── reports/                 # ReportPanel.tsx
├── hooks/
│   ├── useFetch.ts              # Cancellation-safe async data hook
│   └── useWebSocket.ts          # Single-use ticket auth, 500-event LRU dedup, 30s ping heartbeat, backoff reconnect
├── schemas/
│   └── auth.ts                  # Form validators for login, registration, password reset, OTP, demo request, onboarding
├── services/
│   ├── api/                     # index.ts, errorClassifier.ts (13 backend codes + HTTP status recovery instructions)
│   └── authentication/          # authService.ts (explicit backend-pending adapters), preferences.ts
├── styles/
│   ├── tokens.css               # Spacing, typography, radius, z-index, and layout tokens
│   ├── themes.css               # WCAG 2.2 AA calibrated Light & Dark semantic color palettes
│   ├── base.css                 # Reset, tabular numerals, focus rings, skip-link, prefers-reduced-motion
│   ├── components.css           # Reusable component styles
│   ├── layouts.css              # Shell, collapsible sidebar, topbar, 3-pane control room, responsive media queries
│   ├── public.css               # Public landing page & auth self-service layouts
│   ├── dashboard.css            # Command center KPI, map/alert, table, and chart grids
│   └── operations.css           # Wizard steppers, priority queues, GIS layer controls, telemetry grids
├── types/
│   └── index.ts                 # Canonical TypeScript interfaces mirroring backend serializers
└── utils/
    └── format.ts                # Timestamp, coordinate, confidence, and pin-eligibility formatters
```

---

## 3. Backend Modular Monolith Architecture (`backend/app/`)

- **Entrypoint & Static Hosting ([`backend/app/main.py`](file:///c:/Users/manik/Downloads/CipherCop_2026/backend/app/main.py)):**
  - Mounts `/api/v1` router (`health`, `auth`, `incidents`, `inputs`, `dispatches`, `audit`, `reports`, `analysis`, `websocket`, plus conditional `approvals` when `FACE_MATCH_ENABLED=true`).
  - Serves `frontend/dist` via `SpaFiles` with cross-platform path normalization (`\` -> `/`) so deep client routes (`/dashboard`, `/missions`, `/admin/audit-logs`) return `index.html` while `/api/*` and missing static assets return `404`.
- **Security & Middleware ([`backend/app/core/`](file:///c:/Users/manik/Downloads/CipherCop_2026/backend/app/core/auth.py)):**
  - `auth.py`: PBKDF2-HMAC-SHA256 (`240,000` iterations for both real accounts and `_dummy_hash()`), HS256 JWT verification, live DB role lookup per request, `RevokedToken` table check, and thread-safe 30s single-use `WsTicketStore`.
  - `permissions.py`: Deny-by-default RBAC for `operator`, `field_officer`, `supervisor`, and `admin` across 18 granular permissions plus `can_view_incident` / `can_view_report` row-level scoping.
  - `middleware.py`: `SecurityHeadersMiddleware`, `RequestIdMiddleware`, and `SlidingWindowLimiter`.
- **Domain Services & Local ML Adapters ([`backend/app/services/`](file:///c:/Users/manik/Downloads/CipherCop_2026/backend/app/services/pipeline.py), [`backend/app/infrastructure/model_adapters/`](file:///c:/Users/manik/Downloads/CipherCop_2026/backend/app/infrastructure/model_adapters/density.py)):**
  - `WhisperAdapter`: Real local OpenAI Whisper `base` (`models/base.pt`) speech-to-text with `imageio-ffmpeg` resampling.
  - `YoloAdapter`: Real local Ultralytics YOLOv8n (`models/yolov8n.pt`, COCO class `0` person detection) with workspace-isolated `YOLO_CONFIG_DIR`.
  - `drone/flight.py`, `simulator.py`, `camera.py`: Deterministic 3D point-mass flight kinematics (`drone-flight-engine-v1`) and homography camera frame renderer over `media/samples/vtest.avi`.
