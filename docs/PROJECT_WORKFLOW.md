# Project Workflow (`dps-cric-ops`)

## 1. End-to-End Delivery Workflow

1. **Contract First:** Update `packages/contracts` and `docs/TECHNICAL_GUIDE.md` before changing API payloads or scoring rules.
2. **Backend + Migration:** Implement SQLAlchemy model, Alembic migration (including RLS policies), Pydantic v2 schemas, service logic, and FastAPI route.
3. **Tests:** Add/update `pytest` tests covering happy path, tenant isolation, concurrency/idempotency, and cricket edge cases.
4. **Clients:** Update `apps/web` (React/Vite) and/or `apps/mobile` (Expo) against the updated contract.
5. **Verify:** Run backend `pytest`, web `vitest` + `tsc` + `vite build`, and review diff against `.agent/rules/project-rules.md`.

## 2. Branching & PR Checklist

- Branch naming: `feat/<scope>-<slug>`, `fix/<scope>-<slug>`, `docs/<slug>`, `chore/<slug>`.
- Keep PRs small and scoped to one vertical slice.

**PR Checklist:**
- [ ] All tenant-owned tables/queries scoped by `tenant_id` and protected by RLS.
- [ ] No raw SQL interpolation or hardcoded secrets.
- [ ] Idempotency keys handled for booking holds, ball events, and webhooks.
- [ ] Alembic migration is forward-only and tested from empty DB.
- [ ] `pytest` passes in `apps/api`.
- [ ] `npm test` and `npm run build` pass in `apps/web`.
- [ ] `GEMINI.md` / `docs/*` updated if behavior, env vars, or architecture changed.

## 3. Database Migration Flow

```bash
cd apps/api
# Create a new revision
alembic revision --autogenerate -m "add_feature_table"
# Review the generated SQL carefully: add ENABLE/FORCE ROW LEVEL SECURITY policies manually
alembic upgrade head
# Rollback check (local/staging only)
alembic downgrade -1 && alembic upgrade head
```

**Production (Neon/Supabase) Migration Rule:**
Run migrations against the **direct (non-pooled)** connection string (`DATABASE_URL_DIRECT`) during deploy before routing traffic to new API containers.

## 4. Free-Tier Deployment & Wake-Up Strategy

- **Web (`apps/web`):** Deploy static build to Vercel or Cloudflare Pages (zero cold start).
- **API (`apps/api`):** Deploy Docker/Python service to Render Free Web Service or Railway Hobby.
- **Database:** Neon Free Tier Postgres (scale-to-zero after 5 min idle) or Supabase Free Tier.
- **Cache/Locks:** Upstash Free Redis (optional; graceful in-memory fallback when `REDIS_URL` is unset).
- **Wake-Up Strategy:**
  - Frontend calls `GET /api/v1/health` on app load with a subtle "Waking live scoring server..." banner if latency > 1.5s.
  - Optional GitHub Actions cron or UptimeRobot ping every 14 minutes **only** during scheduled tournament hours (to conserve free-tier compute hours).
  - Mobile scorer queue persists balls locally regardless of cold-start latency.

## 5. WhatsApp Template Approval Workflow

1. Draft message templates in Meta Business Manager under category `UTILITY`:
   - `booking_confirmed_v1`: Booking confirmation (ground, date, time window, booking code).
   - `booking_reminder_24h_v1`: 24-hour pre-match/slot reminder.
   - `booking_reminder_2h_v1`: 2-hour pre-match/slot reminder with gate/directions note.
   - `match_live_alert_v1`: Optional toss/match-start alert for registered players.
2. Keep parameters positional (`{{1}}`, `{{2}}`, ...) and strictly transactional (no promotional language).
3. Record approved template names/languages in `apps/api/app/services/whatsapp_service.py`.
4. Verify webhook subscription with `WHATSAPP_VERIFY_TOKEN` and enforce `X-Hub-Signature-256` on all callbacks.
5. Monitor delivery status updates (`sent`, `delivered`, `read`, `failed`) deduplicated by `wamid` in `notification_logs`.
