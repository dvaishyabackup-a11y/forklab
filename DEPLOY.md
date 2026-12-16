# ForkLab — Free Zero-Laptop Deployment Guide (Android APK + GCP Cloud Run)

Follow these 4 steps once (~10 minutes total). After this, **ForkLab** runs 24/7 on your Android phone over 5G/Wi-Fi with your laptop completely off—at **₹0/month** on free tiers.

---

## Step 1: Create Free PostgreSQL on Neon (~1 min)
1. Go to [neon.tech](https://neon.tech) and create a free project (pick **AWS Asia Pacific (Singapore)** or **Mumbai**).
2. Copy the PostgreSQL connection string (`DATABASE_URL`):
   ```text
   postgres://<user>:<password>@<host>.neon.tech/neondb?sslmode=require
   ```
   *(You do **not** need to run SQL manually—ForkLab automatically creates all 9 tables and seeds all 36 Indian/global ingredients on first boot!)*

---

## Step 2: (Optional) Create Free Redis on Upstash (~1 min)
1. Go to [upstash.com](https://upstash.com) → Create a free Redis database (Mumbai region).
2. Copy the TLS URL (`REDIS_URL`, starts with `rediss://...`).
   *(Note: On GCP Cloud Run free tier, ForkLab automatically detects `K_SERVICE` and runs Reel imports safely inline so scale-to-zero never drops a job or burns idle Redis polling quota.)*

---

## Step 3: Deploy Go Backend to Google Cloud Run (Mumbai, Free Tier) (~3 mins)
1. Install the Google Cloud CLI (`gcloud`) or open **Google Cloud Shell** directly in your browser at [console.cloud.google.com](https://console.cloud.google.com).
2. Run this single command inside the `forklab` repo:
   ```bash
   gcloud run deploy forklab-api \
     --source ./backend \
     --region asia-south1 \
     --allow-unauthenticated \
     --set-env-vars "ENV=production,AUTO_MIGRATE=true,DATABASE_URL=<YOUR_NEON_DATABASE_URL>,REDIS_URL=<YOUR_UPSTASH_REDIS_URL>,GEMINI_API_KEY=<OPTIONAL_GEMINI_KEY>"
   ```
3. Cloud Run prints your permanent public HTTPS URL, e.g.:
   ```text
   https://forklab-api-xxxxxxxxxx-el.a.run.app
   ```
4. Verify it's live by opening `https://forklab-api-xxxxxxxxxx-el.a.run.app/healthz` — you should see `{"status":{"postgres":"ok","redis":"ok"}}`!

---

## Step 4: Build & Install the Real Android `.apk` on Your Phone (~5 mins)
1. Open `mobile/eas.json` and replace `https://REPLACE_WITH_YOUR_CLOUD_RUN_URL` with your Cloud Run URL from Step 3.
2. Create a free Expo account at [expo.dev](https://expo.dev) and run:
   ```bash
   cd mobile
   npx eas-cli login
   npx eas-cli build -p android --profile preview
   ```
3. When the cloud build finishes (~6–8 mins), Expo shows a **QR code & download link**.
4. Scan the QR code on your Android phone → download **`forklab.apk`** → tap **Install** (allow "Install from unknown sources" for your browser if Android prompts).
5. Tap the **ForkLab** icon on your Android home screen — you're live!

> **Bonus Tip:** Even without rebuilding the `.apk`, you can always change or test your backend URL anytime inside the app's **Settings** tab.
