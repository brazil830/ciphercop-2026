# CipherCop 2026 — Testing & Verification Strategy (`TESTING_STRATEGY.md`)

**Existing Test Frameworks:**
- **Backend:** `pytest 9.2.0` + `pytest-asyncio 1.5.0` + FastAPI `TestClient` (`httpx 0.28.1`) — `backend/tests/` (16 files, **217 tests collected**).
- **Frontend:** `vitest 2.1.9` + `jsdom 25.0.1` + `@testing-library/react 16.3.3` + `@testing-library/user-event 14.6.13` — `frontend/src/**/*.test.*` (6 files, **29/29 tests passing**).

---

## 1. Phase 0 Observed Baseline & Environment Constraints

1. **Frontend Verification (Verified in Session):**
   - `npx tsc --noEmit` passed with 0 errors.
   - `npx vitest run` passed `29/29` tests across 6 test files (`4.73s`).
   - Known `jsdom` warning: `Flight3D.test.tsx` logs `HTMLCanvasElement.prototype.getContext` not implemented; will be cleanly stubbed in `frontend/src/test-setup.ts`.
2. **Backend Verification Constraint in Windows Sandbox:**
   - Pure unit tests (`test_rbac`, `test_log_redaction`, `test_policy_face_match`, `test_flight_*`, `test_camera_*`, `test_load_audio`) passed `16/16` in `0.78s`.
   - Any test invoking Starlette/FastAPI `TestClient` blocks in the sandbox because `anyio`/`TestClient` creates loopback `socket.socketpair()` sockets restricted by the sandbox.
   - **Execution Plan:** Full backend `pytest` runs (`.\scripts\test.ps1` and `scripts\run_demo.py --failure-demo`) must execute unsandboxed (with user approval when running verification phases).

---

## 2. Multi-Layer Testing Pyramid

### Layer 1 — Unit Tests (`Vitest` & `pytest`)
- **Design System & Utilities:** Theme token switching, `format.ts` (UTC timestamps, coordinates, confidence, stale-age calculation), CSV export sanitization (formula-injection escaping).
- **Validation Schemas (`frontend/src/schemas/`):** Login/register/reset-password validation, coordinate bounds (`[-90, 90]`, `[-180, 180]`), audio file extension & size limits, mission parameter boundaries.
- **RBAC & Security Helpers:** `permissionsForRole`, route guards, `can()`, `navForRole`, denying unverified users from operational routes, `ApiError` error normalization.
- **Map & 3D Helpers:** `buildMapData` (`[lon, lat]` GeoJSON order, never pinning `unresolved`/`ambiguous` incidents, H3 hex generation, route/perimeter polygons), `Flight3D` projection & filtering.
- **Reusable Components:** `DataTable` (sorting/filtering/pagination/empty), `Modal`/`ConfirmDialog` (Escape & focus behavior), `StatusBadge`, `SimulatedBadge`, `ToastContainer`.

### Layer 2 — Integration Tests (`Vitest` + Mocked API/WS & `pytest`)
- **HTTP Client (`api/client.test.ts`):** Request timeout (`AbortController`), bearer token injection, 401 auto-logout + session-expired state, idempotent GET retries vs. non-retried POST mutations, sticky `Idempotency-Key` reuse on dispatch retry.
- **WebSocket (`useWebSocket.test.tsx`):** Token auth, event deduplication, exponential backoff reconnect, `ping` heartbeat, targeted cache invalidation (verifying telemetry ticks do not trigger full incident/audit reloads), and `onReconnect` REST resync.
- **Module Workflows (Loading / Empty / Error / Success / Permission Denied):**
  - Auth flows (`LoginScreen` including `admin`, `Register`, `ForgotPassword`, `Onboarding`)
  - `Dashboard`, `IncidentQueue` (search/filter/sort/pagination), `ReviewPanel` (state reset on incident change `FE-09`, ambiguous candidate pick, manual transcript re-run)
  - `DispatchPanel` (custom target coords, confirmation modal, cancel mission, simulated banner)
  - `DensityPanel`, `ReportPanel` (crime-scene perimeter banner, field-officer sharing), `AuditPanel` & Global Audit Log
  - Explicit `Backend Integration Pending` / `Hardware Unavailable` states for Fleet, Emergency Response, Evidence, and non-crime-scene AI detection.
- **Backend Security Tests (`pytest`):** Verify any approved backend fixes (`SEC-05` dummy-hash timing parity / constant-time behavior, `SEC-06` `incident_audit` `audit.view_limited` enforcement, `SEC-03` HTTP security headers, `FE-02` `SpaFiles` fallback returning `index.html` on `/dashboard` while keeping `/api/v1/unknown` as JSON `404`).

### Layer 3 — End-to-End Scenario & Workflow Tests
- **Backend E2E (`pytest`):** Existing `test_e2e_scenarios.py` and `test_real_paths.py` (Whisper + YOLOv8n + 3D flight engine + camera rendering + reports) + `scripts/run_demo.py --failure-demo` against live local Uvicorn `:8000`.
- **Interactive Browser Verification (Antigravity `browser` Subagent):**
  With local backend (`:8000`) and frontend (`:5173` or `:8000`) running outside the sandbox, execute real browser walkthroughs covering:
  1. Landing Page navigation & responsive layout -> Login as `operator`, `supervisor`, `field_officer`, `admin`.
  2. Incident intake (audio upload / manual transcript) -> Location ambiguity resolution -> Scenario classification -> Simulated Drone Dispatch confirmation -> Live telemetry + `Flight3D` + MapLibre updates -> Report generation & sharing -> Audit trail inspection -> Logout.
  3. Negative/Safety Flows: `field_officer` restricted to shared reports & report submission (no dispatch/map/audit), `admin` denied dispatch, invalid login, backend outage error banner, light/dark theme toggle.
  4. Responsive Viewport Matrix & Screenshots: Desktop (`1440×900`), Laptop (`1280×800`), Tablet (`768×1024`), Mobile (`390×844`) — capturing visual screenshots to inspect layout alignment, broken images/assets, console errors, and failed network requests.
  5. *(Fallback rule: If browser automation cannot connect to the local server in a sandboxed context, report the exact limitation explicitly and never claim unverified browser checks.)*

---

## 3. Security, Accessibility & Performance Verification Checklist
- **Security:** `npm audit`, inspect built JS & browser DevTools network/storage for secret/credential/`storage_ref` leaks, verify no `role` escalation from client payloads, verify CSP/security headers, verify XSS-safe rendering (no `dangerouslySetInnerHTML`).
- **Accessibility (WCAG 2.2 AA):** Full keyboard tab traversal across sidebar, tables, map controls, modals (`Escape`/focus trap); `<label>`/`aria-label` on all inputs; `role="alert"` / `aria-live="polite"` for errors and toasts; contrast verification in Light & Dark modes.
- **Performance:** Verify `vite build` produces code-split chunks (main shell separated from `maplibre-gl`, charts, and secondary routes) with no excessive bundle bloat or redundant WS-triggered network cascades.

---

## 4. Definition of Done Gate (Per Feature & Whole App)
Every redesigned feature passes all 10 criteria before Phase 10 completion:
1. UI implemented (Light & Dark modes)
2. Working navigation & protected routing
3. Form/input validation works
4. Service integration wired to real backend APIs (or explicitly labelled `Simulation` / `Backend Integration Pending`)
5. RBAC permissions enforced on UI and verified on backend
6. Loading skeleton state works
7. Normalized error state + retry works
8. Empty state works
9. Responsive layout verified across desktop/tablet/mobile
10. Unit, integration, and browser tests pass with zero console/runtime errors
