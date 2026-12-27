# Running Guide (`dps-cric-ops`)

Step-by-step instructions to run the **API (FastAPI)**, **Web App (React + Vite)**, and **Mobile App (Expo React Native)** locally.

---

## Prerequisites

- **Python** `3.11+` (`python --version`)
- **Node.js** `20+` and **npm** (`node --version`, `npm --version`)
- **Docker Desktop** (optional — only needed if running local PostgreSQL + Redis; you can also point `DATABASE_URL` directly to a Neon/Supabase free-tier Postgres database)
- **Expo Go** app on your phone (or Android Emulator / iOS Simulator) for the mobile app

---

## 1. Start Infrastructure (PostgreSQL + Optional Redis)

From the repository root:

```bash
docker compose -f infra/docker-compose.yml up -d
```

To verify containers are healthy:

```bash
docker compose -f infra/docker-compose.yml ps
```

> **Note:** `REDIS_URL` is optional. If you leave it blank in `apps/api/.env`, the API automatically falls back to in-memory locks, rate limiting, and snapshot caching.

---

## 2. Run the Backend API (`apps/api`)

Open a terminal in `apps/api`:

### Windows (PowerShell)
```powershell
cd apps/api
Copy-Item ../../infra/.env.example .env
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -e ".[dev]"
alembic upgrade head
python -m app.seed
uvicorn app.main:app --reload --host 0.0.0.0 --port 8000
```

### macOS / Linux (Bash)
```bash
cd apps/api
cp ../../infra/.env.example .env
python3 -m venv .venv
source .venv/bin/activate
pip install -e ".[dev]"
alembic upgrade head
python -m app.seed
uvicorn app.main:app --reload --host 0.0.0.0 --port 8000
```

### API URLs
- **Base API:** `http://localhost:8000/api/v1`
- **Health check:** `http://localhost:8000/api/v1/health`
- **Readiness check (Redis status):** `http://localhost:8000/api/v1/health/ready`
- **Swagger UI docs:** `http://localhost:8000/docs`

### Demo Accounts (created by `python -m app.seed`)
| Role | Tenant Slug | Email | Password |
|---|---|---|---|
| Club Owner | `demo-club` | `admin@demo-club.local` | `DemoPass123!` |
| Scorer | `demo-club` | `scorer@demo-club.local` | `DemoPass123!` |

### Run Backend Tests
```bash
cd apps/api
pytest -v
```

### Run Pre-Slot Reminder Worker (24h & 2h WhatsApp + FCM)
```bash
cd apps/api
python -m app.workers.reminders
```
> When `WHATSAPP_ACCESS_TOKEN` or `FCM_CREDENTIALS_JSON` are blank, notifications are safely recorded as `dry_run` in `notification_logs`.

---

## 3. Run the Web App (`apps/web`)

Open a **second** terminal in `apps/web`:

### Windows (PowerShell)
```powershell
cd apps/web
Copy-Item ../../infra/.env.web.example .env
npm install
npm run dev
```

### macOS / Linux (Bash)
```bash
cd apps/web
cp ../../infra/.env.web.example .env
npm install
npm run dev
```

Open **`http://localhost:5173`** in your browser.

### Web Scripts
```bash
npm test       # Run Vitest unit tests
npm run build  # Type-check with tsc and build production bundle in dist/
```

---

## 4. Run the Mobile App (`apps/mobile`)

Open a **third** terminal in `apps/mobile`:

### Windows (PowerShell)
```powershell
cd apps/mobile
Copy-Item ../../infra/.env.mobile.example .env
npm install
npx expo start
```

### macOS / Linux (Bash)
```bash
cd apps/mobile
cp ../../infra/.env.mobile.example .env
npm install
npx expo start
```

From the Expo CLI:
- Press **`a`** to open on an Android Emulator.
- Press **`i`** to open on an iOS Simulator (macOS).
- Scan the **QR code** with **Expo Go** on a physical phone.

> **Testing against your local API from a phone/emulator:**
> Replace `localhost` in `apps/mobile/.env` (`EXPO_PUBLIC_API_BASE_URL`):
> - **Android Emulator:** `http://10.0.2.2:8000/api/v1`
> - **Physical Phone (same Wi-Fi):** `http://<YOUR_LAN_IP>:8000/api/v1` (e.g. `http://192.168.1.10:8000/api/v1`)
> - **iOS Simulator:** `http://localhost:8000/api/v1`

---

## 5. Run Everything From the Repo Root (Shortcuts)

After installing dependencies in each workspace:

```bash
npm run contracts:typecheck   # Type-check shared contracts
npm run web:dev               # Start web dev server
npm run web:test              # Run web Vitest tests
npm run web:build             # Build web production bundle
npm run mobile:start          # Start Expo dev server
```

---

## 6. Quick Troubleshooting

- **`alembic upgrade head` fails to connect:** Make sure Docker Postgres is running (`docker compose -f infra/docker-compose.yml ps`) or update `DATABASE_URL` in `apps/api/.env` to your Neon/Supabase connection string.
- **CORS error in browser:** Verify `CORS_ORIGINS` in `apps/api/.env` includes `http://localhost:5173`.
- **Port already in use:** Change the port with `--port 8001` (API) or update `apps/web/vite.config.ts` (Web).
- **Stop Docker services:**
  ```bash
  docker compose -f infra/docker-compose.yml down
  ```
