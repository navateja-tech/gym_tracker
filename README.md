# Personal Gym Tracker (Full-Stack Web App)

A mobile-first, offline-first personal gym workout tracking web application built for daily use on **iPhone 13 (`390 × 844`)** and all desktop/mobile browsers.

## Stack

- **Frontend (`frontend/`)**: React, Vite, TypeScript, Tailwind CSS, React Router, Zustand, TanStack Query, Dexie (IndexedDB), Recharts, Framer Motion, Lucide React, `vite-plugin-pwa`.
- **Backend (`backend/`)**: Python, FastAPI, SQLAlchemy 2.0, PostgreSQL, Alembic, Pydantic v2, Argon2id (`argon2-cffi`), Uvicorn, Pytest.
- **Deployment**: Vercel (frontend) + Render (backend) + PostgreSQL (Render / Neon / Supabase).

## Features

- Secure cookie-based authentication (`HttpOnly`, `SameSite=Lax`, sliding session renewal, Argon2id hashing, login rate limiting, `ALLOW_REGISTRATION` toggle).
- Onboarding with one-tap **My 6-Day Gym Split** import (idempotent, never duplicates) or custom split creation.
- Built-in **400+ exercise library** with aliases, muscle groups, equipment categories, alternatives, favorites, and custom exercise creation.
- Active workout tracking with immutable history snapshots (editing/deleting routines never modifies completed workouts).
- Fast one-handed set logging supporting decimal weights (`kg`/`lb`), quick `±` increments, 10 tracking types, warm-up/drop/failure sets, and rule-based progressive overload hints.
- Persistent **Rest Timer** using absolute timestamps (accurate across page refreshes and app switches) with full-screen circular countdown, presets, pause/resume/reset/skip, and sound/vibration.
- Offline-first **IndexedDB + outbox sync queue** with idempotency keys, tombstones, exponential backoff, conflict detection & resolution UI, JSON backup/restore, and CSV export.
- Real analytics & Recharts graphs (no fake data) for total volume, working sets, muscle distribution, max weight, and Epley estimated 1RM.
- Installable PWA for iPhone Safari (`Share → Add to Home Screen`).

## Local Setup (Windows PowerShell)

### 1. Start PostgreSQL
With Docker Desktop:
```powershell
docker compose up -d db
```
Or point `DATABASE_URL` in `backend/.env` to your local/cloud PostgreSQL database (Neon, Supabase, or Render).

### 2. Backend Setup
```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
Copy-Item .env.example .env
# Edit .env with your DATABASE_URL and a strong random SECRET_KEY
alembic upgrade head
uvicorn app.main:app --reload --port 8000
```
API docs are available at `http://localhost:8000/docs`. Health checks: `/health` and `/ready`.

### 3. Frontend Setup
```powershell
cd frontend
npm install
Copy-Item .env.example .env
npm run dev
```
Open `http://localhost:5173`. Vite proxies `/api/*` directly to `http://localhost:8000`.

### 4. Run Backend Tests
```powershell
cd backend
pytest -v
```

## Production Deployment

### Backend (Render)
- Root Directory: `backend`
- Runtime: Python
- Build Command: `pip install -r requirements.txt`
- Start Command: `alembic upgrade head && uvicorn app.main:app --host 0.0.0.0 --port $PORT`
- Health Check Path: `/health`
- Environment variables: `DATABASE_URL`, `SECRET_KEY`, `ENVIRONMENT=production`, `FRONTEND_URL`, `CORS_ORIGINS`, `ALLOW_REGISTRATION`, `COOKIE_SECURE=true`.

### Frontend (Vercel)
- Root Directory: `frontend`
- Framework Preset: `Vite`
- Build Command: `npm run build`
- Output Directory: `dist`
- Update `frontend/vercel.json` with your Render backend URL so `/api/*` routes same-origin (recommended for iPhone Safari cookies).

## Docs
- [Architecture Overview](docs/ARCHITECTURE.md)
- [PostgreSQL Database Schema](docs/DATABASE_SCHEMA.md)
