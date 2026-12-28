# Coding Guide (`dps-cric-ops`)

## 1. Python / FastAPI Conventions (`apps/api`)

- **Python 3.11+**, async everywhere (`AsyncSession`, `async def` endpoints).
- **SQLAlchemy 2.x** typed declarative models (`Mapped[...]`, `mapped_column(...)`).
- **Pydantic v2** DTOs with explicit validation bounds (`Field(ge=0, le=7)`).
- **Layering:**
  - `api/v1/*.py`: thin HTTP routers (auth, parse, call service, map domain errors).
  - `services/*.py`: pure business logic and DB transactions.
  - `models/*.py`: ORM definitions only.
  - `core/*.py`: config, DB session, RLS helper, cache/locks, security, logging.
- **Error Format:** Always return structured errors:
  ```json
  {
    "error": {
      "code": "SLOT_ALREADY_HELD",
      "message": "This slot is currently held by another booking.",
      "details": {}
    }
  }
  ```
- **Standard Error Codes:**
  - `AUTH_INVALID_CREDENTIALS`, `AUTH_FORBIDDEN`, `TENANT_NOT_FOUND`
  - `SLOT_NOT_FOUND`, `SLOT_ALREADY_HELD`, `SLOT_ALREADY_BOOKED`, `INVALID_BOOKING_TRANSITION`
  - `MATCH_NOT_FOUND`, `CONSECUTIVE_OVER_NOT_ALLOWED`, `INVALID_BALL_EVENT`, `INNINGS_COMPLETE`
  - `WEBHOOK_INVALID_SIGNATURE`, `RATE_LIMITED`

## 2. React (Web) Conventions (`apps/web`)

- Functional components with strict TypeScript (`strict: true`).
- Centralize HTTP/SSE calls inside `src/lib/api.ts`; never scatter raw `fetch()` URLs across components.
- Handle free-tier cold starts gracefully (loading indicator + fallback mock preview mode if API is unreachable during local static preview).
- Derive UI badges and formatted overs from shared helpers; never duplicate NRR or ball-by-ball math in JSX.
- **Routing Standard (`react-router-dom`):** Every page MUST have its own dedicated URL route (`/live`, `/booking`, `/tournaments`, `/admin`, `/login`, `/register`). Never reuse a single tab/modal for authentication or major screens.
- **List/Form UI Standard:** Every management screen (Grounds, Surfaces, Tenants, Bookings, Matches, Tournaments) MUST show the **data grid/list by default** with a top-right **`+ Add ...`** button that navigates to a dedicated `/new` or `/:id/edit` form route (with a `← Back to List` button and auto-redirect back to the grid on save).
- **Destructive Action Confirmation Standard:** Always display the reusable `<ConfirmDialog />` modal before executing any negative action (**Delete**, **Deactivate**, **Cancel**, **Remove**). Never execute destructive actions on a single click and never use browser `window.confirm()`.

### Mandatory Form Validation Standard (Zod Only — NO Native HTML5 Validation)
- **Always add `noValidate` to every `<form>`.**
- **Never rely on browser native validation** (`required`, `minLength`, `maxLength`, `min`, `max`, `pattern`, or native `type="email"` tooltips).
- **Always validate with Zod** (`src/lib/schemas.ts`) using `validateForm(schema, values)`:
  - Show inline `<span className="field-error">` messages directly below each invalid field.
  - Highlight invalid inputs with `.input-error`.
  - Clear a field's error as soon as the user corrects/resubmits.
- Keep Zod validation rules aligned with backend Pydantic v2 constraints (and allow `.local` / dev emails for local testing).

## 3. React Native / Expo Conventions (`apps/mobile`)

### Offline Scorer Queue Design (`src/lib/offlineQueue.ts`)
1. Every scorer tap generates a `client_event_id` (UUID v4) on device **before** network dispatch.
2. Event is immediately appended to the local queue (`status: 'PENDING'`) and applied optimistically to the local Stumps console state so the scorer never waits on cell reception at the ground.
3. On connectivity (or manual retry), the queue flushes FIFO in order:
   - `200/201` → mark `SYNCED` and reconcile snapshot with server.
   - Network timeout / `5xx` → keep `PENDING` with exponential backoff.
   - `4xx` validation conflict → mark `FAILED` and alert scorer for review (never silently drop a ball).
4. Because the backend enforces unique `(tenant_id, match_id, client_event_id)`, retries are 100% idempotent.

## 4. Logging & Observability

- Use `app/core/logging.py` for structured JSON logs.
- Include `request_id`, `method`, `path`, `status_code`, `duration_ms`, and `tenant_id` (never PII/secrets).
- Health endpoints: `GET /api/v1/health` (liveness) and `GET /api/v1/health/ready` (DB + optional Redis readiness).

## 5. Testing Standards

- **Backend (`pytest`):**
  - `test_scoring_engine.py`: every extra type (WD, NB+bat, NB+bye, Free Hit, BYE, LB, Penalty, Overthrow), every dismissal type (including Run Out striker/non-striker crossing, Retired Hurt), over completion strike rotation, consecutive over guard, custom box-cricket format (6 overs, 5 balls/over), undo, edit previous ball, DLS revised target, Super Over.
  - `test_tournament_nrr.py`: all-out overs rule, over-to-decimal conversion (`14.2` = `14.3333`), standings tie-breakers.
  - `test_booking_locks.py`: hold → confirm flow, double-hold rejection, expiry release, idempotent replay, cancel/refund stub.
  - `test_rls_and_security.py`: RLS policy verification in migrations, `X-Hub-Signature-256` valid/invalid checks, `wamid` deduplication.
- **Web (`vitest`):** Scorecard formatting, over badge styling, NRR formatting, and component render sanity checks.
