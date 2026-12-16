# ForkLab — Git for Recipes, Macros & Kitchen R&D

A personal culinary R&D lab where you import recipes from Instagram Reels (or scratch), branch and diff your tweaks like Git, auto-calculate macros & INR cost per plate, and track whole-day nutrition.

## Tech Stack
- **Native Phone App (`mobile/`):** React Native + Expo (SDK 58, Expo Router, TypeScript) — Android & iOS
- **Web App (`frontend/`):** Next.js (App Router, TypeScript, Vanilla CSS)
- **Backend & Async Worker (`backend/`):** Go (`chi`, `pgx/v5`, `go-redis/v9`, concurrent Redis worker pool, `slog`)
- **Database & Queue:** PostgreSQL 16 (`pg_trgm` fuzzy search + `JSONB`) & Redis 7
- **Cloud Ready:** Docker Compose (local) → GCP Cloud Run or Compute Engine VM + GCS

## Quick Start (Local)

```bash
# 1. Start PostgreSQL 16 (auto-runs schema + 36 Indian/global ingredients) & Redis 7
make db-up

# 2. Run Go unit tests
make test

# 3. Start the Go API + Redis Reel worker on :8080
make api-run

# 4a. Run the Native Phone App on your Android/iPhone (scan QR with Expo Go)
make mobile-start

# 4b. Or run the Web App on :3000
make web-dev
```

> **Testing on your physical phone:** Open the **Settings** tab inside ForkLab on your phone and enter your laptop's Wi-Fi IP (`http://<your-lan-ip>:8080`) or your deployed GCP Cloud Run URL, then tap **Save & Test /healthz**. To build an installable Android `.apk`, run `cd mobile && npx eas-cli build -p android --profile preview`.

## Full API Surface

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/healthz` | Checks PostgreSQL & Redis connectivity |
| `GET` / `POST` | `/api/v1/ingredients` | Fuzzy search (`pg_trgm`) or add canonical ingredients |
| `POST` | `/api/v1/recipes/preview` | Live dry-run macro & INR cost calculator |
| `GET` / `POST` | `/api/v1/dishes` | List dishes (`?status=...&fits_remaining=true`) or create dish + `v1.0` |
| `GET` | `/api/v1/dishes/{dishID}` | Dish detail, branches, and commit history |
| `POST` | `/api/v1/dishes/{dishID}/branches` | Fork a new experiment branch (`high-protein`, `cafe-style`) |
| `POST` | `/api/v1/dishes/{dishID}/versions` | Commit an immutable version & advance branch HEAD |
| `GET` | `/api/v1/dishes/{dishID}/diff?from=&to=` | Git-style diff with ingredient, step, macro & cost deltas |
| `GET` | `/api/v1/versions/{versionID}?servings=4` | View version with optional live serving scaler |
| `GET` / `POST` | `/api/v1/versions/{versionID}/cook-logs` | Post-cook tasting notes, ratings & flavor sliders |
| `GET` / `POST` / `DELETE` | `/api/v1/daily-logs` | Whole-day macro tracking (recipe snapshots + quick-add + 7d trend) |
| `GET` / `PUT` | `/api/v1/user/targets` | Daily calorie, protein, carb & fat targets |
| `POST` / `GET` | `/api/v1/imports/reel`, `/api/v1/imports/{jobID}` | Async Instagram Reel import via Redis worker |

## Deploying to Google Cloud (GCP)

### Option A: Cloud Run (Serverless, ~₹0/mo free tier)
1. Provision free-tier **Neon/Supabase** PostgreSQL (run `backend/migrations/001_init.sql` & `002_seed_ingredients.sql`) and **Upstash** Redis.
2. Deploy `backend/` directly from source or Docker image:
   ```bash
   gcloud run deploy forklab-api \
     --source ./backend \
     --region asia-south1 \
     --allow-unauthenticated \
     --set-env-vars DATABASE_URL=...,REDIS_ADDR=...,GEMINI_API_KEY=...
   ```
3. Deploy `frontend/` to Vercel with `API_INTERNAL_URL=https://<your-cloud-run-url>`.

### Option B: Google Compute Engine VM (Hands-on Linux + Docker)
1. Spin up an `e2-micro` (Always Free in US regions) or `e2-small` VM in `asia-south1`.
2. Install Docker + Docker Compose, copy `.env`, and run `docker compose up -d --build`.
3. Put **Caddy** in front of `:8080` for automatic Let's Encrypt HTTPS.
