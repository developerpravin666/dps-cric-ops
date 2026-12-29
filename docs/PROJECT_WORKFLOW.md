# Project Workflow (`dps-cric-ops`)

## 1. End-to-End Delivery Workflow

1. **Contract First:** Update `packages/contracts` and `docs/TECHNICAL_GUIDE.md` before changing API payloads or scoring rules.
2. **Backend + Migration:** Implement SQLAlchemy model, Alembic migration (including RLS policies), Pydantic v2 schemas, service logic, and FastAPI route.
3. **Tests:** Add/update `pytest` tests covering happy path, tenant isolation, concurrency/idempotency, and cricket edge cases.
4. **Clients:** Update `apps/web` (React/Vite) and/or `apps/mobile` (Expo) against the updated contract.
5. **Verify & Sync Docs:** Run backend `pytest`, web `vitest` + `tsc` + `vite build`, review diff against `.agent/rules/project-rules.md`, and **always update `docs/PROJECT_WORKFLOW.md` whenever functionality changes**.

## 2. Current Implemented Feature Workflows

### A. Multi-Tenant Schema-per-Tenant & Auth
- **Control-plane (`public` schema only):** `tenants` (with `schema_name`), `users` (with `is_superadmin`), `tenant_memberships`, `alembic_version`.
- **Per-ground-owner schema (`tenant_<slug>`):** `surfaces`, `grounds`, `slots`, `bookings`, `tournaments`, `teams`, `players`, `matches`, `ball_events`, `notification_logs`.
- **Bootstrap (`apps/api/app/core/bootstrap.py`):** Auto-creates the target PostgreSQL database if missing, installs `pgcrypto` + `btree_gist`, runs `alembic upgrade head`, and idempotently seeds the default Superadmin from config (`SUPERADMIN_EMAIL`, `SUPERADMIN_PASSWORD`, `SUPERADMIN_FULL_NAME`).
- **Unified Auto-Detected Login (`/login` → `POST /api/v1/auth/login`):** No role selector; detects Superadmin vs Ground Owner / Scorer / Player automatically from email + password.
- **PostgreSQL `search_path` Rule:** Always run `await session.flush(); await session.refresh(obj)` **before** `await session.commit()` because `SET LOCAL search_path` resets on commit.

### B. Grounds, Surfaces & Slots Management
- **Tenant-Managed Surfaces:** Default options seeded on every tenant schema (`turf`, `astro`, `mat`, `cement`, **`ground`**). Full Add / Edit / Active-Inactive / Delete under `/admin/surfaces` & `/admin/surfaces/new`.
- **Grounds:** Case-insensitive duplicate name check (`409 GROUND_EXISTS`). Full list grid + Add / Edit / Active-Inactive / Delete under `/admin/grounds` & `/admin/grounds/new`.
- **Slot Generation:** Default 2-hour slots (`06:00–22:00`) are **auto-generated automatically** when a date is selected on `/booking/new` (via `GET /bookings/public/{tenant_slug}/grounds/{ground_id}/slots?date=YYYY-MM-DD`). Manual slot generation remains available under `/admin/slots`.

### C. End-to-End Ground Booking Workflow
- **Statuses:** `HELD` / `PENDING` → `CONFIRMED` → `PAYMENT_RECEIVED` → `CANCELLED` → `REFUNDED` (plus `EXPIRED`).
- **Negotiated Pricing:** Ground owners can edit the final `amount` (with `negotiation_note`) when creating, editing, confirming, or recording payment. `original_amount` and `discount_amount` are tracked automatically.
- **Mandatory Booking Fields (Zod-validated):** `customer_phone` (shown first with locked **India `+91`** country-code dropdown; auto-fills returning customer name & team via `GET /bookings/lookup-customer`), `customer_name`, and `amount` (price > 0) are required on create & edit.
- **Direct Time Booking & Timezone-Safe Midnight Overlap:** `/booking/new` and `/booking/:id/edit` show already **booked/held slots** for the selected ground & date using true interval overlap (`start < day_end AND end > day_start`) with browser `tz_offset_minutes` conversion (exact local time — e.g., 5:00 PM IST stays 5:00 PM!), support **past-midnight bookings** via **`Ends next day`** (blocking the spillover minutes on the next day too!), let users edit booking date/time cleanly, and display the **15–30 minute delay notice**.
- **Dedicated Web Routes:**
  - `/booking` — List grid defaulting to **today's bookings**, filterable by **Date / All Dates**, **Status**, **Ground**, and **Search**, with inline actions (**Edit**, **Confirm**, **Mark Paid**, **Cancel**, **Refund**).
  - `/booking/new` — Create a new booking.
  - `/booking/:id/edit` — Edit customer details, negotiated amount, and payment metadata.
- **Double-Booking Protection:** Partial unique index `uq_active_booking_per_slot` covers `('HELD', 'PENDING', 'CONFIRMED', 'PAYMENT_RECEIVED')` in every tenant schema.

### D. Stumps-Style Live Scoring, Teams, Players & Tournaments
- **Teams CRUD (`/teams`, `/teams/new`, `/teams/:id/edit`):** Full end-to-end list grid with tournament filter, search, player count, duplicate name check (`409 TEAM_EXISTS`), add/edit forms (Zod `noValidate`), and delete (with confirmation dialog; detaches players or blocks with `409 TEAM_HAS_MATCHES` if linked to matches).
- **Players & Bulk Import (`/players`, `/players/new`, `/players/:id/edit`, `/players/import`):** Add, edit, delete (with confirmation dialog), assign single or **multiple selected players** to a **Team** (`POST /api/v1/players/assign-team`), optional cricket `nickname`, filter by role (`BAT` / `BOWL` / `AR` / `WK`) or team (including **`Unassigned`**), **export Excel template (`players_import_template.xlsx`)**, and bulk import players via `.xlsx`/`.xls`/`.csv` upload or pasted lines (`POST /api/v1/players/import`). Live Scorecard automatically populates **floating-player pool filter (`Team Only` / `Unassigned` / `All Players`)** across Change Players, Start Match / Innings 2, New Batter, Next Bowler, and Wicket Fielder selectors so unassigned or cross-team floating players can be picked per match, (mutually excluding the player already selected at the opposite end), **bowling-team-only Active Bowler dropdown** (auto-dispatches `CHANGE_BOWLER` at over completion) (plus bowling-team **Fielder/Wicketkeeper** and batting-team **Next Batter** dropdowns in the Wicket modal) via `GET /scoring/public/{tenant_slug}/matches/{match_id}/players`.
- **Matches CRUD (`/matches`, `/matches/new`, `/matches/:id/edit`, `/matches/:id/details`):** Dedicated list grid (includes **Date** column formatted from `scheduled_at`) with **View Details** (opens `/matches/:id/details` — full Stumps-style Match Center with **Summary** (theme-matched **Stumps Summary Graphic Card** using project light/dark CSS tokens + auto-computed **MVP / Player of the Match**), **Export PDF** (`exportMatchPdf.ts` generating an exact Stumps-layout printable **Match Report PDF**: Page 1 Match Report + Match Information + Match Summary, Page 2–3 Full Innings Scorecards with bowling `0s`/`4s`/`6s`, Page 4+ Side-by-Side **Over Comparison** with active batter scores & bowler figures), **Scorecard** with all innings batting/bowling/extras/Did Not Bat/fall of wickets, **Overs** over-by-over ball badges & bowler summary, and full **Ball-by-Ball** log up to 1,000 events), **Live Score**, **Edit**, and **Delete** (with confirmation dialog), plus dedicated create/edit form routes (`GET /scoring/public/{slug}/matches/{id}`, `PUT /scoring/matches/{id}`, `DELETE /scoring/matches/{id}`; Team A & Team B use dropdowns of existing teams with **`+ Create new team…`** option, reusing existing team squads or creating new teams automatically in `POST /scoring/matches`). **End Innings** button on `/live` confirms early end (or navigates straight away if already complete) and redirects to `/matches`.
- **Persistent Match Score (`match_score`, migration `0008_match_score`):** Every tenant schema stores a canonical `match_score` record (FK `match_id → matches.id ON DELETE CASCADE`, RLS enabled) containing `snapshot_json` (JSONB) plus indexed innings 1/2 summary columns (`runs`, `wickets`, `overs`, `status`, `result_text`, `event_count`), atomically upserted on match creation, ball delivery, undo, edit, and snapshot rebuilds.
- **Scoring (`/live`):** Replicated classic **Stumps app broadcast UI** (`stumpsapp.com`-inspired layout: giant score header, CRR/RRR/Target/P'ship/EXT pills, chase bar, **This Over** strip with live run total, **collapsible `⚙ Change Players` drawer** so the keypad stays above the fold, **`Live` / `Scorecard` / `Summary` / `Overs`** sub-tabs with a broadcast **Match Summary** card, and a tactile **Wickets Keypad** tile grid inside the Wicket modal that automatically disables bowler-credited dismissals on a Free Hit), **auto-end innings & transition to 2nd innings when overs complete or all out** (locks scoring via `INNINGS_COMPLETE` guard on both backend and disabled keypad on frontend once an innings or match finishes, once a match is `COMPLETED`, all scoring, edits, undo, and metadata changes are permanently locked on both backend (`MATCH_LOCKED` / `INNINGS_COMPLETE`) and frontend. upfront **Start Match — Select Openers & Bowler** modal on landing on a new match (`event_count === 0`), upfront **Innings Break → Start 2nd Innings** modal to pick opening batters and bowler (with persistent **`Start Innings 2 →`** button in both the top bar and Innings Break banner if dismissed via Later/Close, plus ending Innings 1 early opens the same modal directly), plus target calculation and `INNINGS_BREAK → LIVE` status resume), **interactive Wagon Wheel / Shot Direction circle** (`WagonWheelModal.tsx`, toggleable via `🎯 Shot Map: ON/OFF`, records `Third Man`, `Fine Leg`, `Square Leg`, `Mid-wicket`, `Mid-on`, `Mid-off`, `Cover`, `Point` for `1`, `2`, `3`, `4`, `6` inside `ball_events.commentary` with one-tap Skip), organized 3-row tactile Stumps keypad (Runs / Extras / Actions), live crease chips (**clickable** Striker, Non-Striker, and Bowler cards that open the searchable Batter/Bowler selection popups directly + one-tap `⇄ Swap`), **upfront one-tap New Batter modal after wickets** (sorted: did not bat on top, retired hurt marked **`RH`** & re-selectable, already out marked **`OUT`** & disabled at the bottom), **upfront one-tap Next Bowler modal at over completion** (clears previous over balls on `CHANGE_BOWLER` so scoring the next over starts cleanly, with consecutive-over guard & override), bold active batters, clear Free Hit banner, crease sanity guard (blocks scoring if striker/non-striker are blank or identical), keyboard shortcuts (`0-4, 6`, `W`, `U/Z`, `S`), format presets (`T20`, `ODI`, `BOX_6`, `BOX_8`, `BOX_10`, `TEST`, `CUSTOM`), extras (one-tap tile grids including **`WD (0)`**, **`WD (1)`** … **`WD + 5`**, **`NB (0)`**, **`NB (1)`** … **`NB + 6`** + Free Hit, `BYE`, `LB`, plus `PENALTY` & overthrows), **step-by-step Wicket flow** (Step 1: conditional **mandatory** Fielder/WK (with inline validation for `CAUGHT`/`STUMPED`/`RUN_OUT`) & Batter-Out fields based on dismissal type; Step 2: automatic one-tap New Batter modal after confirming wicket), all 9 dismissal types (including **`c & b <bowler>`**, **`W+Wd` / `W+Nb`** badges, **MCC Law 21.19 Free Hit & No Ball dismissal guards**, and accurate **No Ball + byes** extras split), undo, superseding edit, DLS revised target/overs, Super Over, and SSE live stream.
- **Tournaments (`/tournaments`):** Create/activate/delete tournaments, add/remove teams, generate round-robin/knockout fixtures into `matches`, and calculate ICC all-out NRR standings.

### E. Web UI Standards
- **Grouped Collapsible Left Sidebar** (`Scoring`, `Bookings`, `Tournaments`, `Administration`) with **Light & Dark Theme** toggle (persisted in `localStorage`) and **mobile slide-over drawer** (`≤ 820px`).
- **Searchable Dropdowns (`SearchableSelect.tsx`):** Reusable keyboard- and touch-friendly searchable dropdown with live filtering, clear button, and dark/light theme support wired across Matches, Teams, Players, Live Scorer, Fielder/WK, Opening Lineup, and **New Batter / Next Bowler** selection modals.
- **Full Mobile Responsiveness:** `viewport-fit=cover`, touch-friendly off-canvas sidebar drawer, single-column stacking, `16px` mobile inputs (prevents iOS zoom), compact 2-column slot tiles, and thumb-friendly 3-row Stumps scoring keypad.
- **List Grid by default** with **`+ Add ...`** navigating to `/new` / `/:id/edit` form routes across every module.
- **Confirmation Dialogs (`ConfirmDialog.tsx`):** Required before every negative action (**Delete**, **Deactivate**, **Cancel**, **Remove**).
- **Zod-Only Validation (`noValidate`)** with inline `.field-error` messages (no native HTML5 validation tooltips).

## 3. Branching & PR Checklist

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
