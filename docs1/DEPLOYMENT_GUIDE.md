# CipherCop 2026 — Deployment & Operations Guide (`DEPLOYMENT_GUIDE.md`)

**Date:** 2026-11-20  
**Target Stack:** Python `3.12+` (FastAPI / Uvicorn) + Node.js `20+` (React 18 / Vite 5) + Local ML Weights (Whisper `base.pt` + YOLOv8n `yolov8n.pt`)

---

## 1. Prerequisites & Directory Layout

- **Python:** `3.12+` with virtual environment at `backend/.venv`
- **Node.js & npm:** Node `20+`, npm `10+`
- **Local ML Weights (`models/`):**
  - `models/base.pt` (`145.3 MB` — OpenAI Whisper `base`)
  - `models/yolov8n.pt` (`6.5 MB` — Ultralytics YOLOv8n COCO)
  - *(Fetch or verify weights via `backend\.venv\Scripts\python.exe scripts\fetch_models.py`)*
- **Sample Media (`media/samples/`):**
  - `crowd_report.wav`, `protest_report.wav`, `crime_scene_report.wav`, `ambiguous_location.wav`, `noise.wav`, `vtest.avi`, `bus.jpg`, `zidane.jpg`

---

## 2. Environment Configuration (`.env`)

Copy `.env.example` to `.env` (or generate via `.\scripts\dev.ps1`) and configure:

| Variable | Default / Example | Required | Description |
|---|---|---|---|
| `SECRET_KEY` | `<32+ byte random base64>` | **Yes** | HS256 JWT signing secret (must be strong in production) |
| `DATABASE_URL` | `sqlite:///./data/ciphercop.db` | **Yes** | SQLite path (or PostgreSQL `postgresql+psycopg://...`) |
| `DEMO_MODE` | `true` (dev) / `false` (prod) | **Yes** | Seeds demo accounts on startup when `true` |
| `DEMO_OPERATOR_PASSWORD` | `<generated>` | If `DEMO_MODE=true` | Password for `operator` demo user |
| `DEMO_FIELD_OFFICER_PASSWORD` | `<generated>` | If `DEMO_MODE=true` | Password for `field_officer` demo user |
| `DEMO_SUPERVISOR_PASSWORD` | `<generated>` | If `DEMO_MODE=true` | Password for `supervisor` demo user |
| `DEMO_ADMIN_PASSWORD` | `<generated>` | If `DEMO_MODE=true` | Password for `admin` demo user |
| `CORS_ORIGINS` | `http://localhost:5173` | **Yes** | Comma-separated allowed origins |
| `FACE_MATCH_ENABLED` | `false` | **Yes** | Keep `false` unless P2 governance prerequisites are met |
| `SPEECH_BACKEND` | `whisper` | No | `whisper` (real STT) or `mock` (test harness only) |
| `DENSITY_BACKEND` | `yolo` | No | `yolo` (real YOLOv8n) or `fixture` (test harness only) |
| `ALLOWED_STREAM_HOSTS` | `localhost` | No | Comma-separated allowlist for RTSP/RTMP stream hosts |
| `MAX_UPLOAD_MB` | `25` | No | Maximum audio upload payload size |

Frontend optional build variable (`frontend/.env`):
- `VITE_TILE_URL`: Optional raster tile template (e.g., `https://tile.openstreetmap.org/{z}/{x}/{y}.png`). When unset, `MapView` uses an offline-safe vector canvas style so GIS overlays render without external network dependency.

---

## 3. Build & Startup Procedures

### 3.1 Single-Port Unified Production Mode (FastAPI Serving Built SPA on `:8000`)

1. **Build the Frontend Production Bundle:**
   ```powershell
   Push-Location frontend
   npm ci
   npm run build
   Pop-Location
   ```
   This outputs `frontend/dist/index.html` and `frontend/dist/assets/*`. FastAPI (`backend/app/main.py`) automatically detects `frontend/dist/index.html` and mounts `SpaFiles` at `/`.

2. **Run Database Migrations & Start Uvicorn (Single Worker):**
   ```powershell
   Push-Location backend
   .\.venv\Scripts\python.exe -m alembic upgrade head
   .\.venv\Scripts\python.exe -m uvicorn app.main:app --host 0.0.0.0 --port 8000 --workers 1
   Pop-Location
   ```
   - **Important (`SEC-08`):** Always run with `--workers 1` when using the built-in in-memory `EventBus` (WebSockets) and `SlidingWindowLimiter`.
   - Open `http://localhost:8000` for the Landing Page, `http://localhost:8000/login` for the Operations Console, and `http://localhost:8000/api/v1/docs` for OpenAPI documentation.

### 3.2 Dual-Server Local Development Mode (`:8000` + `:5173`)

Run the provided PowerShell launcher:
```powershell
.\scripts\dev.ps1
```
Or start backend (`:8000`) and Vite dev server (`:5173`, which proxies `/api` and `/api/v1/ws` to `http://localhost:8000`) in separate terminals.

---

## 4. Verification & Health Checks

1. **Automated Test Suite:**
   ```powershell
   .\scripts\test.ps1
   ```
2. **End-to-End Live Scenario & Failure Demo Runner (against running `:8000`):**
   ```powershell
   .\backend\.venv\Scripts\python.exe scripts\run_demo.py --failure-demo
   ```
3. **Production Readiness Checklist:**
   - Ensure `DEMO_MODE=false` in production and provision real accounts with unique strong passwords.
   - Terminate TLS (`HTTPS`/`WSS`) at a reverse proxy (Nginx / Envoy / Cloud Load Balancer) forwarding `X-Forwarded-Proto: https` so `SecurityHeadersMiddleware` emits `Strict-Transport-Security`.
   - Schedule periodic SQL cleanup of expired rows in `revoked_tokens` (`DELETE FROM revoked_tokens WHERE expires_at < CURRENT_TIMESTAMP`).
