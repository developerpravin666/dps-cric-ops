# DPS CricOps

Multi-tenant SaaS monorepo for **Cricket Ground Booking, Tournament Management, and Stumps-Style Live Scoring**, engineered for near-zero free-tier infrastructure cost.

## Documentation (Read First)

- [`GEMINI.md`](./GEMINI.md) — persistent workspace rules for Gemini AI in Antigravity
- [`.agent/rules/project-rules.md`](./.agent/rules/project-rules.md) — strict SQL, RLS, webhook, and secret hygiene rules
- [`docs/PROJECT_WORKFLOW.md`](./docs/PROJECT_WORKFLOW.md) — delivery workflow, PR checklist, migration flow, WhatsApp templates
- [`docs/TECHNICAL_GUIDE.md`](./docs/TECHNICAL_GUIDE.md) — domain model, RBAC matrix, booking lock state machine, NRR, Stumps-style scoring engine, SSE fan-out
- [`docs/CODING_GUIDE.md`](./docs/CODING_GUIDE.md) — FastAPI, React, Expo offline queue, error codes, logging, and testing standards
- [`docs/FREE_TIER_RUNBOOK.md`](./docs/FREE_TIER_RUNBOOK.md) — Neon/Supabase, Upstash Redis, Render/Vercel deploys, cold-start mitigations, backups
- [`docs/RUNNING_GUIDE.md`](./docs/RUNNING_GUIDE.md) — step-by-step instructions to run the API, Web, and Mobile apps locally

## Monorepo Layout

```text
dps-cric-ops/
├── GEMINI.md
├── .agent/rules/project-rules.md
├── docs/
├── packages/contracts/   # Shared TypeScript contracts & ball_event JSON schema
├── infra/                # Docker Compose (Postgres + Redis), .env examples, backup script
├── apps/api/             # FastAPI, async SQLAlchemy 2.x, Pydantic v2, Alembic, RLS, reminders worker
├── apps/web/             # React + Vite + TypeScript (live scorecard, booking, tournaments, admin)
└── apps/mobile/          # Expo React Native (Stumps-style scorer pad, offline queue, spectator, FCM)
```

## Quick Start (Local Development)

### 1. Infrastructure (Postgres + Optional Redis)
```bash
docker compose -f infra/docker-compose.yml up -d
```
> **Note:** `REDIS_URL` is optional. Leaving it blank enables graceful in-memory fallback for slot locks, rate limiting, and live snapshot caching.

### 2. Backend API (`apps/api`)
```bash
cd apps/api
cp ../../infra/.env.example .env
pip install -e ".[dev]"
alembic upgrade head
python -m app.seed
uvicorn app.main:app --reload --port 8000
```
Run backend tests:
```bash
pytest
```
Run the pre-slot reminder worker (24h & 2h WhatsApp + FCM):
```bash
python -m app.workers.reminders
```

### 3. Web App (`apps/web`)
```bash
cd apps/web
cp ../../infra/.env.web.example .env
npm install
npm run dev       # http://localhost:5173
npm test          # Vitest
npm run build     # Type-check + production bundle
```

### 4. Mobile App (`apps/mobile`)
```bash
cd apps/mobile
cp ../../infra/.env.mobile.example .env
npm install
npx expo start
```

## Demo Credentials (after `python -m app.seed`)
- Tenant slug: `demo-club`
- Admin: `admin@demo-club.local` / `DemoPass123!`
- Scorer: `scorer@demo-club.local` / `DemoPass123!`
