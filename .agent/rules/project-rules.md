# Project Coding & Security Rules

These rules are mandatory for every PR and AI-generated change in `dps-cric-ops`.

## 1. SQL & Data Access Safety
- **NO raw SQL string interpolation.** Never use f-strings, `%`, or `.format()` to construct SQL statements.
- Always use SQLAlchemy 2.x ORM queries or parameterized `text("... WHERE tenant_id = :tid").bindparams(tid=tenant_id)`.
- Always set `app.tenant_id` via parameterized `set_config('app.tenant_id', :tenant_id, true)` inside the active transaction.
- Every service query touching a tenant-owned table MUST explicitly scope by `tenant_id` in addition to PostgreSQL RLS (defense in depth).

## 2. Multi-Tenant Authorization & RBAC
- Roles: `platform_admin`, `tenant_owner`, `tenant_admin`, `scorer`, `umpire`, `captain`, `player`, `spectator`.
- Every mutating endpoint must verify both authentication (valid JWT) and explicit role permission via FastAPI dependency (`require_roles(...)`).
- Never expose cross-tenant IDs, phone numbers, email addresses, or webhook payloads in public endpoints.

## 3. Booking Concurrency & Integrity
- Bookings MUST be guarded by database-level constraints (`EXCLUDE USING gist` / unique active slot constraint) — application checks alone are insufficient.
- Slot checkout holds must have an explicit TTL (`hold_expires_at`) and transition atomically (`HOLD -> CONFIRMED | EXPIRED | CANCELLED`).
- Mutating booking endpoints must accept an `Idempotency-Key` header (or `client_request_id`).

## 4. Event-Sourced Stumps-Style Scoring
- Every ball delivery creates a `ball_events` record with a client-generated `client_event_id` (UUID) unique per `(tenant_id, match_id, client_event_id)`.
- Replaying the same `client_event_id` from an offline mobile queue MUST return the existing record/snapshot with HTTP 200 (idempotent no-op).
- `UNDO` and `EDIT` must never mutate totals directly in memory/DB without replaying the active event stream.

## 5. Webhook Security & Deduplication
- **Meta WhatsApp Cloud API:** Verify `X-Hub-Signature-256` using HMAC-SHA256 with `WHATSAPP_APP_SECRET` and constant-time comparison (`hmac.compare_digest`). Reject invalid or missing signatures with HTTP 401.
- Deduplicate every inbound/status WhatsApp event by unique `wamid` in `notification_logs.provider_message_id`.
- **Payment/Refund Webhooks:** Verify provider signature and deduplicate by provider event ID.

## 6. Secret Hygiene & Logging
- Never log JWTs, passwords, webhook secrets, `WHATSAPP_ACCESS_TOKEN`, `FCM_CREDENTIALS_JSON`, or full raw phone numbers (mask as `+91******1234`).
- Never hardcode fallback secrets in production (`APP_ENV=production` must fail fast if `JWT_SECRET` is default/empty).
- Emit structured JSON logs with `request_id`, `tenant_id`, and `user_id` where available.

## 7. Dependencies & Input Validation
- Validate all request payloads with Pydantic v2 (`extra="forbid"` on sensitive DTOs).
- Enforce bounded numeric values (e.g., `runs_off_bat` 0..7, `extras_runs` 0..10, `balls_per_over` 4..8, `overs` 1..90).
- Rate-limit auth, booking hold, and webhook routes (Redis-backed when configured, in-memory fallback otherwise).
