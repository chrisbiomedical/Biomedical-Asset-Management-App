# BioTrack Deployment Guide

BioTrack (`biotrack-cmms`) builds into a standalone Progressive Web App backed by Cloud Firestore (`encouraging-webbing-b4cnq`) and can be deployed via Node.js/Docker, Google Cloud Run, or Firebase Hosting.

## 1. Pre-Deployment Verification

Run TypeScript validation, unit/integration tests, and the production build in one command:

```bash
npm run verify
```

This generates the production bundle, Workbox service worker (`dist/sw.js`), and Web App Manifest (`dist/manifest.webmanifest`).

## 2. Option A — Deploy to Firebase Hosting & Firestore

1. Install and authenticate the Firebase CLI:
   ```bash
   npm install -g firebase-tools
   firebase login
   ```
2. Build and deploy both Hosting and Firestore Security Rules (`firebase.json` + `.firebaserc` are preconfigured for project `encouraging-webbing-b4cnq`):
   ```bash
   npm run build
   firebase deploy --only hosting,firestore:rules
   ```

## 3. Option B — Deploy as a Node.js App (`npm start`)

```bash
npm ci
npm run build
PORT=3000 npm start
```

- Health check endpoint: `GET /api/health`
- Portable desktop ZIP download: `GET /api/download/desktop-package`
- Optional local workstation disk database (`./biotrack-data/biotrack-database.json`): set `BIOTRACK_LOCAL_DB=true`
- Serves `dist/` with immutable asset caching, `no-cache` PWA service-worker headers, and SPA deep-link fallback.

## 4. Option C — Deploy via Docker / Google Cloud Run

```bash
docker build -t biotrack-cmms .
docker run -p 3000:3000 biotrack-cmms
```

Or deploy directly to Cloud Run:

```bash
gcloud run deploy biotrack-cmms \
  --source . \
  --project encouraging-webbing-b4cnq \
  --region asia-southeast1 \
  --port 3000 \
  --allow-unauthenticated
```

## 5. Offline Desktop Package & Browser App Installation (PWA)

Users can click **Download App** in the top header (or **Download Software** in the sidebar) to:

- **Download Standalone Desktop Software (`BioTrack-Desktop-Standalone.zip`)**: Extract on Windows (`Start-BioTrack.bat`), macOS (`Start-BioTrack.command`), or Linux (`start-biotrack.sh`) to run BioTrack completely offline in a dedicated desktop window with local hard-drive persistence (`./biotrack-data/biotrack-database.json`).
- **Install Browser App (PWA)**: Install directly onto Windows, macOS, Android, or iOS Safari with Workbox offline caching enabled.

