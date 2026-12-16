# ForkLab — ₹0 / Zero-Card Friends Beta Deployment Guide

Run **ForkLab** for yourself and 5–20 friends completely free (no credit card required, no local laptop setup required).

---

## Architecture (₹0/month)
- **Database:** [Neon](https://neon.tech) Free Postgres (auto-migrates all tables + 36 Indian/global ingredients on first boot)
- **Go API + AI Proxy:** [Render](https://render.com) Free Docker Web Service (handles accounts, per-user isolation, and server-side Gemini 2.0 Flash with 15 scans/user/day rate limit)
- **Android APK:** Built automatically in GitHub Actions (`.github/workflows/build-android-apk.yml`) and published to GitHub Releases (`latest-apk/forklab.apk`, ~30 MB)

---

## Step 1: Deploy Go API to Render (No Credit Card, ~3 mins)
1. Sign in to [render.com](https://render.com) with GitHub → **New +** → **Web Service** → select your `forklab` repo.
2. Settings:
   - **Root Directory:** `backend`
   - **Language / Runtime:** `Docker`
   - **Instance Type:** `Free`
3. Add these **Environment Variables**:
   - `ENV` = `production`
   - `K_SERVICE` = `render` *(tells ForkLab to run Reel imports inline without needing Redis)*
   - `AUTO_MIGRATE` = `true`
   - `AUTH_REQUIRED` = `true`
   - `DATABASE_URL` = *your Neon Postgres connection string*
   - `JWT_SECRET` = *any long random 32+ character string*
   - `GEMINI_API_KEY` = *your free key from [aistudio.google.com](https://aistudio.google.com/app/apikey)*
   - `AI_DAILY_LIMIT` = `15`
4. Click **Deploy Web Service**. Once live, open `https://<your-service>.onrender.com/healthz` — you should see `{"status":{"postgres":"ok","redis":"disabled"}}`.

---

## Step 2: Point the Android App at Your Friends Beta Server
You have two easy options:
- **Zero rebuild:** Open ForkLab on Android → **Settings** → switch to **Friends Beta Cloud** → paste `https://<your-service>.onrender.com` → **Save & Test Server** → **Create Account**.
- **Pre-configured APK for friends:** In your GitHub repo → **Settings → Secrets and variables → Actions → Variables** → add `EXPO_PUBLIC_API_URL` = `https://<your-service>.onrender.com` and re-run **Build Android APK**. Every friend who installs `forklab.apk` will default straight to your Friends Beta server with zero setup.

---

## Optional: Permanent Android Signing Key (Smooth Upgrades)
If you want future APK updates to install right over the existing app without uninstalling first, generate a keystore once and add 4 GitHub **Repository Secrets**:
```bash
keytool -genkeypair -v -storetype PKCS12 -keystore release.keystore \
  -alias forklab -keyalg RSA -keysize 2048 -validity 10000
base64 -w0 release.keystore
```
Add GitHub Actions secrets:
- `ANDROID_KEYSTORE_BASE64`
- `ANDROID_KEYSTORE_PASSWORD`
- `ANDROID_KEY_ALIAS` (`forklab`)
- `ANDROID_KEY_PASSWORD`
