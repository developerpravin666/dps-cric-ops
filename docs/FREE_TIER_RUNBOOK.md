# Free-Tier Runbook (`dps-cric-ops`)

Target infrastructure cost for MVP & early pilot clubs: **\$0/month** (with clean upgrade paths).

## 1. Service Map

| Component | Free-Tier Provider | Free Limits | Upgrade Trigger |
|---|---|---|---|
| PostgreSQL + RLS | Neon Free (or Supabase Free) | 0.5 GB storage, scale-to-zero | > 400 MB DB or sustained > 100 CU-hrs/mo |
| Redis / Locks | Upstash Free (or unset!) | 10k commands/day (256 MB) | > 8k commands/day during peak weekend tournaments |
| FastAPI Backend | Render Free Web Service | 512 MB RAM, sleeps after 15m idle | Match-day cold starts hurt UX or > 750 hrs/mo |
| React Web App | Vercel Hobby / Cloudflare Pages | 100 GB bandwidth | Commercial multi-club SLA |
| Mobile App | Expo Go / EAS Free builds | 30 builds/month | Frequent white-label club builds |
| Push (FCM) | Firebase Cloud Messaging | Free unlimited | Never (always free) |
| WhatsApp | Meta WhatsApp Cloud API | Free service tier + utility template pricing | High outbound reminder volume |

## 2. Step-by-Step Setup

### A. Database (Neon Free Tier)
1. Create a Neon project (Postgres 16) in the region closest to your clubs (e.g., `ap-southeast-1` / Mumbai).
2. Create two connection strings in `apps/api/.env`:
   - `DATABASE_URL`: pooled endpoint (`postgresql+asyncpg://... -pooler.../neondb?ssl=require`)
   - `DATABASE_URL_DIRECT`: direct endpoint for Alembic migrations.
3. Run `infra/scripts/init-db.sql` once to enable `pgcrypto` and `btree_gist`.
4. Run migrations & seed:
   ```bash
   cd apps/api
   alembic upgrade head
   python -m app.seed
   ```

### B. Redis (Upstash Free Tier — Optional)
1. Create a Redis database on Upstash.
2. Set `REDIS_URL=rediss://default:<token>@<host>:6379`.
3. **Leaving `REDIS_URL` blank is fully supported**: locks, rate limiting, and live snapshot caching automatically fall back to in-memory state + PostgreSQL constraints.

### C. Backend Deploy (Render Free)
- Root directory: `apps/api`
- Build command: `pip install -e .`
- Start command: `uvicorn app.main:app --host 0.0.0.0 --port $PORT`
- Health check path: `/api/v1/health`
- Required env vars: `DATABASE_URL`, `JWT_SECRET`, `APP_ENV=production`, `CORS_ORIGINS`.

### D. Web Deploy (Vercel)
- Root directory: `apps/web`
- Build command: `npm run build`
- Output directory: `dist`
- Env var: `VITE_API_BASE_URL=https://<your-api>.onrender.com/api/v1`

## 3. Cold-Start Mitigations

1. **Client Pre-Warm:** Web app pings `GET /api/v1/health` on initial render.
2. **Tournament-Window Keep-Alive:** Ping `/api/v1/health` every 14 minutes only during match windows (e.g., weekends 06:00–22:00 IST) to stay within free hours.
3. **Offline-First Scorer:** Mobile scorer console queues balls locally and syncs automatically once the API wakes up.
4. **Snapshot Caching:** Spectators read from the cached live match snapshot (Redis or in-memory TTL 2s) and subscribe via SSE so repeated refreshes do not wake or hammer Postgres.

## 4. Backup & Export Script

Use `infra/scripts/backup_export.sh` weekly (or via scheduled GitHub Action) to dump compressed SQL backups to secure storage:

```bash
export DATABASE_URL_DIRECT="postgresql://..."
./infra/scripts/backup_export.sh
```

## 5. Reminder Worker Scheduling

Run pre-slot reminders (24h and 2h windows) using a free cron trigger (GitHub Actions schedule every 15 min, Render Cron, or host crontab):

```bash
cd apps/api
python -m app.workers.reminders
```
