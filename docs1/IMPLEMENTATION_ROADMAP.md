# CipherCop 2026 — Phased Implementation Roadmap (`IMPLEMENTATION_ROADMAP.md`)

This roadmap executes the transformation systematically across Phases 0–10 without breaking existing P0/P1 backend or frontend functionality.

---

## Git Protection & Execution Discipline

- **Protected User Work:** `README.md` currently has uncommitted edits (`M README.md`). It will remain untouched unless explicitly requested.
- **Branching Strategy:** After Phase 0 approval and before Phase 1 edits, create a dedicated feature branch (e.g., `git checkout -b feat/enterprise-console-redesign`) from `master`, keeping `M README.md` safe or creating a clean stash/checkpoint only with user confirmation.
- **Commit Cadence:** Small, logically grouped commits per completed phase after running `tsc --noEmit`, `vitest run`, and applicable backend checks. No force-push, no destructive resets.

---

## Phase Breakdown (Phases 0–10)

### Phase 0 — Complete Project Audit & Approval Gate *(Current Phase — Complete upon review)*
- **Goals:** Inspect entire codebase, verify baseline tests, identify technical debt and security risks, map backend contracts, produce 7 planning documents.
- **Deliverables:** `PROJECT_AUDIT.md`, `FRONTEND_REDESIGN_PLAN.md`, `BACKEND_INTEGRATION_MAP.md`, `FEATURE_COMPLETION_MATRIX.md`, `IMPLEMENTATION_ROADMAP.md`, `TESTING_STRATEGY.md`, `KNOWN_LIMITATIONS.md`.
- **Complexity:** Low–Medium (Read-only inspection + documentation).
- **Exit Criteria:** User reviews findings and approves decisions in **Section 2 (Approval Gate)** below.

### Phase 1 — Architecture, Design System & Application Shell
- **Goals:** Establish centralized design tokens (light + dark mode), reusable component library (23 primitives), route structure (`ProtectedRoute`, `RoleRoute`, `ErrorBoundary`), `ToastProvider`, `ThemeProvider`, `ConsoleLayout` with collapsible 19-item sidebar, breadcrumbs, topbar health/WS/stale/theme controls, and responsive mobile drawer.
- **Files:** `frontend/src/styles/*`, `frontend/src/constants/*`, `frontend/src/types/*`, `frontend/src/components/*`, `frontend/src/app/{providers,router,layouts,configuration}/*`, plus `SpaFiles` fallback in `backend/app/main.py` (if approved).
- **Dependencies:** Approval Gate #2, #3, #4.
- **Complexity:** Medium–High.
- **Exit Criteria:** Theme switching works, all 19 nav routes resolve cleanly with RBAC visibility, mobile drawer & critical alert bar verified, zero TypeScript errors.

### Phase 2 — Landing Page, Authentication & Onboarding
- **Goals:** Implement public landing page (Header + Hero with realistic imagery + 10 operational sections + Demo Request form, if approved); upgrade `LoginScreen` (standard username input + optional demo-mode chips, fixing `admin` login `SEC-07`); add password recovery/registration/OTP/email-verify UI workflows (clearly marked backend-pending); implement `AuthContext` session-expiry countdown & 401 session-expired recovery modal (`SEC-02`); implement 6-step Onboarding workflow with verification gate.
- **Files:** `frontend/src/features/landing/*`, `frontend/src/features/auth/*`, `frontend/src/features/onboarding/*`, `frontend/src/services/authentication/*`, `frontend/src/schemas/auth.ts`.
- **Dependencies:** Phase 1, Approval Gate #1, #2.
- **Complexity:** Medium–High.
- **Exit Criteria:** Login/logout/session-recovery verified against live backend; auth self-service & onboarding forms validate strictly and honestly report backend-pending boundaries.

### Phase 3 — Main Command Center Dashboard
- **Goals:** Build operational Command Center Dashboard displaying honest backend-driven KPIs (total/active/pending incidents, active dispatches, critical density alerts, plus explicit simulation/unavailable states for fleet metrics lacking backend inventory), Live Map preview, Active Incident/Mission list, Recent Reports, Emergency/Stale Alerts, Operational Timeline, and SVG operational charts with date filters, refresh controls, skeletons, empty states, and data-freshness timestamps.
- **Files:** `frontend/src/features/dashboard/*`, `frontend/src/components/charts/*`, `frontend/src/services/api/*`.
- **Dependencies:** Phase 1–2.
- **Complexity:** Medium.
- **Exit Criteria:** Dashboard renders real backend metrics for `operator`/`supervisor`/`admin` and appropriately scoped view for `field_officer`, with zero fabricated KPIs.

### Phase 4 — Core Operational Modules (Incidents, Missions, Drone Fleet, Emergency Response)
- **Goals:**
  - **Incident Management:** Search, multi-filter (`status`, `scenario`, `location_status`), sorting, pagination, direct `POST /incidents`, `PATCH /incidents/{id}`, `POST /inputs/public-tips`, `field_officer` `input.submit_report` fix (`FE-07`), form-reset fix (`FE-09`).
  - **Mission Management:** List/filter/sort/pagination backed by Incidents + Dispatches, 10-step Mission Creation & Dispatch Wizard (with validation, target coordinates, sticky `Idempotency-Key` `FE-08`, approval/cancel lifecycle).
  - **Drone Fleet:** Software-simulated UAS unit detail (telemetry health, flight history, kinematics limits) + explicitly labelled `Hardware / Backend Integration Pending` fleet inventory view.
  - **Emergency Response:** Critical incident triage queue + clearly labelled `Backend Integration Pending` responder dispatch/comms status.
- **Dependencies:** Phase 3.
- **Complexity:** High.
- **Exit Criteria:** Full CRUD/workflow tested for Incidents & Dispatches; explicit simulation/pending states where hardware/backend APIs do not exist.

### Phase 5 — Advanced Operational Modules (Live Operations, Live Map, AI Surveillance, Evidence)
- **Goals:**
  - **Live Operations:** Full-width interactive MapLibre GIS + `Flight3D` 3D track viewer (dark-mode aware) + live telemetry telemetry cards + stale-telemetry detection + simulated camera status + safety-interlocked abort/cancel controls.
  - **Live Map (`/map`):** Layer toggles (incidents, cameras, H3 density hexes, drone path, crime-scene perimeters), coordinate lookup, marker clustering, coordinate readout, last-updated timestamps.
  - **AI Surveillance (`/ai-surveillance`):** Whisper transcription & extraction confidence review, YOLOv8n CCTV/aerial density comparison, human-verification queue (`verified` / `false_positive` / `rejected` / `pending_review`), zero biometric identification.
  - **Evidence Management (`/evidence`):** Provenance-rich repository of `Input`, `Observation`, and `Report` artifacts (preserving `storage_ref` privacy), upload validation, explicit backend-pending controls for media download & cryptographic integrity verification.
- **Dependencies:** Phase 4.
- **Complexity:** High.
- **Exit Criteria:** MapLibre + `Flight3D` lazy-loaded; real Whisper/YOLO outputs and simulation tags clearly separated; no fake video feeds.

### Phase 6 — Analytics & Administration
- **Goals:**
  - **Reports & Analytics:** Full scenario report viewer (findings, density comparisons, crime-scene perimeters, limitations, advisory responses), officer selector for sharing (`field_officer`), cross-incident metrics derived from real API data, CSV/JSON report export.
  - **Administration:** Global Audit Logs console (`/admin/audit-logs`) powered by `GET /audit-events` with actor/action/result/date filters and export; Roles & Permissions interactive matrix reflecting server RBAC; User Management, Organization Management, and System Settings views (real API if backend extension approved, otherwise explicitly labelled `Backend Integration Pending`).
  - **Utility Views:** Notifications center, User Profile, Help & Limitations guide.
- **Dependencies:** Phase 5.
- **Complexity:** Medium–High.
- **Exit Criteria:** Audit log filtering/export verified; field-officer report scoping verified; P2 approval panel strictly hidden/disabled unless `FACE_MATCH_ENABLED=true`.

### Phase 7 — Backend Integration Hardening & Real-Time Optimization
- **Goals:** Complete centralized `httpClient` (timeouts, `AbortController`, idempotent GET-only retry), fix `FE-03` WS refetch storm with event-targeted cache updates + `30s` ping heartbeat + reconnect REST resync, apply approved surgical backend fixes (`SEC-01`, `SEC-03`, `SEC-05`, `SEC-06`, `FE-02`), and wire all 14 operational safety/exceptional UI states.
- **Dependencies:** Phases 1–6, Approval Gate #3.
- **Complexity:** Medium.
- **Exit Criteria:** Zero duplicate/storm API requests during simulated flights; all 14 safety/error states verified.

### Phase 8 — Functional Validation & Automated Testing
- **Goals:** Expand Vitest unit & integration suites across all new modules, validators, RBAC helpers, and API/WS clients; run full backend `pytest` suite (`scripts/test.ps1` outside sandbox); run `scripts/run_demo.py --failure-demo`; conduct interactive browser testing across all routes, roles, forms, tables, and modals using the live local server.
- **Dependencies:** Phase 7.
- **Complexity:** Medium–High.
- **Exit Criteria:** 100% of unit, integration, backend, and browser E2E checks pass with screenshots captured.

### Phase 9 — Security, Accessibility & Performance Review
- **Goals:** Run `npm audit`, verify no exposed tokens/secrets/`storage_ref`s, verify WCAG 2.2 AA (keyboard nav, focus traps, contrast in light & dark mode, semantic landmarks), inspect Vite chunk splitting & bundle sizes, verify responsive layouts at `1440×900`, `1280×800`, `768×1024`, and `390×844`.
- **Dependencies:** Phase 8.
- **Complexity:** Medium.
- **Exit Criteria:** Zero critical console/network/security/accessibility/layout defects.

### Phase 10 — Final Production Readiness Review & Deliverables
- **Goals:** Verify Definition of Done (§21), run final clean validation pass, update documentation (`COVERAGE.md`, `DEMO_CONFIG.md` if needed), and generate all 9 final deliverables (`FINAL_IMPLEMENTATION_REPORT.md`, `UPDATED_PROJECT_ARCHITECTURE.md`, `API_INTEGRATION_STATUS.md`, `FEATURE_COMPLETION_MATRIX.md`, `TEST_EXECUTION_REPORT.md`, `SECURITY_REVIEW.md`, `PERFORMANCE_REVIEW.md`, `DEPLOYMENT_GUIDE.md`, `KNOWN_LIMITATIONS.md`).
- **Dependencies:** Phase 9.
- **Complexity:** Low–Medium.

---

## 2. Approval Gate — Required Decisions Before Phase 1

Please review and confirm your preference on these 6 architectural decisions before implementation begins:

1. **Public Landing Page Scope vs. Existing PRD:**
   - *Conflict:* `docs/requirements.md` §10 and `docs/implementation-plan.md` §11 state *"No public-facing application is required by this PRD / Do not build a public-facing app"*, whereas Master Prompt §4.3 specifies a full 10-section public Landing Page at `/`.
   - *Options:* **(A — Recommended)** Build the public Landing Page at `/` (matching Master Prompt §4.3) with direct Sign-In CTA into the Operations Console; OR **(B)** Keep `/` as the Sign-In / Operations entry only.

2. **Backend Scope (Frontend-Only vs. Full-Stack Additions):**
   - *Conflict:* Master Prompt §11 states *"Do not change existing backend contracts without explicit approval"*, while several §8 modules (Drone Fleet CRUD, Missions, Emergency Response, Evidence streaming, Auth self-service, User Admin CRUD) have no backend endpoints.
   - *Options:* **(A — Recommended)** Keep existing backend contracts intact, implement full frontend modules wired to all 33 real endpoints, and isolate backend-pending modules behind explicit `devSimulation` / `Backend Integration Pending` providers; OR **(B)** Approve adding specific new backend REST endpoints and Alembic schema migrations (e.g., `GET /inputs/video-feeds`, User Admin CRUD, Drone/Mission/Emergency/Evidence tables).

3. **Surgical Backend Security & SPA Fixes (`FE-02`, `SEC-01`, `SEC-03`, `SEC-05`, `SEC-06`):**
   - Approve applying the 5 non-breaking backend fixes identified in `PROJECT_AUDIT.md` (`SpaFiles` client-route fallback, `_DUMMY_HASH` PBKDF2 iteration parity, `incident_audit` `audit.view_limited` scoping, HTTP security headers middleware, and short-lived WS ticket endpoint).

4. **Frontend Dependencies:**
   - *Options:* **(A — Recommended)** Install `react-router-dom` (standard routing) and `lucide-react` (clean enterprise iconography) with zero heavy UI framework bloat; OR **(B)** Zero new npm dependencies (custom History/Hash router + expanded inline SVG `Icon.tsx`).

5. **RBAC Role Set:**
   - *Conflict:* Existing backend enforces 4 roles (`operator`, `field_officer`, `supervisor`, `admin`); Master Prompt §5 lists 5 roles (`Super Administrator`, `Police / Law Enforcement Officer`, `Emergency Response Team`, `Drone Operator`, `Control Room Officer`).
   - *Options:* **(A — Recommended)** Preserve the backend's 4 canonical roles and map them cleanly to enterprise display labels + permission matrix in the UI; OR **(B)** Approve a backend DB migration expanding `users.role` CHECK constraints and `ROLE_PERMISSIONS`.

6. **Uncommitted `README.md` & Git Branch:**
   - Confirm keeping your uncommitted `README.md` edits intact and creating a new working branch (`feat/enterprise-console-redesign`) from `master` before Phase 1 starts.
