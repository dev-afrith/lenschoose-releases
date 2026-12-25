# LensChoose Free-Tier FCM Push Worker

Zero-cost Cloudflare Worker (Spark-compatible) for sending FCM HTTP v1 push notifications without exposing Firebase Service Account credentials in the APK or public GitHub repository.

## Free-Tier Setup Steps

1. **Create a Minimum-Privilege Firebase Service Account**:
   - In Google Cloud Console for `pristine-charger-3drm3` → **IAM & Admin → Service Accounts**, create a service account (e.g., `lenschoose-fcm-sender`).
   - Grant **only**:
     - `Firebase Cloud Messaging API Admin` (or `roles/firebasecloudmessaging.admin`)
     - `Cloud Datastore User` (or custom read-only Firestore + `fcmTokens` delete permission)
     - `Firebase Authentication Viewer` (`roles/firebaseauth.viewer`) for the recovery sweep's read-only `firebaseauth.users.get` permission
   - Create and download a JSON key locally (never commit or upload it).

2. **Deploy Worker to Cloudflare (Free Tier)**:
   ```powershell
   cd d:\Afrith\Projects\LensChoose\cloudflare-worker
   npx wrangler login
   npx wrangler secret put FIREBASE_CLIENT_EMAIL
   npx wrangler secret put FIREBASE_PRIVATE_KEY
   npx wrangler deploy
   ```

3. **Connect Frontend Build**:
   - Set `VITE_FCM_WORKER_URL=https://lenschoose-fcm-worker.<your-subdomain>.workers.dev` in `.env.local` before building the APK.

## Automatic staff-registration recovery

The scheduled recovery uses the existing Worker and Firebase project; it does not require Cloud Functions or a Firebase plan change. It scans one Firebase Auth page (up to 1,000 accounts) each hour and handles at most 10 eligible accounts per run. Eligible accounts must be verified Google identities created on or after the configured rollout timestamp. Profiles are created only as `role: user` and `approvalStatus: pending`, using Firestore create-only preconditions plus an atomic recovery ledger.

Before a future Worker deployment, set `REGISTRATION_RECOVERY_START_AT` in `wrangler.toml` to the UTC time the recovery is enabled. Leaving it blank disables recovery. Do not set it to an earlier date to sweep historical missing profiles; for those, a missing record cannot distinguish a failed first registration from an old intentional deletion. Grant only the read-only Firebase Authentication Viewer role for Auth enumeration; the existing Firestore service permission is used for create-only profile/ledger writes. Store the service-account key only as Cloudflare Worker secrets. This repository change does not deploy the Worker or change production data.

For an intentional physical profile removal through a client, create `staffRegistrationTombstones/{uid}` and delete `users/{uid}` in the same authenticated admin batch. Firestore rules now reject delete-only writes from older APKs and reject later client profile creation while a tombstone exists. Firebase Console and Admin SDK operations bypass Firestore rules, so those operators must also create the tombstone explicitly. Existing rejected/revoked/approved profiles are never changed by recovery.

The one-hour cron is deliberate: Cloudflare documents a 15-minute Cron CPU allowance at hourly-or-slower intervals, versus 10 ms for intervals under one hour. On the Free Worker plan this is 24 runs/day. The Worker retries transient API/network failures in-run and resumes its Auth-page cursor at the next hourly run after persistent failure.
