# LensChoose Brand Media Worker (Backblaze B2 Private Bucket)

This Worker is **intentionally isolated** from `cloudflare-worker/` (`lenschoose-notifications`) so push notifications, scheduled staff registration recovery, and ledgers are never affected.

## Verified Free-Tier Setup (No Credit/Debit Card Required)

### 1. Create a Backblaze B2 Account & Private Bucket
1. Sign up at https://www.backblaze.com/cloud-storage (no credit/debit card required for private buckets).
2. In **B2 Cloud Storage → Buckets**, click **Create a Bucket**:
   - Name: e.g. `lenschoose-brand-media`
   - Files in Bucket: **Private** (mandatory — never select Public)
   - Default Encryption: **Enable**
   - Object Lock: Disabled
3. Copy the **Bucket ID** and **Bucket Name**.

### 2. Configure Bucket CORS (for direct HTTP Range video seeking)
In your private bucket settings, add a CORS rule allowing:
- `allowedOrigins`: your web origins + `https://localhost` + `http://localhost`
- `allowedHeaders`: `["range"]`
- `allowedOperations`: `["b2_download_file_by_name"]`
- `exposeHeaders`: `["content-range", "accept-ranges", "content-length"]`
- `maxAgeSeconds`: `3600`

### 3. Create a Restricted Application Key
In **Account → Application Keys → Add a New Application Key**:
- Name: `lenschoose-media-worker`
- Allow access to Bucket(s): **Select ONLY `lenschoose-brand-media`**
- Type of Access: **Read and Write**
- File name prefix: `brand-media/`
- Copy **`keyID`** and **`applicationKey`** immediately (shown once).

### 4. Set Daily Caps & Alerts
In **Account → Caps & Alerts**:
- Set daily storage/download cap alerts at **75% and 100%** so unexpected usage cannot create surprise charges.

### 5. Configure Worker Secrets (after approval to deploy)
From `D:\Afrith\Projects\LensChoose\cloudflare-worker-media`:
```powershell
npx wrangler secret put B2_KEY_ID
npx wrangler secret put B2_APPLICATION_KEY
npx wrangler secret put B2_BUCKET_ID
npx wrangler secret put B2_BUCKET_NAME
npx wrangler secret put FIREBASE_SERVICE_ACCOUNT_JSON
```
Never commit any secret to Git, `.env`, frontend code, or the APK.

### 6. Deploy (ONLY after explicit approval)
```powershell
npx wrangler deploy
```
Then set `VITE_BRAND_MEDIA_ENDPOINT` in your build environment to the deployed Worker URL (e.g. `https://lenschoose-media.<subdomain>.workers.dev`).

## Endpoints
- `GET /health` — status check (no auth, no secrets returned).
- `POST /media/upload` — **Admin only**; streams body directly to private B2 bucket (≤10 MiB images, ≤50 MiB MP4 videos, 30 uploads/hour/admin).
- `GET /media/sign?mediaId=<id>` — **Admin or Approved Staff**; returns a 5-minute prefix-scoped B2 download URL supporting native HTTP `Range` seeking.
- `GET /media/stream/:mediaId` — **Admin or Approved Staff**; proxies B2 stream with HTTP `Range` passthrough (zero full-file buffering).
- `DELETE /media/:mediaId` — **Admin only**; deletes all file versions for that `storagePath` inside the private bucket.
