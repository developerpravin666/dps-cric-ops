# Technical Guide (`dps-cric-ops`)

## 1. Product Domain Model

```mermaid
erDiagram
    TENANTS ||--o{ TENANT_MEMBERSHIPS : has
    USERS ||--o{ TENANT_MEMBERSHIPS : joins
    TENANTS ||--o{ GROUNDS : owns
    GROUNDS ||--o{ SLOTS : exposes
    SLOTS ||--o{ BOOKINGS : reserved_by
    TENANTS ||--o{ TOURNAMENTS : hosts
    TOURNAMENTS ||--o{ TEAMS : registers
    TOURNAMENTS ||--o{ MATCHES : schedules
    MATCHES ||--o{ BALL_EVENTS : records
    TENANTS ||--o{ NOTIFICATION_LOGS : audits
```

All tables except `tenants` and `users` carry `tenant_id UUID NOT NULL` with PostgreSQL Row-Level Security enabled.

## 2. Tenancy & RBAC Matrix

| Capability | platform_admin | tenant_owner | tenant_admin | scorer | umpire | captain | player | spectator |
|---|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|
| Manage tenants & billing | ✓ | | | | | | | |
| Manage grounds, pricing, slots | ✓ | ✓ | ✓ | | | | | |
| Manage tournaments, teams, brackets | ✓ | ✓ | ✓ | | | | | |
| Book/cancel own slot | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | |
| Override/refund any booking | ✓ | ✓ | ✓ | | | | | |
| Score / undo / edit live match | ✓ | ✓ | ✓ | ✓ | ✓ | | | |
| View live scoreboard & standings | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |

## 3. Booking Concurrency & Lock State Machine

```mermaid
stateDiagram-v2
    [*] --> AVAILABLE
    AVAILABLE --> HELD : POST /bookings/hold (atomic lock + TTL 10m)
    HELD --> CONFIRMED : POST /bookings/{id}/confirm
    HELD --> EXPIRED : TTL elapsed / lazy cleanup
    HELD --> CANCELLED : User cancels hold
    CONFIRMED --> CANCELLED : Cancel + refund hook stub
    EXPIRED --> AVAILABLE
    CANCELLED --> AVAILABLE
```

**Double-Booking Prevention (Defense in Depth):**
1. **Optional Redis distributed lock** (`lock:slot:{tenant_id}:{slot_id}`) with short TTL (10s) to serialize concurrent checkout bursts.
2. **PostgreSQL partial unique index** on `bookings (tenant_id, slot_id) WHERE status IN ('HELD', 'CONFIRMED')` and **GiST exclusion constraint** on `slots (ground_id, tstzrange(start_time, end_time))` (via `btree_gist`) so overlapping time ranges or duplicate active bookings are physically rejected by Postgres.
3. **Graceful fallback:** When `REDIS_URL` is unset, the in-memory lock + Postgres constraint still guarantee zero double bookings.

## 4. Tournament, NRR & Bracket Rules

- **Formats:** Round-robin league, Knockout bracket (4/8/16 teams), Group + Knockout hybrid.
- **Points:** Win = 2, Tie/No Result = 1, Loss = 0.
- **Net Run Rate (NRR):**
  $$\text{NRR} = \frac{\text{Total Runs Scored}}{\text{Total Overs Faced}} - \frac{\text{Total Runs Conceded}}{\text{Total Overs Bowled}}$$
  - **All-Out Rule:** If a team is bowled out before completing its full quota, its overs faced (or conceded) equals the full match overs quota (e.g., `20.0` in T20).
  - **Over conversion:** `14.2` overs with 6 balls/over = $14 + 2/6 = 14.3333$ overs (never `14.2` decimal!).
  - **Tie-breakers:** Points → NRR → Head-to-head → Total wickets taken.

## 5. Stumps-Style Event-Sourced Ball-by-Ball Scoring & Undo Flow

### Immutable Event Stream
Every delivery is stored in `ball_events` with:
- `client_event_id` (UUID, unique per match for offline idempotency)
- `sequence_no` (monotonically increasing per match)
- `innings_number` (`1`, `2`, or `3`/`4` for Super Over / Multi-day)
- `striker_id`, `non_striker_id`, `bowler_id`
- `runs_off_bat` (`0..7`), `extra_type` (`NONE | WIDE | NO_BALL | BYE | LEG_BYE | PENALTY`), `extra_runs`
- `is_free_hit`, `counts_as_legal_ball`
- `is_wicket`, `dismissal_type` (`BOWLED | CAUGHT | LBW | RUN_OUT | STUMPED | HIT_WICKET | RETIRED_HURT | RETIRED_OUT | OBSTRUCTING_FIELD`), `dismissed_batter_id`, `fielder_id`, `next_batter_id`
- `overthrow_runs`, `is_voided`, `replaces_event_id`, `commentary`

### Cricket Rules Handled by `scoring_engine.py`
- **Custom Match Formats:** T20, ODI, Test/Multi-day, Box Cricket (`6`/`8`/`10` overs), custom `players_per_side`, custom `balls_per_over`, optional `allow_consecutive_overs`.
- **Extras:**
  - `WIDE`: +1 wide penalty + `extra_runs` (additional wide runs). Not a legal ball. Strike rotates on odd additional runs.
  - `NO_BALL`: +1 no-ball penalty + `runs_off_bat` + `extra_runs` (bye/leg-bye on no-ball). Not a legal ball. Sets `next_ball_free_hit = True` when enabled.
  - `BYE` / `LEG_BYE`: Legal ball, adds to team total & extras, NOT to batter runs or bowler runs conceded. Strike rotates on odd runs.
  - `PENALTY`: Adds 5 (or configured) penalty runs to batting team without advancing ball count.
  - `OVERTHROW`: Added to runs off bat / extras for strike rotation and total.
- **Wickets:**
  - Bowler credited for `BOWLED`, `CAUGHT`, `LBW`, `STUMPED`, `HIT_WICKET`.
  - Not bowler-credited: `RUN_OUT`, `RETIRED_HURT`, `RETIRED_OUT`, `OBSTRUCTING_FIELD`.
  - `RUN_OUT`: Supports choosing which batter (`striker` or `non_striker`) was dismissed + completed runs.
  - `RETIRED_HURT`: Does not increment wicket count; prompts next batter.
- **Over & Strike Automation:**
  - Swap strike on odd physical runs completed (`runs_off_bat + extra_runs + overthrow_runs`).
  - Swap strike automatically at end of every completed legal over (`balls_in_over == balls_per_over`).
  - Track `last_over_bowler_id` to warn/prevent consecutive overs unless overridden.
- **Undo & Edit:**
  - **Undo Last Ball:** Marks latest active `ball_event` as `is_voided = True` and replays the entire event stream deterministically to produce the updated snapshot.
  - **Edit Previous Ball:** Inserts a replacement event with `replaces_event_id` (marking the original superseded) and replays — preserving full audit history and never corrupting totals, partnerships, bowler figures, or NRR.
- **Innings Break, Target, DLS & Super Over:**
  - Supports `revised_target` (DLS/custom) and `revised_overs`.
  - Automatically computes `required_runs`, `balls_remaining`, and `rrr` in chase innings.
  - Transitions cleanly to `INNINGS_BREAK`, `SUPER_OVER`, or `COMPLETED` with result text (e.g., `"Won by 18 runs"` / `"Won by 4 wickets"`).

## 6. Real-Time Fan-Out Architecture

```mermaid
flowchart LR
    M["Mobile Scorer Console (Expo)"] -->|"POST /scoring/matches/{id}/events (client_event_id)"| API["FastAPI Backend"]
    API -->|"Insert event + compute snapshot"| DB["PostgreSQL (Neon/Supabase)"]
    API -->|"Cache snapshot (optional)"| R["Redis (Upstash / In-Memory)"]
    API -->|"Publish snapshot"| HUB["SSE Hub (in-process async queues)"]
    HUB -->|"GET /scoring/matches/{id}/stream"| WEB["Web Live Scorecard (React)"]
    HUB -->|"GET /scoring/matches/{id}/stream"| SPEC["Mobile Spectator Screen"]
```

Using **Server-Sent Events (SSE)** instead of heavy WebSocket clusters minimizes free-tier connection overhead, works seamlessly behind Vercel/Render proxies, and reconnects automatically via browser `EventSource`.
