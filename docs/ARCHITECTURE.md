# Personal Gym Tracker — Architecture Overview

## 1. High-Level Architecture

The Personal Gym Tracker is a mobile-first, offline-first full-stack web application designed for daily gym use on an iPhone 13 (`390 × 844`) while supporting all phone, tablet, and desktop viewports.

- **Frontend (`frontend/`)**: React 18 + Vite + TypeScript + Tailwind CSS + React Router + Zustand + TanStack Query + Dexie (IndexedDB) + Recharts + Framer Motion + Lucide React + `vite-plugin-pwa`.
- **Backend (`backend/`)**: Python + FastAPI + SQLAlchemy 2.0 + Alembic + Pydantic v2 + PostgreSQL + Uvicorn + Pytest.
- **Deployment**:
  - Frontend: **Vercel** (`frontend/`, SPA routing, optional same-origin `/api/*` rewrite/proxy to Render backend to avoid iOS Safari cross-site cookie issues).
  - Backend: **Render** (`backend/`, Python web service, health check `/health`, readiness check `/ready`).
  - Database: **PostgreSQL** (Render, Neon, or Supabase).

## 2. Offline-First & Cloud Synchronization

1. **Immediate Local Persistence**: Every mutation (starting a workout, logging/editing/deleting a set, toggling warm-up, updating a routine, logging bodyweight) is written immediately to IndexedDB (Dexie), scoped by `user_id`.
2. **Sync Outbox Queue**: Each local write enqueues a `sync_operations` entry containing `idempotency_key`, `entity_type`, `entity_id`, `operation` (`upsert` | `delete`), `base_version`, `payload`, and `status`.
3. **Automatic & Manual Sync**: When online, the sync engine flushes queued operations in batches to `POST /api/v1/sync/push` and pulls server deltas via `GET /api/v1/sync/pull?since=<cursor>`.
4. **Exponential Backoff**: Failed requests retry with capped exponential backoff (`2s → 4s → 8s → ... → 60s`).
5. **Conflict Detection**: Each synchronized entity carries an integer `version` and UTC `updated_at`. If the client sends `base_version < server.version` with diverging edits, the server records a `sync_conflicts` row and returns the conflict so the user can choose *Keep Local* or *Keep Server*. No silent overwrites ever occur.
6. **Tombstones**: Deletions set `deleted_at` (soft delete) and increment `version`, ensuring deletions propagate reliably across devices.
7. **Honest Status**: The UI shows `Synced` only when the backend acknowledges all queued operations and there are zero unresolved conflicts.

## 3. Authentication & Security

- **Password Hashing**: `argon2-cffi` (Argon2id) via a clean security utility.
- **Sessions**: Server-side opaque session tokens stored as SHA-256 hashes in `auth_sessions`, delivered via `HttpOnly`, `SameSite=Lax`, `Secure` (in production) cookies, with automatic sliding renewal and explicit expiration.
- **Same-Origin Proxy**: Vercel rewrites/proxy forwards `/api/*` to the Render backend so iPhone Safari treats auth cookies as first-party.
- **Registration Guard**: `ALLOW_REGISTRATION=true|false` environment variable allows closing public sign-ups after creating the personal owner account.
- **Rate Limiting**: In-memory sliding-window rate limiter on `/auth/login`, `/auth/register`, and `/auth/forgot-password` (configurable, safe for single-worker personal deployments).
- **Password Reset**: Uses real SMTP/Resend configuration via environment variables; returns HTTP `503` with a clear message if no email provider is configured (never simulates delivery).

## 4. Data Integrity & Domain Guarantees

- **Immutable Workout History**: Starting a workout snapshots exercise metadata (name, muscle group, equipment, tracking type, weight convention, targets) into `workout_exercises` and `workout_sets`. Editing or deleting a routine never alters completed workouts.
- **Idempotent Seeding**: The built-in 400+ exercise library and *My 6-Day Gym Split* template use deterministic UUIDs/slugs and `ON CONFLICT DO NOTHING` semantics so repeated logins, refreshes, or syncs never create duplicates.
- **Canonical Units**: All weights are stored canonically in kilograms (`kg`) and distances in meters (`m`). Display conversion to `lb` / `mi` happens at the presentation layer to prevent rounding drift.
- **Separate Warm-Up & Alternative Tracking**: Warm-up sets (`set_type = 'warmup'`) never contribute to working-set volume, progressive overload, or PRs. Alternative exercises maintain their own `exercise_id` and therefore separate histories and graphs.
- **Progressive Overload**: Purely rule-based comparison of the latest comparable working sets against the previous comparable session. Never auto-increases weight; only surfaces clear, optional suggestions.

## 5. Navigation Architecture

- Fixed bottom tab bar with 4 primary tabs: **Home**, **Routine**, **Progress**, **History**.
- Settings accessible via the gear icon in the Home screen header.
- Active Workout (`/workout/:sessionId`) and Exercise Logging (`/workout/:sessionId/exercise/:workoutExerciseId`) run in a focused full-screen layout with a compact persistent rest timer bar at the top and safe-area padding at the bottom.
