# ForkLab — ₹0 / Zero-Card Friends Beta Deployment Guide

Run **ForkLab** for yourself and 5–20 friends completely free (no credit card required, no local laptop setup required).

---

## Architecture (₹0/month)
- **Database:** [Neon](https://neon.tech) Free Postgres (auto-migrates all tables + 36 Indian/global ingredients on first boot)
- **Go API + AI Proxy:** [Vercel](https://vercel.com) Hobby Free Tier (native Go runtime, no credit card, instant cold starts, 15 Gemini AI scans/user/day)
- **Android APK:** Built automatically in GitHub Actions (`.github/workflows/build-android-apk.yml`) and published to GitHub Releases (`latest-apk/forklab.apk`, ~33 MB)

---

## Step 1: Deploy Go API to Vercel (No Credit Card, ~2 mins)
1. Sign in to [vercel.com](https://vercel.com) with GitHub → **Add New… → Project** → import `forklab`.
2. Click **Edit** next to **Root Directory** and select **`backend`**.
3. Framework Preset auto-detects **Go** (via `backend/vercel.json` + `cmd/api/main.go`).
4. Expand **Environment Variables** and paste your `.env` values:
   - `ENV` = `production`
   - `AUTO_MIGRATE` = `true`
   - `AUTH_REQUIRED` = `true`
   - `DATABASE_URL` = *your Neon Postgres pooler URL*
   - `JWT_SECRET` = *any long random 32+ character string*
   - `GEMINI_API_KEY` = *your free key from [aistudio.google.com](https://aistudio.google.com/app/apikey)*
   - `AI_DAILY_LIMIT` = `15`
5. Click **Deploy**. Once live, open `https://<your-app>.vercel.app/healthz` — you should see `{"status":{"postgres":"ok","redis":"disabled"}}`.

---

## Step 2: Point the Android App at Your Friends Beta Server
- **Instant (no rebuild):** Open ForkLab → **Settings** → switch to **Friends Beta Cloud** → paste `https://<your-app>.vercel.app` → **Save & Test Server** → **Create Account**.
- **Pre-configured APK for friends:** In GitHub → **Settings → Secrets and variables → Actions → Variables** → add `EXPO_PUBLIC_API_URL` = `https://<your-app>.vercel.app` and re-run **Build Android APK**. Every friend who installs `forklab.apk` will land straight on your Friends Beta server with zero setup.
