# Arthly Automated Deployment & OTA Update Guide

## Daily Workflow (After One-Time Setup)
1. Make changes in Antigravity.
2. Commit & push to `main`:
   ```powershell
   git add .
   git commit -m "Describe your change"
   git push origin main
   ```
3. **Automatic results**:
   - **`backend/**` changes** → GitHub Actions runs Alembic head check + `pytest` (`.github/workflows/backend-ci.yml`), Render auto-deploys `backend/Dockerfile` (`alembic upgrade head && uvicorn`), and CI polls `https://arthly-vqnn.onrender.com/health`.
   - **`mobile/app/**` or `mobile/src/**` JS/UI/AI changes** → GitHub Actions type-checks and publishes an **EAS OTA Update** to `preview` and `production` branches (`.github/workflows/mobile-ota-update.yml`). Installed apps download updates silently in the background and apply them safely on the next restart.

## One-Time Setup (Required Once)
1. **Add `EXPO_TOKEN` in GitHub** (enables automatic mobile OTA publishing):
   - Visit https://expo.dev/settings/access-tokens → create a token.
   - GitHub Repo → **Settings → Secrets and variables → Actions → New repository secret**:
     - Name: `EXPO_TOKEN`
     - Value: your Expo access token
2. **Confirm Render Auto-Deploy is ON**:
   - Render Dashboard → your backend service → **Settings → Auto-Deploy: Yes**, Branch: `main`, Root Directory: `backend`, Health Check Path: `/health`.
   - Existing environment variables (`DATABASE_URL`, `JWT_SECRET_KEY`, `CORS_ORIGINS`) and Neon DB data remain untouched.
3. **One-time APK rebuild for new native modules** (`expo-speech`, `expo-notifications`, `expo-device`, `runtimeVersion: "1.6.0"`):
   ```powershell
   cd mobile
   eas build --platform android --profile preview
   ```
   After installing this `1.6.0` build once, future JS/UI/AI updates arrive automatically via **EAS Update** without rebuilding the APK.

## When a Full APK Rebuild Is Still Required
OTA updates **cannot** deliver native changes. Rebuild with `eas build` only when changing:
- Native dependencies in `mobile/package.json`
- Android permissions / plugins / `runtimeVersion` in `mobile/app.json`
- Kotlin/Java files under `mobile/android/**`
- Expo SDK upgrades
