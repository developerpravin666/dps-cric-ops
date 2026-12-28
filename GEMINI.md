# GEMINI.md — Persistent Workspace Rules (`dps-cric-ops`)

This file governs all AI-assisted development inside the `dps-cric-ops` multi-tenant SaaS monorepo for **Cricket Ground Booking, Tournament Management, and Stumps-Style Live Scoring**.

## 1. Architecture Boundaries

| Workspace | Responsibility | Allowed Imports |
|---|---|---|
| `packages/contracts` | Shared TypeScript types, enums, and JSON schemas | Zero runtime app dependencies |
| `apps/api` | FastAPI backend, async SQLAlchemy 2.x, Pydantic v2, Alembic, workers | Python stdlib + `apps/api/pyproject.toml` deps |
| `apps/web` | React + Vite + TypeScript public pages, admin dashboard, booking calendar, bracket/standings, Stumps-style live scorecard | `packages/contracts` |
| `apps/mobile` | Expo React Native app: booking, schedules, offline-first Stumps-style scorer console, spectator live scoreboard, FCM | `packages/contracts` |
| `infra` | Docker Compose (local Postgres + Redis), `.env.*` templates, backup scripts | Infrastructure config only |

Do **not** import backend code into frontend packages or duplicate scoring rules across screens. All canonical match totals, CRR/RRR, partnerships, bowling figures, and NRR are computed by the event-sourced backend engine (`apps/api/app/services/scoring_engine.py`).

## 2. Multi-Tenancy & PostgreSQL RLS Rules

1. Every tenant-owned table (`tenant_memberships`, `grounds`, `slots`, `bookings`, `tournaments`, `teams`, `matches`, `ball_events`, `notification_logs`) MUST have a `NOT NULL tenant_id UUID` column referencing `tenants(id)`.
2. Every tenant-owned table MUST have PostgreSQL Row-Level Security enabled (`ALTER TABLE ... ENABLE ROW LEVEL SECURITY; FORCE ROW LEVEL SECURITY;`).
3. Every database session serving a tenant request MUST set the transaction-local context before querying:
   ```sql
   SELECT set_config('app.tenant_id', :tenant_id, true);
   ```
4. Never trust a `tenant_id` supplied in a client request body without verifying membership against the authenticated JWT and `tenant_memberships`.
5. Public read endpoints (published grounds, tournament schedules, live scorecards) must still resolve a valid tenant slug/ID and enforce explicit non-sensitive projections.

## 3. Non-Destructive Refactoring & Event Sourcing

- **`ball_events` is append-only/immutable.** Corrections use `UNDO` (`voided_at` / `is_voided = true` + audit metadata) or `EDIT` (superseding event referencing `replaces_event_id`) — never hard-delete scoring history.
- **Database migrations** must be forward-only Alembic revisions in `apps/api/alembic/versions/`. Do not edit committed migrations; add a new revision.
- Prefer additive contract changes in `packages/contracts` so older mobile clients with queued offline balls continue to replay cleanly.

## 4. Environment & Free-Tier Conventions

- Never commit real secrets. Only commit `infra/.env*.example` templates.
- `REDIS_URL` is **optional**: `apps/api/app/core/cache.py` MUST gracefully degrade to an in-memory lock/cache backend when `REDIS_URL` is unset or unreachable.
- `FCM_CREDENTIALS_JSON` and `WHATSAPP_ACCESS_TOKEN` are **optional in local/test environments**: log dry-run delivery to `notification_logs` when credentials are omitted.
- Always configure SQLAlchemy async engines with pool limits suitable for Neon/Supabase free tiers (`pool_size=5`, `max_overflow=5`, `pool_pre_ping=True`).

## 5. Testing Gates

Before marking any change complete:
- **Backend:** `pytest` inside `apps/api` must pass (covering Stumps scoring math, extras/wickets/undo/edit, NRR, booking overlap/idempotency, RLS policy checks, webhook signature & `wamid` dedup).
- **Web:** `npm run build` and `npm test` (Vitest) in `apps/web` must pass with zero TypeScript errors.
- **Docs:** Always read and follow `docs/CODING_GUIDE.md` before adding/editing code (especially Zod-only `noValidate` form validation with inline field errors on Web, and error/logging conventions on API). **Whenever you add, update, or change any functionality, ALWAYS update `docs/PROJECT_WORKFLOW.md`** to keep it synchronized (along with `docs/TECHNICAL_GUIDE.md`, `docs/CODING_GUIDE.md`, and `packages/contracts` when API payloads or scoring rules change).
