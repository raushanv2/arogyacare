# $0/Month Free-Tier MVP Deployment Guide

Deploy the **ArogyaCare Clinic Management Application** (Angular 18 Web + Cordova Android APK + Express/Prisma/Socket.io API + PostgreSQL + S3 Object Storage) for **$0/month**:

| Layer | Free Provider | Purpose |
| :--- | :--- | :--- |
| **PostgreSQL** | **Neon** or **Supabase** (Free Tier) | Pooled (`DATABASE_URL`) + Direct (`DIRECT_URL`) connections |
| **Object Storage** | **Supabase Storage S3** / **Cloudflare R2** | Persistent storage for lab reports, e-Rx PDFs & GST invoices |
| **Backend API** | **Render** (Free Web Service) | Node.js + Express + Prisma + Socket.io (`/api/health`) |
| **Web Frontend** | **Firebase Hosting** (Spark Free Plan) | Static Angular 18 SPA calling Render API directly |
| **Android Mobile** | **Apache Cordova** | `app-debug.apk` pointing to live HTTPS Render API |

---

## Step 1: Provision PostgreSQL & S3 Storage (Neon / Supabase)

1. **PostgreSQL (`DATABASE_URL` & `DIRECT_URL`):**
   - **Supabase:** Go to *Project Settings -> Database -> Connection String*:
     - `DATABASE_URL`: Transaction Pooler URI (`port 6543`, `?pgbouncer=true&connection_limit=1`).
     - `DIRECT_URL`: Direct Connection URI (`port 5432`) used by `prisma migrate deploy`.
   - **Neon:** Copy both the **Pooled** (`-pooler`) URI for `DATABASE_URL` and the **Direct** URI for `DIRECT_URL`.
2. **S3-Compatible Object Storage (Supabase Storage S3):**
   - Create a private bucket named `clinic-documents` in Supabase Storage.
   - Under *Storage Settings -> S3 Access Keys*, create an access key pair and note:
     - `S3_ENDPOINT`: `https://<project-ref>.supabase.co/storage/v1/s3`
     - `S3_REGION`: your Supabase region (e.g. `ap-south-1`)
     - `S3_BUCKET`: `clinic-documents`
     - `S3_ACCESS_KEY` & `S3_SECRET_KEY`

---

## Step 2: Deploy Backend API on Render (Free Web Service)

1. Push your repository to GitHub/GitLab.
2. In Render Dashboard, click **New -> Blueprint** and select this repository (`render.yaml` is at the root).
3. Set the required environment variables in Render:
   - `DATABASE_URL` (pooled PostgreSQL URI)
   - `DIRECT_URL` (direct PostgreSQL URI)
   - `CORS_ORIGIN`: `https://<your-firebase-id>.web.app,https://<your-firebase-id>.firebaseapp.com,http://localhost:4200,http://localhost,file://`
   - `STORAGE_PROVIDER=s3`
   - `S3_ENDPOINT`, `S3_REGION`, `S3_BUCKET`, `S3_ACCESS_KEY`, `S3_SECRET_KEY`, `S3_FORCE_PATH_STYLE=true`
4. Render automatically runs `prisma generate`, `prisma migrate deploy`, builds the API, and verifies `/api/health` (`{ status: "ok", db: "connected" }`).
5. Optional: Run the seed script once against your cloud DB from your local machine (`DATABASE_URL="..." DIRECT_URL="..." npm run prisma:seed`).
6. *(Optional Tip)*: Configure a free uptime ping (e.g., UptimeRobot every 14 mins on `https://<your-render-app>.onrender.com/api/health`) to reduce cold starts during clinic hours.

---

## Step 3: Deploy Web Frontend to Firebase Hosting (Spark Plan)

1. Update the live Render URL in:
   - `apps/web-mobile/src/environments/environment.prod.ts`
   - `apps/web-mobile/src/environments/environment.cordova.ts`
2. Update `.firebaserc` with your Firebase Project ID.
3. Install Firebase CLI and deploy:
   ```bash
   npm install -g firebase-tools
   firebase login
   npm run deploy:web
   ```

---

## Step 4: Build Android APK with Apache Cordova

1. **Prerequisites:** Node.js 20+, Java JDK 17/21, Android SDK (`ANDROID_HOME` + `platform-tools` + `build-tools`), Gradle, and Cordova CLI (`npm install -g cordova`).
2. **Firebase Push Notifications (`google-services.json`):**
   - `@havesource/cordova-plugin-push` requires your Firebase Android config file for package ID `in.arogyacare.clinic`.
   - Download `google-services.json` from Firebase Console and place it at:
     `apps/web-mobile/platforms/android/app/google-services.json`
   - *(Optional)* If you want to build an APK without FCM push notifications first, run:
     `cd apps/web-mobile && cordova plugin remove @havesource/cordova-plugin-push`
3. **One-time platform initialization inside `apps/web-mobile`:**
   ```bash
   cd apps/web-mobile
   cordova platform add android
   ```
4. **Build Angular Cordova bundle (`www/`) and generate `app-debug.apk`:**
   ```bash
   npm run build:apk
   ```
5. Locate the generated APK at:
   `apps/web-mobile/platforms/android/app/build/outputs/apk/debug/app-debug.apk`

---

## Environment Variable Checklist (Render)

- [ ] `NODE_ENV=production`
- [ ] `DATABASE_URL` (pooled connection string)
- [ ] `DIRECT_URL` (direct connection string)
- [ ] `JWT_SECRET` (auto-generated in `render.yaml`)
- [ ] `JWT_REFRESH_SECRET` (auto-generated in `render.yaml`)
- [ ] `COOKIE_SECURE=true` & `COOKIE_SAME_SITE=none`
- [ ] `CORS_ORIGIN` (Firebase Hosting URLs + `http://localhost` + `file://`)
- [ ] `STORAGE_PROVIDER=s3`
- [ ] `S3_ENDPOINT`, `S3_REGION`, `S3_BUCKET`, `S3_ACCESS_KEY`, `S3_SECRET_KEY`, `S3_FORCE_PATH_STYLE=true`
