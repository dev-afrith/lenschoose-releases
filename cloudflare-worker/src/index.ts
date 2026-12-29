import { KRISHNA_LOGO_BASE64 } from './logoData';
import {
  recoverStaffRegistration,
  type AuthRegistrationCandidate,
} from './registration-recovery';
import {
  type BatchableToken,
  DEFAULT_MAX_TOKENS_PER_BATCH,
  planTokenBatch,
  shortTokenKey,
} from './delivery-batcher';
import {
  BLOCKED_RELEASE_VERSION_CODES,
  buildFcmMessage,
  buildInvalidTokenDeactivationWrites,
  computeReleaseNextCursor,
  type FcmPayloadMode,
  type InvalidTokenTarget,
  isHybridPayloadEnabled,
  parseRetryAfterMs,
  sanitizeLogError,
  sanitizeLogText,
} from './fcm-payload';
import {
  classifyFcmDeliveryOutcome,
  type EligibleUserRecord,
  type FcmDeliveryOutcome,
  isClaimConflictError,
  isDeviceEligibleForUpdate,
  isRecipientEligible,
  OCCASION_FCM_TTL_SECONDS,
  runOccasionNotificationSweep,
  validateOccasionSimulationRequest,
  type OccasionSimulationInput,
} from './occasion-scheduler';

const KRISHNA_LOGO_URL = 'https://lenschoose-notifications.afrith15.workers.dev/krishna-logo.png';

/**
 * Free-Tier Cloudflare Worker for LensChoose FCM HTTP v1 Push Notifications.
 *
 * Security guarantees:
 * 1. Verifies caller's Firebase Auth ID Token (RS256 signature, issuer, audience, expiry, email_verified)
 *    against Google's public JWKs via Web Crypto API.
 * 2. Authorizes caller server-side against Firestore (bootstrapped admin email or /admins/{uid}).
 * 3. Validates /notifications/{notificationId} exists and was created by callerUid.
 * 4. Validates each recipientUid is currently approved in /users/{uid} (or /admins/{uid}).
 * 5. Enforces per-notification deduplication and per-admin rate limiting (10 sends / minute) via Cache API.
 * 6. Uses Service Account secrets stored strictly in Cloudflare Worker Secrets to mint OAuth2 tokens
 *    and send FCM HTTP v1 messages with Android tap-navigation payload (`data.notificationId`).
 */

export interface Env {
  FIREBASE_PROJECT_ID: string;
  FIREBASE_DATABASE_ID: string;
  FIREBASE_SERVICE_ACCOUNT_JSON?: string;
  FIREBASE_CLIENT_EMAIL?: string;
  FIREBASE_PRIVATE_KEY?: string;
  RELEASE_TRIGGER_SECRET?: string;
  RELEASE_NOTIFY_ALLOWED_UIDS?: string;
  RELEASE_NOTIFY_ALLOWED_TOKEN_IDS?: string;
  REGISTRATION_RECOVERY_START_AT?: string;
  ALLOW_LIVE_OCCASION_SIMULATION?: string;
  FCM_HYBRID_PAYLOAD_ENABLED?: string;
}

interface ExecutionContextLike {
  waitUntil(promise: Promise<unknown>): void;
}

interface ScheduledControllerLike {
  scheduledTime: number;
  cron: string;
}

interface JwkKey {
  kid: string;
  kty: string;
  alg?: string;
  n: string;
  e: string;
}

interface VerifiedFirebaseToken {
  uid: string;
  email: string;
  email_verified: boolean;
}

interface SendRequestBody {
  notificationId: string;
  title: string;
  message: string;
  recipientUids: string[];
  type?: string;
  feedbackId?: string;
}

interface FeedbackNotifyBody {
  feedbackId: string;
  notificationId?: string;
}

interface ReleaseNotifyBody {
  versionName: string;
  versionCode: number;
  releaseUrl?: string;
  sha256?: string;
  title?: string;
  message?: string;
  cursor?: number;
}

interface OfficialNotifyBody {
  notificationId?: string;
  title: string;
  message: string;
  recipientUids?: string[];
  targetType?: 'all' | 'selected';
}

const GOOGLE_JWK_URL =
  'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';
const MAX_RECIPIENTS = 500;
const RATE_LIMIT_PER_MIN = 10;
const RECOVERY_MAX_CANDIDATES_PER_RUN = 2;
const RECOVERY_STATE_PATH = 'registrationRecoveryState/scheduler';

let cachedJwks: { keys: JwkKey[]; expiresAt: number } | null = null;
let cachedOAuth: { token: string; expiresAt: number } | null = null;

async function fetchWithTransientRetry(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  let lastError: unknown;
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      const response = await fetch(input, init);
      if (![408, 429, 500, 502, 503, 504].includes(response.status) || attempt === 3) {
        return response;
      }
      const retryAfter = Number(response.headers.get('Retry-After'));
      const delay = Number.isFinite(retryAfter) && retryAfter > 0
        ? Math.min(retryAfter * 1000, 8000)
        : 250 * 2 ** attempt;
      await new Promise((resolve) => setTimeout(resolve, delay));
    } catch (error) {
      lastError = error;
      if (attempt === 3) throw error;
      await new Promise((resolve) => setTimeout(resolve, 250 * 2 ** attempt));
    }
  }
  throw lastError instanceof Error ? lastError : new Error('Transient request retries exhausted');
}

function corsHeaders() {
  return {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Authorization, Content-Type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
  };
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json',
      ...corsHeaders(),
    },
  });
}

function base64UrlToUint8Array(b64url: string): Uint8Array<ArrayBuffer> {
  const b64 = b64url.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(b64url.length / 4) * 4, '=');
  const raw = atob(b64);
  const buf = new ArrayBuffer(raw.length);
  const arr = new Uint8Array(buf);
  for (let i = 0; i < raw.length; i++) {
    arr[i] = raw.charCodeAt(i);
  }
  return arr;
}

function uint8ArrayToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

async function getGoogleJwks(): Promise<JwkKey[]> {
  const now = Date.now();
  if (cachedJwks && cachedJwks.expiresAt > now) {
    return cachedJwks.keys;
  }
  const res = await fetch(GOOGLE_JWK_URL);
  if (!res.ok) {
    throw new Error('Failed to fetch Google public JWKs');
  }
  const data = (await res.json()) as { keys?: JwkKey[] };
  const keys = data.keys ?? [];
  cachedJwks = { keys, expiresAt: now + 3600_000 };
  return keys;
}

async function verifyFirebaseIdToken(
  idToken: string,
  projectId: string,
): Promise<VerifiedFirebaseToken> {
  const parts = idToken.split('.');
  if (parts.length !== 3) {
    throw new Error('Malformed JWT');
  }
  const [headerB64, payloadB64, sigB64] = parts;
  const header = JSON.parse(new TextDecoder().decode(base64UrlToUint8Array(headerB64))) as {
    alg?: string;
    kid?: string;
  };
  if (header.alg !== 'RS256' || !header.kid) {
    throw new Error('Unsupported JWT algorithm or missing kid');
  }

  const keys = await getGoogleJwks();
  const jwk = keys.find((k) => k.kid === header.kid);
  if (!jwk) {
    throw new Error('Matching JWK not found');
  }

  const cryptoKey = await crypto.subtle.importKey(
    'jwk',
    { kty: jwk.kty, n: jwk.n, e: jwk.e, alg: 'RS256', ext: true },
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['verify'],
  );

  const signingInput = new TextEncoder().encode(`${headerB64}.${payloadB64}`);
  const signature = base64UrlToUint8Array(sigB64);
  const valid = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', cryptoKey, signature, signingInput);
  if (!valid) {
    throw new Error('Invalid JWT signature');
  }

  const payload = JSON.parse(new TextDecoder().decode(base64UrlToUint8Array(payloadB64))) as {
    aud?: string;
    iss?: string;
    sub?: string;
    exp?: number;
    iat?: number;
    email?: string;
    email_verified?: boolean;
  };

  const nowSec = Math.floor(Date.now() / 1000);
  if (payload.aud !== projectId) {
    throw new Error('Token audience mismatch');
  }
  if (payload.iss !== `https://securetoken.google.com/${projectId}`) {
    throw new Error('Token issuer mismatch');
  }
  if (!payload.sub || typeof payload.exp !== 'number' || payload.exp <= nowSec) {
    throw new Error('Token expired or missing subject');
  }
  if (!payload.email_verified) {
    throw new Error('Email is not verified');
  }

  return {
    uid: payload.sub,
    email: payload.email || '',
    email_verified: true,
  };
}

function pemToArrayBuffer(pem: string): ArrayBuffer {
  const normalized = pem.replace(/\\n/g, '\n');
  const b64 = normalized
    .replace(/-----BEGIN PRIVATE KEY-----/g, '')
    .replace(/-----END PRIVATE KEY-----/g, '')
    .replace(/\s+/g, '');
  const bytes = base64UrlToUint8Array(b64.replace(/\+/g, '-').replace(/\//g, '_'));
  return new Uint8Array(bytes).buffer;
}

function resolveServiceAccount(env: Env): { clientEmail: string; privateKey: string } {
  if (env.FIREBASE_SERVICE_ACCOUNT_JSON) {
    try {
      const parsed = JSON.parse(env.FIREBASE_SERVICE_ACCOUNT_JSON) as {
        client_email?: string;
        private_key?: string;
        project_id?: string;
      };
      if (parsed.project_id && env.FIREBASE_PROJECT_ID && parsed.project_id !== env.FIREBASE_PROJECT_ID) {
        throw new Error('Service account project_id mismatch');
      }
      if (parsed.client_email && parsed.private_key) {
        return { clientEmail: parsed.client_email, privateKey: parsed.private_key };
      }
    } catch (err) {
      throw new Error(
        err instanceof Error && err.message.includes('mismatch')
          ? err.message
          : 'Invalid FIREBASE_SERVICE_ACCOUNT_JSON secret',
      );
    }
  }
  if (env.FIREBASE_CLIENT_EMAIL && env.FIREBASE_PRIVATE_KEY) {
    return { clientEmail: env.FIREBASE_CLIENT_EMAIL, privateKey: env.FIREBASE_PRIVATE_KEY };
  }
  throw new Error('Worker service account secret is not configured');
}

async function getGoogleAccessToken(env: Env): Promise<string> {
  const now = Date.now();
  if (cachedOAuth && cachedOAuth.expiresAt > now + 60_000) {
    return cachedOAuth.token;
  }
  const { clientEmail, privateKey: pemKey } = resolveServiceAccount(env);

  const nowSec = Math.floor(now / 1000);
  const header = uint8ArrayToBase64Url(
    new TextEncoder().encode(JSON.stringify({ alg: 'RS256', typ: 'JWT' })),
  );
  const claim = uint8ArrayToBase64Url(
    new TextEncoder().encode(
      JSON.stringify({
        iss: clientEmail,
        scope:
          'https://www.googleapis.com/auth/datastore https://www.googleapis.com/auth/firebase.messaging https://www.googleapis.com/auth/cloud-platform',
        aud: 'https://oauth2.googleapis.com/token',
        iat: nowSec,
        exp: nowSec + 3600,
      }),
    ),
  );

  const keyData = pemToArrayBuffer(pemKey);
  const privateKey = await crypto.subtle.importKey(
    'pkcs8',
    keyData,
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['sign'],
  );

  const unsigned = `${header}.${claim}`;
  const sigBuf = await crypto.subtle.sign(
    'RSASSA-PKCS1-v1_5',
    privateKey,
    new TextEncoder().encode(unsigned),
  );
  const jwt = `${unsigned}.${uint8ArrayToBase64Url(new Uint8Array(sigBuf))}`;

  const tokenRes = await fetchWithTransientRetry('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: jwt,
    }),
  });

  if (!tokenRes.ok) {
    throw new Error(`OAuth2 token exchange failed (${tokenRes.status})`);
  }
  const tokenJson = (await tokenRes.json()) as { access_token: string; expires_in: number };
  cachedOAuth = {
    token: tokenJson.access_token,
    expiresAt: now + (tokenJson.expires_in || 3600) * 1000,
  };
  return tokenJson.access_token;
}

interface FirestoreValue {
  stringValue?: string;
  integerValue?: string;
  booleanValue?: boolean;
  timestampValue?: string;
  arrayValue?: { values?: FirestoreValue[] };
}

async function firestoreGetDoc(
  env: Env,
  accessToken: string,
  docPath: string,
): Promise<{ exists: boolean; updateTime?: string; fields?: Record<string, FirestoreValue> }> {
  const dbId = env.FIREBASE_DATABASE_ID || '(default)';
  const url = `https://firestore.googleapis.com/v1/projects/${env.FIREBASE_PROJECT_ID}/databases/${encodeURIComponent(dbId)}/documents/${docPath}`;
  const res = await fetchWithTransientRetry(url, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (res.status === 404) {
    return { exists: false };
  }
  if (!res.ok) {
    throw new Error(`Firestore read failed (${res.status}) for ${docPath}`);
  }
  const json = (await res.json()) as { updateTime?: string; fields?: Record<string, FirestoreValue> };
  return { exists: true, updateTime: json.updateTime, fields: json.fields };
}

function firestoreDocumentName(env: Env, docPath: string): string {
  const dbId = env.FIREBASE_DATABASE_ID || '(default)';
  return `projects/${env.FIREBASE_PROJECT_ID}/databases/${dbId}/documents/${docPath}`;
}

async function firestoreCommit(env: Env, accessToken: string, writes: unknown[]): Promise<void> {
  const url = `https://firestore.googleapis.com/v1/projects/${env.FIREBASE_PROJECT_ID}/databases/${encodeURIComponent(env.FIREBASE_DATABASE_ID || '(default)')}/documents:commit`;
  const res = await fetchWithTransientRetry(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ writes }),
  });
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    const names = (writes as { update?: { name?: string }; delete?: string }[])
      .map((w) => w?.update?.name || w?.delete || '?')
      .join(', ');
    if (
      res.status === 409 ||
      (res.status === 400 && /ALREADY_EXISTS|FAILED_PRECONDITION|already exists/i.test(errText))
    ) {
      throw new Error(`conditional write conflict (${res.status}) for [${names}]`);
    }
    throw new Error(`Firestore commit failed (${res.status}) for [${names}]: ${errText}`);
  }
}

interface FirebaseAuthAccount {
  localId?: string;
  email?: string;
  emailVerified?: boolean;
  displayName?: string;
  photoUrl?: string;
  createdAt?: string;
  disabled?: boolean;
  providerUserInfo?: { providerId?: string }[];
}

interface FirebaseAuthPage {
  users?: FirebaseAuthAccount[];
  nextPageToken?: string;
}

async function listFirebaseAuthAccounts(
  env: Env,
  accessToken: string,
  pageToken?: string,
): Promise<FirebaseAuthPage> {
  const url = new URL(`https://identitytoolkit.googleapis.com/v1/projects/${env.FIREBASE_PROJECT_ID}/accounts:batchGet`);
  url.searchParams.set('maxResults', '500');
  if (pageToken) url.searchParams.set('nextPageToken', pageToken);
  const res = await fetchWithTransientRetry(url, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) {
    const errBody = await res.text().catch(() => '');
    const safeErr = sanitizeLogText(errBody, 200);
    console.error('Firebase Auth account listing failed', { status: res.status, error: safeErr });
    throw new Error(`Firebase Auth account listing failed (${res.status}): ${safeErr}`);
  }
  return (await res.json()) as FirebaseAuthPage;
}

function accountCreatedAtMs(value: string | undefined): number {
  if (!value) return Number.NaN;
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : Date.parse(value);
}

async function runRegistrationRecovery(env: Env, scheduledTime: number): Promise<void> {
  const rolloutStartedAtMs = Date.parse(env.REGISTRATION_RECOVERY_START_AT || '');
  if (!Number.isFinite(rolloutStartedAtMs)) {
    console.warn('Registration recovery skipped: REGISTRATION_RECOVERY_START_AT is not configured.');
    return;
  }

  const accessToken = await getGoogleAccessToken(env);
  const state = await firestoreGetDoc(env, accessToken, RECOVERY_STATE_PATH);
  const stateFields = state.fields ?? {};
  const pageToken = stateFields.nextPageToken?.stringValue || undefined;
  const startIndex = Number(stateFields.accountOffset?.integerValue || '0');
  const page = await listFirebaseAuthAccounts(env, accessToken, pageToken);
  const accounts = page.users ?? [];
  let offset = Math.max(0, Math.min(startIndex, accounts.length));
  let handledCandidates = 0;

  const profileStatusByUid = new Map<string, string>();
  const ledgerApprovalNotified = new Map<string, boolean>();
  let cachedAdminUids: string[] | null = null;
  const getAdminUids = async (): Promise<string[]> => {
    if (cachedAdminUids) return cachedAdminUids;
    const docs = await firestoreListCollectionIds(env, accessToken, 'admins');
    cachedAdminUids = docs.map((d) => d.id).filter(Boolean);
    return cachedAdminUids;
  };

  const store = {
    hasProfile: async (uid: string) => {
      const snap = await firestoreGetDoc(env, accessToken, `users/${encodeURIComponent(uid)}`);
      if (snap.exists) {
        profileStatusByUid.set(uid, snap.fields?.approvalStatus?.stringValue || 'approved');
      }
      return snap.exists;
    },
    hasTombstone: async (uid: string) => (await firestoreGetDoc(env, accessToken, `staffRegistrationTombstones/${encodeURIComponent(uid)}`)).exists,
    hasLedger: async (uid: string) => {
      const snap = await firestoreGetDoc(env, accessToken, `registrationRecoveryLedger/${encodeURIComponent(uid)}`);
      if (snap.exists) {
        ledgerApprovalNotified.set(uid, Boolean(snap.fields?.approvalNotifiedAt?.timestampValue));
      }
      return snap.exists;
    },
    rememberExistingProfile: async (uid: string, nowMs: number) => {
      await firestoreCommit(env, accessToken, [{
        update: {
          name: firestoreDocumentName(env, `registrationRecoveryLedger/${encodeURIComponent(uid)}`),
          fields: {
            uid: { stringValue: uid },
            disposition: { stringValue: 'profile-existed' },
            recordedAt: { timestampValue: new Date(nowMs).toISOString() },
          },
        },
        currentDocument: { exists: false },
      }]);
    },
    createPendingProfileIfAbsent: async (candidate: AuthRegistrationCandidate, nowMs: number) => {
      const createdAt = new Date(nowMs).toISOString();
      const safeName = (candidate.displayName || candidate.email.split('@')[0] || 'Optician').slice(0, 120);
      await firestoreCommit(env, accessToken, [
        {
          update: {
            name: firestoreDocumentName(env, `users/${encodeURIComponent(candidate.uid)}`),
            fields: {
              uid: { stringValue: candidate.uid },
              email: { stringValue: candidate.email.slice(0, 200) },
              displayName: { stringValue: safeName },
              photoURL: { stringValue: (candidate.photoURL || '').slice(0, 2000) },
              role: { stringValue: 'user' },
              approvalStatus: { stringValue: 'pending' },
              createdAt: { timestampValue: createdAt },
              updatedAt: { timestampValue: createdAt },
            },
          },
          currentDocument: { exists: false },
        },
        {
          update: {
            name: firestoreDocumentName(env, `registrationRecoveryLedger/${encodeURIComponent(candidate.uid)}`),
            fields: {
              uid: { stringValue: candidate.uid },
              disposition: { stringValue: 'recovered-pending' },
              recordedAt: { timestampValue: createdAt },
            },
          },
          currentDocument: { exists: false },
        },
      ]);
    },
  };

  for (; offset < accounts.length; offset++) {
    const account = accounts[offset];
    const uid = account.localId || '';
    const createdAtMs = accountCreatedAtMs(account.createdAt);
    const providerIds = (account.providerUserInfo ?? []).map((provider) => provider.providerId || '');
    const candidate: AuthRegistrationCandidate = {
      uid,
      email: account.email || '',
      emailVerified: account.emailVerified === true,
      displayName: account.displayName,
      photoURL: account.photoUrl,
      createdAtMs,
      providerIds,
    };
    const looksEligible = Boolean(uid) && account.disabled !== true && account.emailVerified === true && providerIds.includes('google.com')
      && Number.isFinite(createdAtMs) && createdAtMs >= rolloutStartedAtMs;
    if (!looksEligible) continue;
    if ((await firestoreGetDoc(env, accessToken, `admins/${encodeURIComponent(uid)}`)).exists) continue;

    try {
      const result = await recoverStaffRegistration(candidate, rolloutStartedAtMs, scheduledTime, store);
      const isNewPending =
        result === 'recovered' ||
        (result === 'profile-existed' && profileStatusByUid.get(candidate.uid) === 'pending');
      if (isNewPending) {
        const adminUids = await getAdminUids();
        await notifyAdminsOfNewPendingStaff(env, accessToken, candidate, adminUids, scheduledTime);
      } else if (!ledgerApprovalNotified.get(candidate.uid)) {
        let status = profileStatusByUid.get(candidate.uid);
        if (!status) {
          const userSnap = await firestoreGetDoc(env, accessToken, `users/${encodeURIComponent(candidate.uid)}`);
          if (userSnap.exists) {
            status = userSnap.fields?.approvalStatus?.stringValue || 'approved';
          }
        }
        if (status === 'approved') {
          await notifyStaffOfApproval(env, accessToken, candidate, scheduledTime);
        }
      }
    } catch (error) {
      // Leave the cursor at this account: the next scheduled run retries it.
      try {
        await saveRecoveryCursor(env, accessToken, pageToken, offset, scheduledTime);
      } catch {
        // Do not mask the primary recovery error if cursor persistence also fails.
      }
      throw error;
    }
    handledCandidates++;
    if (handledCandidates >= RECOVERY_MAX_CANDIDATES_PER_RUN) {
      const nextToken = offset + 1 < accounts.length ? pageToken : page.nextPageToken;
      const nextOffset = offset + 1 < accounts.length ? offset + 1 : 0;
      await saveRecoveryCursor(env, accessToken, nextToken, nextOffset, scheduledTime);
      return;
    }
  }

  // A full pass starts again at page one next hour; accounts created during a
  // pass are therefore picked up on the next pass if their page already passed.
  await saveRecoveryCursor(env, accessToken, page.nextPageToken, 0, scheduledTime);
}

async function notifyAdminsOfNewPendingStaff(
  env: Env,
  accessToken: string,
  candidate: AuthRegistrationCandidate,
  adminUids: string[],
  nowMs: number,
): Promise<void> {
  if (adminUids.length === 0) return;

  const notifId = `staff_req_${candidate.uid}`;
  const title = 'New Staff Access Request';
  const bodyText = 'A new staff member is waiting for your approval. Open LensChoose to grant access.';
  const safeName = (candidate.displayName || candidate.email.split('@')[0] || 'Optician').slice(0, 120);
  const safeEmail = candidate.email.slice(0, 200);
  const inAppMessage = [
    bodyText,
    '',
    `Name: ${safeName}`,
    `Email: ${safeEmail}`,
    '',
    'Open Settings → Administration → Staff Management to review and approve.',
  ].join('\n');
  const nowIso = new Date(nowMs).toISOString();

  const writes: Record<string, unknown>[] = [
    {
      currentDocument: { exists: false },
      update: {
        name: firestoreDocumentName(env, `notifications/${encodeURIComponent(notifId)}`),
        fields: {
          title: { stringValue: title },
          message: { stringValue: inAppMessage },
          senderUid: { stringValue: 'system' },
          senderName: { stringValue: 'Krishna Eye Care · LensChoose' },
          senderEmail: { stringValue: 'system@lenschoose.app' },
          targetType: { stringValue: 'selected' },
          recipientUids: {
            arrayValue: {
              values: adminUids.map((uid) => ({ stringValue: uid })),
            },
          },
          recipientCount: { integerValue: String(adminUids.length) },
          type: { stringValue: 'announcement' },
          createdAt: { timestampValue: nowIso },
        },
      },
    },
    ...adminUids.map((adminUid) => ({
      currentDocument: { exists: false },
      update: {
        name: firestoreDocumentName(
          env,
          `notifications/${encodeURIComponent(notifId)}/recipients/${encodeURIComponent(adminUid)}`,
        ),
        fields: {
          uid: { stringValue: adminUid },
          displayName: { stringValue: 'Admin' },
          email: { stringValue: '' },
          photoURL: { stringValue: '' },
          read: { booleanValue: false },
          readAt: { nullValue: null },
          createdAt: { timestampValue: nowIso },
        },
      },
    })),
  ];

  try {
    await firestoreCommit(env, accessToken, writes);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (isClaimConflictError(msg)) {
      // Duplicate protection: notification already created for this registration
      return;
    }
    throw err;
  }

  const invalidDeletes: InvalidTokenTarget[] = [];
  for (const adminUid of adminUids) {
    const tokens = await firestoreListFcmTokens(env, accessToken, adminUid);
    for (const t of tokens) {
      if (!t.token) continue;
      const outcome = await sendFcmMessage(env, accessToken, t.token, title, bodyText, {
        notificationId: notifId,
        type: 'notification',
      }, t.appVersionCode);
      if (outcome === 'invalid') {
        invalidDeletes.push({ uid: t.uid, tokenId: t.tokenId, updateTime: t.updateTime });
      }
    }
  }
  await firestoreBatchDeleteInvalidTokens(env, accessToken, invalidDeletes);
}

async function notifyStaffOfApproval(
  env: Env,
  accessToken: string,
  candidate: AuthRegistrationCandidate,
  nowMs: number,
): Promise<void> {
  const notifId = `staff_approved_${candidate.uid}`;
  const title = 'Access Approved';
  const bodyText = 'Your LensChoose access has been approved. Open the app to get started!';
  const safeName = (candidate.displayName || candidate.email.split('@')[0] || 'Optician').slice(0, 120);
  const safeEmail = candidate.email.slice(0, 200);
  const nowIso = new Date(nowMs).toISOString();

  const writes: Record<string, unknown>[] = [
    {
      currentDocument: { exists: false },
      update: {
        name: firestoreDocumentName(env, `notifications/${encodeURIComponent(notifId)}`),
        fields: {
          title: { stringValue: title },
          message: { stringValue: bodyText },
          senderUid: { stringValue: 'system' },
          senderName: { stringValue: 'Krishna Eye Care · LensChoose' },
          senderEmail: { stringValue: 'system@lenschoose.app' },
          targetType: { stringValue: 'selected' },
          recipientUids: {
            arrayValue: {
              values: [{ stringValue: candidate.uid }],
            },
          },
          recipientCount: { integerValue: '1' },
          type: { stringValue: 'announcement' },
          createdAt: { timestampValue: nowIso },
        },
      },
    },
    {
      currentDocument: { exists: false },
      update: {
        name: firestoreDocumentName(
          env,
          `notifications/${encodeURIComponent(notifId)}/recipients/${encodeURIComponent(candidate.uid)}`,
        ),
        fields: {
          uid: { stringValue: candidate.uid },
          displayName: { stringValue: safeName },
          email: { stringValue: safeEmail },
          photoURL: { stringValue: (candidate.photoURL || '').slice(0, 2000) },
          read: { booleanValue: false },
          readAt: { nullValue: null },
          createdAt: { timestampValue: nowIso },
        },
      },
    },
  ];

  let created = false;
  try {
    await firestoreCommit(env, accessToken, writes);
    created = true;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (!isClaimConflictError(msg)) {
      throw err;
    }
  }

  // Record approvalNotifiedAt on the ledger so future hourly runs skip users/{uid} reads.
  await firestoreCommit(env, accessToken, [
    {
      updateMask: { fieldPaths: ['approvalNotifiedAt'] },
      update: {
        name: firestoreDocumentName(env, `registrationRecoveryLedger/${encodeURIComponent(candidate.uid)}`),
        fields: {
          approvalNotifiedAt: { timestampValue: nowIso },
        },
      },
    },
  ]);

  if (!created) return;

  const invalidDeletes: InvalidTokenTarget[] = [];
  const tokens = await firestoreListFcmTokens(env, accessToken, candidate.uid);
  for (const t of tokens) {
    if (!t.token) continue;
    const outcome = await sendFcmMessage(env, accessToken, t.token, title, bodyText, {
      notificationId: notifId,
      type: 'notification',
    }, t.appVersionCode);
    if (outcome === 'invalid') {
      invalidDeletes.push({ uid: t.uid, tokenId: t.tokenId, updateTime: t.updateTime });
    }
  }
  await firestoreBatchDeleteInvalidTokens(env, accessToken, invalidDeletes);
}

async function saveRecoveryCursor(
  env: Env,
  accessToken: string,
  pageToken: string | undefined,
  offset: number,
  nowMs: number,
): Promise<void> {
  const fields: Record<string, unknown> = {
    accountOffset: { integerValue: String(offset) },
    updatedAt: { timestampValue: new Date(nowMs).toISOString() },
  };
  fields.nextPageToken = pageToken ? { stringValue: pageToken } : { nullValue: 'NULL_VALUE' };
  await firestoreCommit(env, accessToken, [{
    update: {
      name: firestoreDocumentName(env, RECOVERY_STATE_PATH),
      fields,
    },
  }]);
}

async function firestoreListFcmTokens(
  env: Env,
  accessToken: string,
  uid: string,
): Promise<Array<{
  name: string;
  uid: string;
  tokenId: string;
  token: string;
  appVersionCode?: number;
  updateTime?: string;
}>> {
  const dbId = env.FIREBASE_DATABASE_ID || '(default)';
  const out: Array<{
    name: string;
    uid: string;
    tokenId: string;
    token: string;
    appVersionCode?: number;
    updateTime?: string;
  }> = [];
  let pageToken = '';
  for (let page = 0; page < 10; page++) {
    const qs = new URLSearchParams({ pageSize: '100' });
    if (pageToken) qs.set('pageToken', pageToken);
    const url = `https://firestore.googleapis.com/v1/projects/${env.FIREBASE_PROJECT_ID}/databases/${encodeURIComponent(dbId)}/documents/users/${encodeURIComponent(uid)}/fcmTokens?${qs.toString()}`;
    const res = await fetchWithTransientRetry(url, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!res.ok) {
      throw new Error(`Firestore list fcmTokens failed (${res.status})`);
    }
    const json = (await res.json()) as {
      documents?: {
        name: string;
        updateTime?: string;
        fields?: {
          token?: { stringValue?: string };
          uid?: { stringValue?: string };
          appVersionCode?: { integerValue?: string };
          invalid?: { booleanValue?: boolean };
        };
      }[];
      nextPageToken?: string;
    };
    for (const d of json.documents ?? []) {
      const fieldUid = d.fields?.uid?.stringValue;
      if (fieldUid && fieldUid !== uid) continue;
      if (d.fields?.invalid?.booleanValue) continue;
      const token = (d.fields?.token?.stringValue || '').trim();
      if (!token) continue;
      const tokenId = d.name.split('/').pop() || '';
      if (!tokenId) continue;
      out.push({
        name: d.name,
        uid,
        tokenId,
        token,
        appVersionCode: d.fields?.appVersionCode?.integerValue
          ? Number(d.fields.appVersionCode.integerValue)
          : undefined,
        updateTime: d.updateTime,
      });
    }
    if (!json.nextPageToken) break;
    pageToken = json.nextPageToken;
    if (page === 9) {
      console.warn('Firestore fcmTokens pagination cap reached', { pageCap: 10 });
    }
  }
  return out;
}

/**
 * Fetches ALL FCM tokens across all users in a single Firestore collectionGroup
 * query (1 subrequest instead of N per-user requests).
 */
async function firestoreListAllFcmTokens(
  env: Env,
  accessToken: string,
): Promise<Map<string, BatchableToken[]>> {
  const dbId = env.FIREBASE_DATABASE_ID || '(default)';
  const url = `https://firestore.googleapis.com/v1/projects/${env.FIREBASE_PROJECT_ID}/databases/${encodeURIComponent(dbId)}/documents:runQuery`;
  const res = await fetchWithTransientRetry(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      structuredQuery: {
        from: [{ collectionId: 'fcmTokens', allDescendants: true }],
        limit: 500,
      },
    }),
  });
  if (!res.ok) {
    throw new Error(`Firestore collectionGroup fcmTokens failed (${res.status})`);
  }
  const rows = (await res.json()) as Array<{
    document?: {
      name: string;
      updateTime?: string;
      fields?: {
        token?: { stringValue?: string };
        uid?: { stringValue?: string };
        appVersionCode?: { integerValue?: string };
        invalid?: { booleanValue?: boolean };
      };
    };
  }>;
  if (rows.length >= 500) {
    console.warn('Firestore collectionGroup fcmTokens hit limit', { limit: 500, returned: rows.length });
  }
  const byUid = new Map<string, BatchableToken[]>();
  for (const row of rows) {
    const doc = row.document;
    if (!doc?.name) continue;
    const match = /\/users\/([^/]+)\/fcmTokens\/([^/]+)$/.exec(doc.name);
    if (!match) continue;
    const uid = match[1];
    const tokenId = match[2];
    const fieldUid = doc.fields?.uid?.stringValue;
    if (fieldUid && fieldUid !== uid) continue;
    if (doc.fields?.invalid?.booleanValue) continue;
    const token = (doc.fields?.token?.stringValue || '').trim();
    if (!token) continue;
    const appVersionCode = doc.fields?.appVersionCode?.integerValue
      ? Number(doc.fields.appVersionCode.integerValue)
      : undefined;
    const list = byUid.get(uid) ?? [];
    list.push({ uid, tokenId, token, appVersionCode, updateTime: doc.updateTime });
    byUid.set(uid, list);
  }
  return byUid;
}

interface InvalidTokenDeactivationResult {
  requestedCount: number;
  deactivatedCount: number;
  skippedMissingUpdateTime: number;
  deduplicatedCount: number;
  conflictCount: number;
  failedCount: number;
}

/**
 * Soft-deactivates conclusively invalid FCM tokens in batched Firestore commits.
 * Uses `update` (not `delete`) because the Worker service account is least-privilege
 * without `datastore.entities.delete` IAM permission, and strictly requires
 * `currentDocument.updateTime` so a concurrently refreshed token is never deactivated.
 */
async function firestoreBatchDeleteInvalidTokens(
  env: Env,
  accessToken: string,
  targets: InvalidTokenTarget[],
): Promise<InvalidTokenDeactivationResult> {
  const result: InvalidTokenDeactivationResult = {
    requestedCount: targets.length,
    deactivatedCount: 0,
    skippedMissingUpdateTime: 0,
    deduplicatedCount: 0,
    conflictCount: 0,
    failedCount: 0,
  };
  if (targets.length === 0) return result;

  const nowIso = new Date().toISOString();
  const plan = buildInvalidTokenDeactivationWrites(
    env.FIREBASE_PROJECT_ID,
    env.FIREBASE_DATABASE_ID || '(default)',
    targets,
    nowIso,
  );
  result.skippedMissingUpdateTime = plan.skippedMissingUpdateTime;
  result.deduplicatedCount = plan.deduplicatedCount;

  if (plan.writes.length > 0) {
    for (let i = 0; i < plan.writes.length; i += 400) {
      const chunk = plan.writes.slice(i, i + 400);
      try {
        await firestoreCommit(env, accessToken, chunk);
        result.deactivatedCount += chunk.length;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (isClaimConflictError(msg)) {
          result.conflictCount += chunk.length;
        } else {
          result.failedCount += chunk.length;
        }
        console.error('Failed to deactivate invalid FCM tokens', {
          event: 'fcm_token_deactivation_error',
          chunkSize: chunk.length,
          conflict: isClaimConflictError(msg),
          error: sanitizeLogError(err),
        });
      }
    }
  }

  console.log(
    JSON.stringify({
      event: 'fcm_token_deactivation',
      ...result,
    }),
  );
  return result;
}

async function firestoreListCollectionIds(
  env: Env,
  accessToken: string,
  collectionName: string,
): Promise<{ id: string; fields?: Record<string, { stringValue?: string; booleanValue?: boolean }> }[]> {
  const dbId = env.FIREBASE_DATABASE_ID || '(default)';
  const out: { id: string; fields?: Record<string, { stringValue?: string; booleanValue?: boolean }> }[] = [];
  let pageToken = '';
  for (let page = 0; page < 10; page++) {
    const qs = new URLSearchParams({ pageSize: '300' });
    if (pageToken) qs.set('pageToken', pageToken);
    const url = `https://firestore.googleapis.com/v1/projects/${env.FIREBASE_PROJECT_ID}/databases/${encodeURIComponent(dbId)}/documents/${encodeURIComponent(collectionName)}?${qs.toString()}`;
    const res = await fetchWithTransientRetry(url, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!res.ok) {
      throw new Error(`Firestore list collection ${collectionName} failed (${res.status})`);
    }
    const json = (await res.json()) as {
      documents?: { name: string; fields?: Record<string, { stringValue?: string; booleanValue?: boolean }> }[];
      nextPageToken?: string;
    };
    for (const d of json.documents ?? []) {
      const id = d.name.split('/').pop() || '';
      if (id) out.push({ id, fields: d.fields });
    }
    if (!json.nextPageToken) break;
    pageToken = json.nextPageToken;
    if (page === 9) {
      console.warn('Firestore collection pagination cap reached', { collectionName, pageCap: 10 });
    }
  }
  return out;
}

function timingSafeEqualStr(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

interface FcmSendResult {
  outcome: FcmDeliveryOutcome;
  status?: number;
  errorCode?: string;
  retryAfterMs?: number;
  payloadMode: FcmPayloadMode;
}

async function sendFcmMessageDetailed(
  env: Env,
  accessToken: string,
  token: string,
  title: string,
  bodyText: string,
  dataPayload: Record<string, string>,
  appVersionCode?: number,
  ttlSeconds?: number,
): Promise<FcmSendResult> {
  const hybridEnabled = isHybridPayloadEnabled(env.FCM_HYBRID_PAYLOAD_ENABLED);
  const { message, mode: payloadMode } = buildFcmMessage({
    token,
    title,
    body: bodyText,
    dataPayload,
    appVersionCode,
    ttlSeconds,
    hybridEnabled,
  });

  let fcmRes: Response;
  try {
    fcmRes = await fetch(
      `https://fcm.googleapis.com/v1/projects/${env.FIREBASE_PROJECT_ID}/messages:send`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ message }),
      },
    );
  } catch (err) {
    console.warn('FCM send network error (treated as ambiguous)', {
      event: 'fcm_send_failed',
      status: 0,
      errorCode: 'NETWORK_ERROR',
      outcome: 'ambiguous',
      payloadMode,
      appVersionCode: appVersionCode ?? null,
      tokenKey: shortTokenKey(token),
      error: sanitizeLogError(err),
    });
    return { outcome: 'ambiguous', errorCode: 'NETWORK_ERROR', payloadMode };
  }

  if (fcmRes.ok) {
    return { outcome: 'sent', status: fcmRes.status, payloadMode };
  }

  const errBody = await fcmRes.text().catch(() => '');
  let errorCode = '';
  let errorMessage = '';
  try {
    const parsed = JSON.parse(errBody) as {
      error?: { status?: string; message?: string; details?: Array<{ errorCode?: string }> };
    };
    errorCode =
      parsed.error?.details?.find((d) => d.errorCode)?.errorCode ||
      parsed.error?.status ||
      '';
    errorMessage = parsed.error?.message || '';
  } catch {
    errorCode = '';
    errorMessage = '';
  }
  const outcome = classifyFcmDeliveryOutcome(fcmRes.status, errorCode, errorMessage);
  const retryAfterMs = outcome === 'transient'
    ? parseRetryAfterMs(fcmRes.headers.get('Retry-After'), 2000)
    : undefined;

  console.warn(
    JSON.stringify({
      event: 'fcm_send_failed',
      status: fcmRes.status,
      errorCode: errorCode || 'UNKNOWN',
      outcome,
      payloadMode,
      appVersionCode: appVersionCode ?? null,
      tokenKey: shortTokenKey(token),
      ...(retryAfterMs !== undefined ? { retryAfterMs } : {}),
      message: sanitizeLogText(errorMessage, 160),
    }),
  );

  return {
    outcome,
    status: fcmRes.status,
    errorCode: errorCode || 'UNKNOWN',
    retryAfterMs,
    payloadMode,
  };
}

async function sendFcmMessage(
  env: Env,
  accessToken: string,
  token: string,
  title: string,
  bodyText: string,
  dataPayload: Record<string, string>,
  appVersionCode?: number,
  ttlSeconds?: number,
): Promise<FcmDeliveryOutcome> {
  const res = await sendFcmMessageDetailed(
    env,
    accessToken,
    token,
    title,
    bodyText,
    dataPayload,
    appVersionCode,
    ttlSeconds,
  );
  return res.outcome;
}

async function checkRateLimitAndDedup(callerUid: string, notificationId: string): Promise<string | null> {
  const cache = (caches as unknown as { default?: Cache }).default;
  if (!cache) return null;

  // 1. Duplicate-send protection per notificationId (5 min window)
  const dedupKey = new Request(`https://lenschoose.internal/dedup/${encodeURIComponent(notificationId)}`);
  const alreadySent = await cache.match(dedupKey);
  if (alreadySent) {
    return 'Duplicate notification send blocked.';
  }
  await cache.put(
    dedupKey,
    new Response('1', { headers: { 'Cache-Control': 'max-age=300' } }),
  );

  // 2. Per-admin rate limit (max 10 requests per minute)
  const bucket = Math.floor(Date.now() / 60000);
  const rateKey = new Request(`https://lenschoose.internal/rate/${encodeURIComponent(callerUid)}/${bucket}`);
  const existingRate = await cache.match(rateKey);
  const currentCount = existingRate ? Number(await existingRate.text()) : 0;
  if (currentCount >= RATE_LIMIT_PER_MIN) {
    return 'Rate limit exceeded. Please wait a minute before sending more notifications.';
  }
  await cache.put(
    rateKey,
    new Response(String(currentCount + 1), { headers: { 'Cache-Control': 'max-age=60' } }),
  );

  return null;
}

async function firestoreListUsersForOccasions(
  env: Env,
  accessToken: string,
): Promise<EligibleUserRecord[]> {
  const dbId = env.FIREBASE_DATABASE_ID || '(default)';
  const users: EligibleUserRecord[] = [];
  let pageToken = '';
  for (let page = 0; page < 10; page++) {
    const qs = new URLSearchParams({ pageSize: '300' });
    if (pageToken) qs.set('pageToken', pageToken);
    const url = `https://firestore.googleapis.com/v1/projects/${env.FIREBASE_PROJECT_ID}/databases/${encodeURIComponent(dbId)}/documents/users?${qs.toString()}`;
    const res = await fetchWithTransientRetry(url, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!res.ok) {
      throw new Error(`Firestore list users failed (${res.status})`);
    }
    const data = (await res.json()) as {
      documents?: {
        name: string;
        fields?: Record<string, { stringValue?: string; booleanValue?: boolean }>;
      }[];
      nextPageToken?: string;
    };
    for (const doc of data.documents ?? []) {
      const uid = doc.name.split('/').pop() || '';
      if (!uid) continue;
      const f = doc.fields ?? {};
      users.push({
        uid,
        displayName: (f.displayName?.stringValue || 'Staff').slice(0, 120),
        email: (f.email?.stringValue || '').slice(0, 200),
        photoURL: f.photoURL?.stringValue || '',
        isAdmin: f.role?.stringValue === 'admin',
        approvalStatus: f.approvalStatus?.stringValue,
        disabled: f.disabled?.booleanValue === true,
        deleted: f.deleted?.booleanValue === true,
      });
    }
    if (!data.nextPageToken) break;
    pageToken = data.nextPageToken;
    if (page === 9) {
      console.warn('Firestore users pagination cap reached', { pageCap: 10 });
    }
  }
  return users;
}

async function runOccasionNotifications(env: Env, scheduledTime: number): Promise<void> {
  let cachedAccessToken: string | null = null;
  let cachedTombstoneIds: Set<string> | null = null;
  let cachedTokensByUid: Map<string, BatchableToken[]> | null = null;
  const pendingInvalidDeletes: InvalidTokenTarget[] = [];
  const ensureToken = async (): Promise<string> => {
    if (!cachedAccessToken) {
      cachedAccessToken = await getGoogleAccessToken(env);
    }
    return cachedAccessToken;
  };

  const result = await runOccasionNotificationSweep({
    scheduledTimeMs: scheduledTime,
    maxTransientRetries: 1,
    maxTotalTransientRetries: 5,
    now: () => Date.now(),
    deps: {
      listAdminUids: async () => {
        const tok = await ensureToken();
        const docs = await firestoreListCollectionIds(env, tok, 'admins');
        return docs.map((d) => d.id).filter(Boolean);
      },
      listUsers: async () => {
        const tok = await ensureToken();
        return firestoreListUsersForOccasions(env, tok);
      },
      hasTombstone: async (uid) => {
        if (!cachedTombstoneIds) {
          const tok = await ensureToken();
          const docs = await firestoreListCollectionIds(env, tok, 'staffRegistrationTombstones');
          cachedTombstoneIds = new Set(docs.map((d) => d.id).filter(Boolean));
        }
        return cachedTombstoneIds.has(uid);
      },
      listUserFcmTokens: async (uid) => {
        if (!cachedTokensByUid) {
          const tok = await ensureToken();
          cachedTokensByUid = await firestoreListAllFcmTokens(env, tok);
        }
        return (cachedTokensByUid.get(uid) ?? []).map((t) => ({
          tokenId: t.tokenId,
          token: t.token,
          appVersionCode: t.appVersionCode,
          updateTime: t.updateTime,
        }));
      },
      claimDeliveryLedger: async (occasion, nowIso) => {
        const tok = await ensureToken();
        try {
          await firestoreCommit(env, tok, [
            {
              update: {
                name: firestoreDocumentName(env, `occasionDeliveries/${occasion.notificationId}`),
                fields: {
                  notificationId: { stringValue: occasion.notificationId },
                  occasionId: { stringValue: occasion.id },
                  date: { stringValue: occasion.date },
                  status: { stringValue: 'claimed' },
                  claimedAt: { timestampValue: nowIso },
                },
              },
              currentDocument: { exists: false },
            },
          ]);
          return true;
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          // Precondition failed (409 / ALREADY_EXISTS / conditional write conflict) means another run already claimed this occasion
          if (isClaimConflictError(msg)) {
            return false;
          }
          throw err;
        }
      },
      saveNotificationRecord: async (occasion, recipients, nowIso) => {
        const tok = await ensureToken();
        const recipientUids = recipients.map((r) => r.uid).slice(0, 500);
        const writes: Record<string, unknown>[] = [
          {
            update: {
              name: firestoreDocumentName(env, `notifications/${occasion.notificationId}`),
              fields: {
                title: { stringValue: occasion.title.slice(0, 120) },
                message: { stringValue: occasion.message.slice(0, 2000) },
                senderUid: { stringValue: 'system_occasions' },
                senderName: { stringValue: 'Krishna Eye Care · LensChoose' },
                senderEmail: { stringValue: 'system@lenschoose.app' },
                targetType: { stringValue: 'all' },
                recipientUids: {
                  arrayValue: { values: recipientUids.map((u) => ({ stringValue: u })) },
                },
                recipientCount: { integerValue: String(recipientUids.length) },
                type: { stringValue: 'notification' },
                createdAt: { timestampValue: nowIso },
              },
            },
            currentDocument: { exists: false },
          },
        ];
        // Add recipient tracking docs in safe batches (max 400 per commit)
        for (const r of recipients.slice(0, 500)) {
          writes.push({
            update: {
              name: firestoreDocumentName(
                env,
                `notifications/${occasion.notificationId}/recipients/${r.uid}`,
              ),
              fields: {
                uid: { stringValue: r.uid },
                displayName: { stringValue: (r.displayName || 'Staff').slice(0, 120) },
                email: { stringValue: (r.email || '').slice(0, 200) },
                ...(r.photoURL ? { photoURL: { stringValue: r.photoURL.slice(0, 2000) } } : {}),
                read: { booleanValue: false },
                readAt: { nullValue: null },
                createdAt: { timestampValue: nowIso },
              },
            },
            currentDocument: { exists: false },
          });
        }
        for (let i = 0; i < writes.length; i += 400) {
          await firestoreCommit(env, tok, writes.slice(i, i + 400));
        }
      },
      finalizeDeliveryLedger: async (notificationId, stats, completedIso) => {
        const tok = await ensureToken();
        await firestoreCommit(env, tok, [
          {
            updateMask: {
              fieldPaths: [
                'notificationId',
                'occasionId',
                'date',
                'status',
                'eligibleUserCount',
                'excludedUserCount',
                'uniqueTokenCount',
                'duplicateTokenCount',
                'sentCount',
                'invalidTokenCount',
                'transientFailureCount',
                'ambiguousCount',
                'completedAt',
              ],
            },
            update: {
              name: firestoreDocumentName(env, `occasionDeliveries/${notificationId}`),
              fields: {
                notificationId: { stringValue: notificationId },
                occasionId: { stringValue: stats.occasionId },
                date: { stringValue: stats.date },
                status: { stringValue: 'completed' },
                eligibleUserCount: { integerValue: String(stats.eligibleUserCount) },
                excludedUserCount: { integerValue: String(stats.excludedUserCount) },
                uniqueTokenCount: { integerValue: String(stats.uniqueTokenCount) },
                duplicateTokenCount: { integerValue: String(stats.duplicateTokenCount) },
                sentCount: { integerValue: String(stats.sentCount) },
                invalidTokenCount: { integerValue: String(stats.invalidTokenCount) },
                transientFailureCount: { integerValue: String(stats.transientFailureCount) },
                ambiguousCount: { integerValue: String(stats.ambiguousCount) },
                completedAt: { timestampValue: completedIso },
              },
            },
          },
        ]);
      },
      sendFcm: async ({ token, uid, tokenId, updateTime, title, body, notificationId, appVersionCode, ttlSeconds }) => {
        const tok = await ensureToken();
        const sendResult = await sendFcmMessageDetailed(
          env,
          tok,
          token,
          title,
          body,
          { notificationId, type: 'notification' },
          appVersionCode,
          ttlSeconds,
        );
        if (sendResult.outcome === 'invalid' && uid && tokenId) {
          pendingInvalidDeletes.push({ uid, tokenId, updateTime });
        }
        return sendResult.outcome;
      },
    },
  });

  if (pendingInvalidDeletes.length > 0 && cachedAccessToken) {
    await firestoreBatchDeleteInvalidTokens(env, cachedAccessToken, pendingInvalidDeletes);
  }

  if (result.skippedProvisional.length > 0) {
    console.warn(
      JSON.stringify({
        event: 'occasion_skipped_provisional',
        istDate: result.istDate,
        skipped: result.skippedProvisional,
      }),
    );
  }
  if (result.matchedConfirmed.length > 0) {
    console.log(
      JSON.stringify({
        event: 'occasion_sweep_completed',
        istDate: result.istDate,
        payloadMode: isHybridPayloadEnabled(env.FCM_HYBRID_PAYLOAD_ENABLED) ? 'hybrid' : 'data_only',
        matchedConfirmed: result.matchedConfirmed,
        deliveries: result.deliveries,
      }),
    );
  }
}

export default {
  async scheduled(
    controller: ScheduledControllerLike,
    env: Env,
    context: ExecutionContextLike,
  ): Promise<void> {
    if (controller.cron === '30 2 * * *') {
      context.waitUntil(
        runOccasionNotifications(env, controller.scheduledTime).catch((error) => {
          console.error('Scheduled occasion notifications failed', {
            event: 'occasion_cron_error',
            error: sanitizeLogError(error),
          });
          throw error;
        }),
      );
      return;
    }

    context.waitUntil(
      runRegistrationRecovery(env, controller.scheduledTime).catch((error) => {
        console.error('Scheduled staff registration recovery failed; next cron run will retry', {
          event: 'recovery_cron_error',
          error: sanitizeLogError(error),
        });
        throw error;
      }),
    );
  },

  async fetch(request: Request, env: Env): Promise<Response> {
    const pathname = new URL(request.url).pathname;

    if ((request.method === 'GET' || request.method === 'HEAD') && pathname === '/krishna-logo.png') {
      const binStr = atob(KRISHNA_LOGO_BASE64);
      const bytes = new Uint8Array(binStr.length);
      for (let i = 0; i < binStr.length; i++) {
        bytes[i] = binStr.charCodeAt(i);
      }
      return new Response(request.method === 'HEAD' ? null : bytes, {
        status: 200,
        headers: {
          'Content-Type': 'image/png',
          'Cache-Control': 'public, max-age=86400',
          'Access-Control-Allow-Origin': '*',
        },
      });
    }

    if ((request.method === 'GET' || request.method === 'HEAD') && pathname.startsWith('/releases/latest/download/')) {
      const asset = pathname.slice('/releases/latest/download/'.length);
      if (asset !== 'version.json' && !/^LensChoose-v[0-9.]+\.apk$/.test(asset)) {
        return jsonResponse({ error: 'Not Found' }, 404);
      }
      const upstream = await fetchWithTransientRetry(
        `https://github.com/dev-afrith/lenschoose-releases/releases/latest/download/${asset}`,
        { method: request.method },
      );
      if (!upstream.ok) {
        return jsonResponse({ error: `Upstream release fetch failed (${upstream.status})` }, upstream.status);
      }
      const headers = new Headers(upstream.headers);
      headers.set('Access-Control-Allow-Origin', '*');
      return new Response(request.method === 'HEAD' ? null : upstream.body, {
        status: upstream.status,
        headers,
      });
    }

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders() });
    }
    if (request.method !== 'POST') {
      return jsonResponse({ error: 'Method Not Allowed' }, 405);
    }

    // --- Route: /admin-announce (Secret-authenticated admin-only announcement) ---
    if (pathname === '/admin-announce') {
      if (!env.RELEASE_TRIGGER_SECRET) {
        return jsonResponse({ error: 'Release trigger secret not configured' }, 503);
      }
      const authHeader = request.headers.get('Authorization') || '';
      const provided = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
      if (!provided || !timingSafeEqualStr(provided, env.RELEASE_TRIGGER_SECRET)) {
        return jsonResponse({ error: 'Unauthorized' }, 401);
      }
      let body: { notificationId?: string; title?: string; message?: string };
      try {
        body = (await request.json()) as { notificationId?: string; title?: string; message?: string };
      } catch {
        return jsonResponse({ error: 'Invalid JSON body' }, 400);
      }
      const notificationId = (body.notificationId || '').trim();
      const title = (body.title || '').trim();
      const message = (body.message || '').trim();
      if (!notificationId || !title || !message) {
        return jsonResponse({ error: 'Missing notificationId, title, or message' }, 400);
      }
      const limitErr = await checkRateLimitAndDedup('admin_announce', `announce_${notificationId}`);
      if (limitErr) {
        return jsonResponse({ error: limitErr }, 429);
      }
      const accessToken = await getGoogleAccessToken(env);
      const adminDocs = await firestoreListCollectionIds(env, accessToken, 'admins');
      const adminUids = adminDocs.map((d) => d.id).filter(Boolean);
      let tokenCount = 0;
      let sentCount = 0;
      let invalidCount = 0;
      let transientFailureCount = 0;
      let ambiguousCount = 0;
      const invalidDeletes: InvalidTokenTarget[] = [];

      for (const adminUid of adminUids) {
        const tokens = await firestoreListFcmTokens(env, accessToken, adminUid);
        for (const t of tokens) {
          tokenCount++;
          const outcome = await sendFcmMessage(env, accessToken, t.token, title, message, {
            notificationId,
            type: 'notification',
          }, t.appVersionCode);
          if (outcome === 'sent') sentCount++;
          else if (outcome === 'invalid') {
            invalidCount++;
            invalidDeletes.push({ uid: t.uid, tokenId: t.tokenId, updateTime: t.updateTime });
          } else if (outcome === 'transient') transientFailureCount++;
          else ambiguousCount++;
        }
      }
      await firestoreBatchDeleteInvalidTokens(env, accessToken, invalidDeletes);

      return jsonResponse({
        ok: true,
        notificationId,
        adminCount: adminUids.length,
        tokenCount,
        sentCount,
        invalidCount,
        transientFailureCount,
        ambiguousCount,
        errorCount: transientFailureCount + ambiguousCount,
      });
    }

    // --- Route: /release-notify (GitHub Actions release-published trigger) ---
    // --- Route: /notify-staff-approval (Admin-authenticated immediate approval notification) ---
    if (pathname === '/notify-staff-approval') {
      const authHeader = request.headers.get('Authorization') || '';
      const idToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
      if (!idToken) {
        return jsonResponse({ error: 'Unauthorized' }, 401);
      }
      let caller: VerifiedFirebaseToken;
      try {
        caller = await verifyFirebaseIdToken(idToken, env.FIREBASE_PROJECT_ID);
      } catch (err) {
        return jsonResponse({ error: err instanceof Error ? err.message : 'Invalid token' }, 401);
      }

      let body: { staffUid?: string };
      try {
        body = (await request.json()) as { staffUid?: string };
      } catch {
        return jsonResponse({ error: 'Invalid JSON body' }, 400);
      }
      const staffUid = (body.staffUid || '').trim();
      if (!/^[a-zA-Z0-9_-]{1,128}$/.test(staffUid)) {
        return jsonResponse({ error: 'Invalid staffUid' }, 400);
      }

      const accessToken = await getGoogleAccessToken(env);
      const adminDoc = await firestoreGetDoc(env, accessToken, `admins/${encodeURIComponent(caller.uid)}`);
      if (!adminDoc.exists) {
        return jsonResponse({ error: 'Forbidden: Admin access required' }, 403);
      }

      const [staffDoc, staffAdminDoc] = await Promise.all([
        firestoreGetDoc(env, accessToken, `users/${encodeURIComponent(staffUid)}`),
        firestoreGetDoc(env, accessToken, `admins/${encodeURIComponent(staffUid)}`),
      ]);
      if (!staffDoc.exists || staffAdminDoc.exists) {
        return jsonResponse({ error: 'Staff profile not found' }, 404);
      }
      if (staffDoc.fields?.approvalStatus?.stringValue !== 'approved') {
        return jsonResponse({ error: 'Staff member is not approved' }, 409);
      }

      await notifyStaffOfApproval(
        env,
        accessToken,
        {
          uid: staffUid,
          email: staffDoc.fields?.email?.stringValue || 'unknown@lenschoose.app',
          emailVerified: true,
          displayName: staffDoc.fields?.displayName?.stringValue || 'Optician',
          photoURL: staffDoc.fields?.photoURL?.stringValue || '',
          createdAtMs: Date.now(),
          providerIds: ['google.com'],
        },
        Date.now(),
      );
      return jsonResponse({ ok: true, staffUid });
    }

    if (pathname === '/release-notify') {
      if (!env.RELEASE_TRIGGER_SECRET) {
        return jsonResponse({ error: 'Release trigger secret not configured' }, 503);
      }
      const authHeader = request.headers.get('Authorization') || '';
      const provided = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
      if (!provided || !timingSafeEqualStr(provided, env.RELEASE_TRIGGER_SECRET)) {
        return jsonResponse({ error: 'Unauthorized release trigger' }, 401);
      }

      let relBody: ReleaseNotifyBody;
      try {
        relBody = (await request.json()) as ReleaseNotifyBody;
      } catch {
        return jsonResponse({ error: 'Invalid JSON body' }, 400);
      }
      if (!relBody.versionName || !Number.isInteger(relBody.versionCode) || relBody.versionCode <= 0) {
        return jsonResponse({ error: 'Invalid release metadata' }, 400);
      }

      // Permanent replay lock for already-sent v1.1.12 (versionCode 15) campaign
      if (BLOCKED_RELEASE_VERSION_CODES.has(relBody.versionCode)) {
        return jsonResponse(
          {
            ok: false,
            error: `Release v${relBody.versionName} (versionCode ${relBody.versionCode}) notification campaign is permanently locked to prevent duplicate sends.`,
          },
          409,
        );
      }

      // Verify release is live & publicly downloadable via GitHub Releases CDN (avoids api.github.com shared-IP rate limits)
      const vjsonRes = await fetchWithTransientRetry(
        `https://github.com/dev-afrith/lenschoose-releases/releases/download/v${encodeURIComponent(relBody.versionName)}/version.json`,
        { headers: { 'User-Agent': 'LensChoose-Release-Notifier' } },
      );
      if (!vjsonRes.ok) {
        return jsonResponse({ error: `Unable to verify GitHub release (${vjsonRes.status})` }, 502);
      }
      const vjsonText = (await vjsonRes.text()).replace(/^\uFEFF/, '');
      const vjson = JSON.parse(vjsonText) as {
        versionCode?: number;
        versionName?: string;
        apkUrl?: string;
        sha256?: string;
      };
      if (
        vjson.versionName !== relBody.versionName ||
        Number(vjson.versionCode) !== relBody.versionCode ||
        !vjson.apkUrl ||
        !/^[a-fA-F0-9]{64}$/.test(vjson.sha256 || '')
      ) {
        return jsonResponse({ error: 'GitHub release verification failed' }, 409);
      }

      const allowTokensRaw = (env.RELEASE_NOTIFY_ALLOWED_TOKEN_IDS || '').trim();
      const cursor = typeof relBody.cursor === 'number' && relBody.cursor > 0 ? Math.floor(relBody.cursor) : 0;
      const ledgerId = `release_v${relBody.versionCode}_${allowTokensRaw || 'all'}`.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);

      // Rate-limit first batch via Cache API; continuation batches rely on durable ledger keys.
      if (cursor === 0) {
        const limitErr = await checkRateLimitAndDedup('release_bot', ledgerId);
        if (limitErr) {
          return jsonResponse({ error: limitErr }, 429);
        }
      }

      const accessToken = await getGoogleAccessToken(env);
      const [users, adminDocs, tombstoneDocs, tokensByUid, ledgerSnap] = await Promise.all([
        firestoreListUsersForOccasions(env, accessToken),
        firestoreListCollectionIds(env, accessToken, 'admins'),
        firestoreListCollectionIds(env, accessToken, 'staffRegistrationTombstones'),
        firestoreListAllFcmTokens(env, accessToken),
        firestoreGetDoc(env, accessToken, `releaseDeliveries/${ledgerId}`),
      ]);

      // Anti-loop safety: a continuation batch (cursor > 0) must see an existing ledger
      if (cursor > 0 && !ledgerSnap.exists) {
        return jsonResponse({ error: 'Continuation rejected: release ledger missing' }, 409);
      }

      const readKeyArray = (fieldName: string): Set<string> => {
        const values =
          (ledgerSnap.fields?.[fieldName] as { arrayValue?: { values?: Array<{ stringValue?: string }> } } | undefined)
            ?.arrayValue?.values ?? [];
        return new Set(values.map((v) => v.stringValue || '').filter(Boolean));
      };
      const claimedKeys = readKeyArray('claimedKeys');
      const sentKeys = readKeyArray('sentKeys');
      const invalidKeys = readKeyArray('invalidKeys');
      const uncertainKeys = readKeyArray('uncertainKeys');
      // Never auto-resend any token that was already claimed, sent, invalid, or uncertain
      const alreadyProcessedKeys = new Set<string>([
        ...claimedKeys,
        ...sentKeys,
        ...invalidKeys,
        ...uncertainKeys,
      ]);

      const adminUidSet = new Set(adminDocs.map((d) => d.id).filter(Boolean));
      const tombstoneSet = new Set(tombstoneDocs.map((d) => d.id).filter(Boolean));

      const allowlistRaw = (env.RELEASE_NOTIFY_ALLOWED_UIDS || '').trim();
      const allowedUids = allowlistRaw
        ? new Set(allowlistRaw.split(',').map((s) => s.trim()).filter(Boolean))
        : null;
      const allowedTokenIds = allowTokensRaw
        ? new Set(allowTokensRaw.split(',').map((s) => s.trim()).filter(Boolean))
        : null;
      const title = (relBody.title?.trim() || 'New Update Available').slice(0, 120);
      const bodyText = (
        relBody.message?.trim() ||
        `LensChoose v${relBody.versionName} is now available. Tap to download and use the latest version.`
      ).slice(0, 1000);

      const eligibleTokens: BatchableToken[] = [];
      let skippedUserCount = 0;
      let skippedVersionCount = 0;

      for (const u of users) {
        if (!u.uid) continue;
        if (allowedUids && !allowedUids.has(u.uid)) {
          skippedUserCount++;
          continue;
        }
        if (!isRecipientEligible(u, adminUidSet, tombstoneSet.has(u.uid))) {
          skippedUserCount++;
          continue;
        }

        const tokens = tokensByUid.get(u.uid) ?? [];
        for (const t of tokens) {
          if (allowedTokenIds && !allowedTokenIds.has(t.tokenId)) {
            skippedVersionCount++;
            continue;
          }
          if (!isDeviceEligibleForUpdate(t.appVersionCode, relBody.versionCode)) {
            skippedVersionCount++;
            continue;
          }
          eligibleTokens.push(t);
        }
      }

      const plan = planTokenBatch({
        tokens: eligibleTokens,
        alreadyProcessedKeys,
        overheadSubrequests: 11,
        maxTokensPerBatch: DEFAULT_MAX_TOKENS_PER_BATCH,
        cursor: 0,
      });

      if (plan.batch.length === 0) {
        return jsonResponse({
          ok: true,
          versionName: relBody.versionName,
          versionCode: relBody.versionCode,
          completed: true,
          hasMore: false,
          nextCursor: null,
          batchSize: 0,
          sentCount: 0,
          invalidTokenCount: 0,
          transientFailureCount: 0,
          ambiguousCount: 0,
          failedCount: 0,
          totalSentCount: sentKeys.size,
          totalInvalidCount: invalidKeys.size,
          totalUncertainCount: uncertainKeys.size,
          totalClaimedCount: claimedKeys.size,
          skippedUserCount,
          skippedVersionCount,
          skippedAlreadyDelivered: plan.skippedAlreadyDelivered,
          estimatedSubrequests: plan.estimatedSubrequests,
        });
      }

      // CLAIM-BEFORE-SEND: atomically claim this batch in Firestore using updateTime precondition
      // BEFORE issuing a single FCM send. If another worker claimed it concurrently or Firestore
      // rejects the write, abort with ZERO FCM messages sent.
      for (const t of plan.batch) {
        claimedKeys.add(shortTokenKey(t.token));
      }
      const claimIso = new Date().toISOString();
      const preservedClaimedAt = ledgerSnap.fields?.claimedAt?.timestampValue || claimIso;
      try {
        await firestoreCommit(env, accessToken, [
          {
            update: {
              name: firestoreDocumentName(env, `releaseDeliveries/${ledgerId}`),
              fields: {
                versionName: { stringValue: relBody.versionName },
                versionCode: { integerValue: String(relBody.versionCode) },
                status: { stringValue: 'claimed' },
                claimedKeys: { arrayValue: { values: [...claimedKeys].map((k) => ({ stringValue: k })) } },
                sentKeys: { arrayValue: { values: [...sentKeys].map((k) => ({ stringValue: k })) } },
                invalidKeys: { arrayValue: { values: [...invalidKeys].map((k) => ({ stringValue: k })) } },
                uncertainKeys: { arrayValue: { values: [...uncertainKeys].map((k) => ({ stringValue: k })) } },
                claimedAt: { timestampValue: preservedClaimedAt },
                updatedAt: { timestampValue: claimIso },
              },
            },
            currentDocument: ledgerSnap.exists && ledgerSnap.updateTime
              ? { updateTime: ledgerSnap.updateTime }
              : { exists: false },
          },
        ]);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        const status = msg.includes('conditional write conflict') ? 409 : 500;
        console.error('Claim-before-send failed; zero FCM sends issued', {
          event: 'release_claim_failed',
          ledgerId,
          status,
          error: sanitizeLogText(msg),
        });
        return jsonResponse({ ok: false, error: `Claim-before-send aborted: ${sanitizeLogText(msg)}` }, status);
      }

      // Stable per-release notificationId replaces duplicate notifications on Build <=12 (tag)
      // and Build >=13 (LensChooseMessagingService dedupKey) without requiring an APK rebuild.
      const releaseNotifId = `release_update_v${relBody.versionCode}`;

      let sentCount = 0;
      let transientFailureCount = 0;
      let ambiguousCount = 0;
      let invalidTokenCount = 0;
      const invalidDeletes: InvalidTokenTarget[] = [];

      for (const t of plan.batch) {
        const key = shortTokenKey(t.token);
        const outcome = await sendFcmMessage(
          env,
          accessToken,
          t.token,
          title,
          bodyText,
          {
            notificationId: releaseNotifId,
            type: 'app_update',
            versionCode: String(relBody.versionCode),
            versionName: relBody.versionName,
          },
          t.appVersionCode,
        );
        if (outcome === 'sent') {
          sentKeys.add(key);
          sentCount++;
        } else if (outcome === 'invalid') {
          invalidKeys.add(key);
          invalidTokenCount++;
          if (t.tokenId) invalidDeletes.push({ uid: t.uid, tokenId: t.tokenId, updateTime: t.updateTime });
        } else if (outcome === 'transient') {
          // Keep in claimedKeys + uncertainKeys so automatic replay never risks duplicate sends
          uncertainKeys.add(key);
          transientFailureCount++;
        } else {
          // Keep in claimedKeys + uncertainKeys so ambiguous outcomes are NEVER auto-resent
          uncertainKeys.add(key);
          ambiguousCount++;
        }
      }

      const failedCount = transientFailureCount + ambiguousCount;
      const nowIso = new Date().toISOString();
      const nextCursor = computeReleaseNextCursor({
        hasMore: plan.hasMore,
        claimedKeys,
        sentKeys,
        invalidKeys,
        uncertainKeys,
      });

      // 1. Persist durable outcome ledger separately from best-effort token deactivation.
      try {
        await firestoreCommit(env, accessToken, [
          {
            update: {
              name: firestoreDocumentName(env, `releaseDeliveries/${ledgerId}`),
              fields: {
                versionName: { stringValue: relBody.versionName },
                versionCode: { integerValue: String(relBody.versionCode) },
                status: { stringValue: plan.hasMore ? 'in_progress' : 'completed' },
                claimedKeys: { arrayValue: { values: [...claimedKeys].map((k) => ({ stringValue: k })) } },
                sentKeys: { arrayValue: { values: [...sentKeys].map((k) => ({ stringValue: k })) } },
                invalidKeys: { arrayValue: { values: [...invalidKeys].map((k) => ({ stringValue: k })) } },
                uncertainKeys: { arrayValue: { values: [...uncertainKeys].map((k) => ({ stringValue: k })) } },
                totalSentCount: { integerValue: String(sentKeys.size) },
                totalInvalidCount: { integerValue: String(invalidKeys.size) },
                totalUncertainCount: { integerValue: String(uncertainKeys.size) },
                skippedUserCount: { integerValue: String(skippedUserCount) },
                skippedVersionCount: { integerValue: String(skippedVersionCount) },
                claimedAt: { timestampValue: preservedClaimedAt },
                updatedAt: { timestampValue: nowIso },
                ...(!plan.hasMore ? { completedAt: { timestampValue: nowIso } } : {}),
              },
            },
          },
        ]);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        console.error('Failed to finalize release ledger after claim+send (tokens stay claimed)', {
          event: 'release_finalize_failed',
          ledgerId,
          error: sanitizeLogText(msg),
        });
        return jsonResponse({ ok: false, error: `Failed to persist release ledger: ${sanitizeLogText(msg)}` }, 500);
      }

      // 2. Best-effort batched soft-deactivation of conclusively invalid FCM tokens
      await firestoreBatchDeleteInvalidTokens(env, accessToken, invalidDeletes);

      console.log(
        JSON.stringify({
          event: 'release_notify_batch',
          versionCode: relBody.versionCode,
          ledgerId,
          payloadMode: isHybridPayloadEnabled(env.FCM_HYBRID_PAYLOAD_ENABLED) ? 'hybrid' : 'data_only',
          batchSize: plan.batch.length,
          sentCount,
          invalidTokenCount,
          transientFailureCount,
          ambiguousCount,
          hasMore: plan.hasMore,
          completed: !plan.hasMore,
          nextCursor,
        }),
      );

      return jsonResponse({
        ok: true,
        versionName: relBody.versionName,
        versionCode: relBody.versionCode,
        completed: !plan.hasMore,
        hasMore: plan.hasMore,
        nextCursor,
        batchSize: plan.batch.length,
        sentCount,
        invalidTokenCount,
        transientFailureCount,
        ambiguousCount,
        failedCount,
        totalSentCount: sentKeys.size,
        totalInvalidCount: invalidKeys.size,
        totalUncertainCount: uncertainKeys.size,
        totalClaimedCount: claimedKeys.size,
        skippedUserCount,
        skippedVersionCount,
        skippedAlreadyDelivered: plan.skippedAlreadyDelivered,
        estimatedSubrequests: plan.estimatedSubrequests,
      });
    }

    // --- Route: /official-notify (Authorized official "Krishna Eye Care · LensChoose" notifications) ---
    if (pathname === '/official-notify') {
      if (!env.RELEASE_TRIGGER_SECRET) {
        return jsonResponse({ error: 'Official notification secret is not configured' }, 503);
      }
      const authHeader = request.headers.get('Authorization') || '';
      const provided = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
      if (!provided || !timingSafeEqualStr(provided, env.RELEASE_TRIGGER_SECRET)) {
        return jsonResponse({ error: 'Unauthorized official notification trigger' }, 401);
      }

      let offBody: OfficialNotifyBody;
      try {
        offBody = (await request.json()) as OfficialNotifyBody;
      } catch {
        return jsonResponse({ error: 'Invalid JSON body' }, 400);
      }
      const cleanTitle = offBody.title?.trim().slice(0, 120);
      const cleanMessage = offBody.message?.trim().slice(0, 2000);
      if (!cleanTitle || !cleanMessage) {
        return jsonResponse({ error: 'title and message are required' }, 400);
      }

      const notifId =
        offBody.notificationId && /^[a-zA-Z0-9_-]{4,128}$/.test(offBody.notificationId)
          ? offBody.notificationId
          : `official_${Date.now()}`;

      const dedupErr = await checkRateLimitAndDedup('official_bot', notifId);
      if (dedupErr) {
        return jsonResponse({ error: dedupErr }, 429);
      }

      const accessToken = await getGoogleAccessToken(env);
      const [allUsers, adminDocs, tombstoneDocs] = await Promise.all([
        firestoreListUsersForOccasions(env, accessToken),
        firestoreListCollectionIds(env, accessToken, 'admins'),
        firestoreListCollectionIds(env, accessToken, 'staffRegistrationTombstones'),
      ]);
      const adminUidSet = new Set(adminDocs.map((d) => d.id).filter(Boolean));
      const tombstoneSet = new Set(tombstoneDocs.map((d) => d.id).filter(Boolean));
      const requestedSet =
        Array.isArray(offBody.recipientUids) && offBody.recipientUids.length > 0
          ? new Set(offBody.recipientUids.filter((u) => /^[a-zA-Z0-9_-]{1,128}$/.test(u)))
          : null;

      const eligible = allUsers.filter((u) => {
        if (!isRecipientEligible(u, adminUidSet, tombstoneSet.has(u.uid))) return false;
        if (requestedSet && !requestedSet.has(u.uid)) return false;
        return true;
      });

      const nowIso = new Date().toISOString();
      const recipientUids = eligible.map((u) => u.uid).slice(0, 500);
      const writes: Record<string, unknown>[] = [
        {
          update: {
            name: firestoreDocumentName(env, `notifications/${notifId}`),
            fields: {
              title: { stringValue: cleanTitle },
              message: { stringValue: cleanMessage },
              senderUid: { stringValue: 'system' },
              senderName: { stringValue: 'Krishna Eye Care · LensChoose' },
              senderEmail: { stringValue: 'system@lenschoose.app' },
              targetType: { stringValue: requestedSet ? 'selected' : 'all' },
              recipientUids: {
                arrayValue: { values: recipientUids.map((u) => ({ stringValue: u })) },
              },
              recipientCount: { integerValue: String(recipientUids.length) },
              type: { stringValue: 'notification' },
              createdAt: { timestampValue: nowIso },
            },
          },
        },
      ];
      for (const r of eligible.slice(0, 500)) {
        writes.push({
          update: {
            name: firestoreDocumentName(env, `notifications/${notifId}/recipients/${r.uid}`),
            fields: {
              uid: { stringValue: r.uid },
              displayName: { stringValue: (r.displayName || 'Staff').slice(0, 120) },
              email: { stringValue: (r.email || '').slice(0, 200) },
              ...(r.photoURL ? { photoURL: { stringValue: r.photoURL.slice(0, 2000) } } : {}),
              read: { booleanValue: false },
              readAt: { nullValue: null },
              createdAt: { timestampValue: nowIso },
            },
          },
        });
      }
      for (let i = 0; i < writes.length; i += 400) {
        await firestoreCommit(env, accessToken, writes.slice(i, i + 400));
      }

      const seenTokens = new Set<string>();
      const invalidDeletes: InvalidTokenTarget[] = [];
      let sentCount = 0;
      let invalidTokenCount = 0;
      let transientFailureCount = 0;
      let ambiguousCount = 0;
      for (const u of eligible) {
        const tokens = await firestoreListFcmTokens(env, accessToken, u.uid);
        for (const t of tokens) {
          const tok = t.token.trim();
          if (!tok || seenTokens.has(tok)) continue;
          seenTokens.add(tok);
          const outcome = await sendFcmMessage(
            env,
            accessToken,
            tok,
            cleanTitle,
            cleanMessage,
            { notificationId: notifId, type: 'notification' },
            t.appVersionCode,
          );
          if (outcome === 'sent') sentCount++;
          else if (outcome === 'invalid') {
            invalidTokenCount++;
            invalidDeletes.push({ uid: t.uid, tokenId: t.tokenId, updateTime: t.updateTime });
          } else if (outcome === 'transient') transientFailureCount++;
          else ambiguousCount++;
        }
      }
      await firestoreBatchDeleteInvalidTokens(env, accessToken, invalidDeletes);
      const failedCount = invalidTokenCount + transientFailureCount + ambiguousCount;

      return jsonResponse({
        ok: true,
        notificationId: notifId,
        recipientCount: recipientUids.length,
        uniqueTokenCount: seenTokens.size,
        sentCount,
        invalidTokenCount,
        transientFailureCount,
        ambiguousCount,
        failedCount,
      });
    }

    // --- Route: /occasion-simulate (Authorized isolated occasion simulation) ---
    if (pathname === '/occasion-simulate') {
      if (request.method !== 'POST') {
        return jsonResponse({ error: 'Method not allowed' }, 405);
      }
      if (!env.RELEASE_TRIGGER_SECRET) {
        return jsonResponse({ error: 'Occasion simulation secret is not configured' }, 503);
      }
      const authHeader = request.headers.get('Authorization') || '';
      const provided = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
      if (!provided || !timingSafeEqualStr(provided, env.RELEASE_TRIGGER_SECRET)) {
        return jsonResponse({ error: 'Unauthorized occasion simulation trigger' }, 401);
      }

      let simBody: OccasionSimulationInput;
      try {
        simBody = (await request.json()) as OccasionSimulationInput;
      } catch {
        return jsonResponse({ error: 'Invalid JSON body' }, 400);
      }

      const validation = validateOccasionSimulationRequest(
        simBody,
        env.ALLOW_LIVE_OCCASION_SIMULATION === 'true',
      );
      if (!validation.ok) {
        return jsonResponse({ error: validation.error }, validation.status);
      }

      const dedupKey = `occ_sim_${validation.scheduledTimeMs}_${validation.dryRun ? 'dry' : validation.recipientUid}_${validation.simulationKey}`;
      const rateErr = await checkRateLimitAndDedup('occasion_sim', dedupKey);
      if (rateErr) {
        return jsonResponse({ error: rateErr }, 429);
      }

      let cachedAccessToken: string | null = null;
      const pendingInvalidDeletes: InvalidTokenTarget[] = [];
      const ensureToken = async (): Promise<string> => {
        if (!cachedAccessToken) {
          cachedAccessToken = await getGoogleAccessToken(env);
        }
        return cachedAccessToken;
      };

      const simIdFor = (baseId: string) =>
        `sim_${baseId}_${validation.recipientUid}_${validation.simulationKey}`.slice(0, 128);

      const sweepResult = await runOccasionNotificationSweep({
        scheduledTimeMs: validation.scheduledTimeMs,
        dryRun: validation.dryRun,
        maxTransientRetries: 1,
        maxTotalTransientRetries: 5,
        now: () => Date.now(),
        deps: {
          listAdminUids: async () => {
            const tok = await ensureToken();
            const docs = await firestoreListCollectionIds(env, tok, 'admins');
            return docs.map((d) => d.id).filter((id) => id === validation.recipientUid);
          },
          listUsers: async () => {
            const tok = await ensureToken();
            const all = await firestoreListUsersForOccasions(env, tok);
            return all.filter((u) => u.uid === validation.recipientUid);
          },
          hasTombstone: async (uid) => {
            const tok = await ensureToken();
            const snap = await firestoreGetDoc(
              env,
              tok,
              `staffRegistrationTombstones/${encodeURIComponent(uid)}`,
            );
            return snap.exists;
          },
          listUserFcmTokens: async (uid) => {
            const tok = await ensureToken();
            const list = await firestoreListFcmTokens(env, tok, uid);
            return list.map((t) => ({
              tokenId: t.tokenId,
              token: t.token,
              appVersionCode: t.appVersionCode,
              updateTime: t.updateTime,
            }));
          },
          claimDeliveryLedger: async (occasion, nowIso) => {
            const tok = await ensureToken();
            const simId = simIdFor(occasion.notificationId);
            try {
              await firestoreCommit(env, tok, [
                {
                  update: {
                    name: firestoreDocumentName(env, `simOccasionDeliveries/${simId}`),
                    fields: {
                      notificationId: { stringValue: simId },
                      occasionId: { stringValue: occasion.id },
                      date: { stringValue: occasion.date },
                      recipientUid: { stringValue: validation.recipientUid },
                      status: { stringValue: 'claimed' },
                      claimedAt: { timestampValue: nowIso },
                    },
                  },
                  currentDocument: { exists: false },
                },
              ]);
              return true;
            } catch (err) {
              const msg = err instanceof Error ? err.message : String(err);
              if (isClaimConflictError(msg)) {
                return false;
              }
              throw err;
            }
          },
          saveNotificationRecord: async (occasion, recipients, nowIso) => {
            const tok = await ensureToken();
            const simId = simIdFor(occasion.notificationId);
            const target = recipients[0];
            if (!target) return;
            await firestoreCommit(env, tok, [
              {
                update: {
                  name: firestoreDocumentName(env, `notifications/${simId}`),
                  fields: {
                    title: { stringValue: occasion.title.slice(0, 120) },
                    message: { stringValue: occasion.message.slice(0, 2000) },
                    senderUid: { stringValue: 'system_occasions_sim' },
                    senderName: { stringValue: 'Krishna Eye Care · LensChoose' },
                    senderEmail: { stringValue: 'system@lenschoose.app' },
                    targetType: { stringValue: 'selected' },
                    recipientUids: { arrayValue: { values: [{ stringValue: target.uid }] } },
                    recipientCount: { integerValue: '1' },
                    type: { stringValue: 'notification' },
                    createdAt: { timestampValue: nowIso },
                  },
                },
                currentDocument: { exists: false },
              },
              {
                update: {
                  name: firestoreDocumentName(env, `notifications/${simId}/recipients/${target.uid}`),
                  fields: {
                    uid: { stringValue: target.uid },
                    displayName: { stringValue: (target.displayName || 'Staff').slice(0, 120) },
                    email: { stringValue: (target.email || '').slice(0, 200) },
                    ...(target.photoURL ? { photoURL: { stringValue: target.photoURL.slice(0, 2000) } } : {}),
                    read: { booleanValue: false },
                    readAt: { nullValue: null },
                    createdAt: { timestampValue: nowIso },
                  },
                },
                currentDocument: { exists: false },
              },
            ]);
          },
          finalizeDeliveryLedger: async (notificationId, stats, completedIso) => {
            const tok = await ensureToken();
            const simId = simIdFor(notificationId);
            await firestoreCommit(env, tok, [
              {
                updateMask: {
                  fieldPaths: [
                    'notificationId',
                    'occasionId',
                    'date',
                    'recipientUid',
                    'status',
                    'sentCount',
                    'invalidTokenCount',
                    'transientFailureCount',
                    'ambiguousCount',
                    'completedAt',
                  ],
                },
                update: {
                  name: firestoreDocumentName(env, `simOccasionDeliveries/${simId}`),
                  fields: {
                    notificationId: { stringValue: simId },
                    occasionId: { stringValue: stats.occasionId },
                    date: { stringValue: stats.date },
                    recipientUid: { stringValue: validation.recipientUid },
                    status: { stringValue: 'completed' },
                    sentCount: { integerValue: String(stats.sentCount) },
                    invalidTokenCount: { integerValue: String(stats.invalidTokenCount) },
                    transientFailureCount: { integerValue: String(stats.transientFailureCount) },
                    ambiguousCount: { integerValue: String(stats.ambiguousCount) },
                    completedAt: { timestampValue: completedIso },
                  },
                },
              },
            ]);
          },
          sendFcm: async ({ token, uid, tokenId, updateTime, title, body, notificationId, appVersionCode, ttlSeconds }) => {
            const tok = await ensureToken();
            const simId = simIdFor(notificationId);
            const sendResult = await sendFcmMessageDetailed(
              env,
              tok,
              token,
              title,
              body,
              { notificationId: simId, type: 'notification' },
              appVersionCode,
              ttlSeconds ?? OCCASION_FCM_TTL_SECONDS,
            );
            if (sendResult.outcome === 'invalid' && uid && tokenId) {
              pendingInvalidDeletes.push({ uid, tokenId, updateTime });
            }
            return sendResult.outcome;
          },
        },
      });

      if (pendingInvalidDeletes.length > 0 && cachedAccessToken) {
        await firestoreBatchDeleteInvalidTokens(env, cachedAccessToken, pendingInvalidDeletes);
      }

      return jsonResponse({
        ok: true,
        simulated: true,
        ...sweepResult,
      });
    }

    const authHeader = request.headers.get('Authorization') || '';
    if (!authHeader.startsWith('Bearer ')) {
      return jsonResponse({ error: 'Missing Bearer token' }, 401);
    }
    const idToken = authHeader.slice(7).trim();

    let caller: VerifiedFirebaseToken;
    try {
      caller = await verifyFirebaseIdToken(idToken, env.FIREBASE_PROJECT_ID);
    } catch (err) {
      return jsonResponse(
        { error: err instanceof Error ? err.message : 'Invalid Firebase ID token' },
        401,
      );
    }

    // --- Route: /feedback-notify (Staff feedback submission -> Admin-only push) ---
    if (pathname === '/feedback-notify') {
      let fbBody: FeedbackNotifyBody;
      try {
        fbBody = (await request.json()) as FeedbackNotifyBody;
      } catch {
        return jsonResponse({ error: 'Invalid JSON body' }, 400);
      }
      if (!fbBody.feedbackId || !/^[a-zA-Z0-9_-]{1,128}$/.test(fbBody.feedbackId)) {
        return jsonResponse({ error: 'Invalid feedbackId' }, 400);
      }

      const accessToken = await getGoogleAccessToken(env);

      const [callerAdmin, callerUser] = await Promise.all([
        firestoreGetDoc(env, accessToken, `admins/${caller.uid}`),
        firestoreGetDoc(env, accessToken, `users/${caller.uid}`),
      ]);
      const callerBlocked =
        callerUser.fields?.disabled?.booleanValue === true ||
        callerUser.fields?.deleted?.booleanValue === true;
      const callerApproved =
        !callerBlocked &&
        (callerAdmin.exists ||
          (callerUser.exists &&
            (!callerUser.fields?.approvalStatus?.stringValue ||
              callerUser.fields.approvalStatus.stringValue === 'approved')));
      if (!callerApproved) {
        return jsonResponse({ error: 'Forbidden: Approved staff required' }, 403);
      }

      const fbDoc = await firestoreGetDoc(env, accessToken, `feedbackSubmissions/${fbBody.feedbackId}`);
      if (!fbDoc.exists || fbDoc.fields?.uid?.stringValue !== caller.uid) {
        return jsonResponse({ error: 'Feedback record not found or ownership mismatch' }, 403);
      }

      const dedupErr = await checkRateLimitAndDedup(caller.uid, `fb_${fbBody.feedbackId}`);
      if (dedupErr) {
        return jsonResponse({ error: dedupErr }, 429);
      }

      const submitterName = (
        fbDoc.fields?.userName?.stringValue ||
        callerUser.fields?.displayName?.stringValue ||
        'Staff Member'
      ).slice(0, 80);

      const admins = await firestoreListCollectionIds(env, accessToken, 'admins');
      const invalidDeletes: InvalidTokenTarget[] = [];
      let sentCount = 0;
      for (const adm of admins) {
        if (!adm.id || adm.id === caller.uid) continue;
        const tokens = await firestoreListFcmTokens(env, accessToken, adm.id);
        for (const t of tokens) {
          const outcome = await sendFcmMessage(
            env,
            accessToken,
            t.token,
            'New Feedback Received',
            `New feedback received from ${submitterName}. Tap to view.`,
            {
              type: 'feedback',
              feedbackId: fbBody.feedbackId,
              notificationId: fbBody.notificationId || '',
            },
            t.appVersionCode,
          );
          if (outcome === 'sent') sentCount++;
          else if (outcome === 'invalid') {
            invalidDeletes.push({ uid: t.uid, tokenId: t.tokenId, updateTime: t.updateTime });
          }
        }
      }
      await firestoreBatchDeleteInvalidTokens(env, accessToken, invalidDeletes);

      return jsonResponse({ ok: true, feedbackId: fbBody.feedbackId, sentCount });
    }

    let body: SendRequestBody;
    try {
      body = (await request.json()) as SendRequestBody;
    } catch {
      return jsonResponse({ error: 'Invalid JSON body' }, 400);
    }

    if (
      !body.notificationId ||
      !/^[a-zA-Z0-9_-]{1,128}$/.test(body.notificationId) ||
      !body.title?.trim() ||
      !body.message?.trim() ||
      !Array.isArray(body.recipientUids) ||
      body.recipientUids.length === 0 ||
      body.recipientUids.length > MAX_RECIPIENTS
    ) {
      return jsonResponse({ error: 'Invalid notification payload' }, 400);
    }

    let accessToken: string;
    try {
      accessToken = await getGoogleAccessToken(env);
    } catch (err) {
      return jsonResponse(
        { error: err instanceof Error ? err.message : 'Service account auth failed' },
        500,
      );
    }

    // Server-side Admin authorization strictly via Firestore /admins/{uid}
    const adminDoc = await firestoreGetDoc(env, accessToken, `admins/${caller.uid}`);
    if (!adminDoc.exists) {
      return jsonResponse({ error: 'Forbidden: Admin access required' }, 403);
    }

    // Verify notification record exists and belongs to caller
    const notifDoc = await firestoreGetDoc(env, accessToken, `notifications/${body.notificationId}`);
    if (!notifDoc.exists || notifDoc.fields?.senderUid?.stringValue !== caller.uid) {
      return jsonResponse({ error: 'Notification record not found or sender mismatch' }, 403);
    }

    const limitErr = await checkRateLimitAndDedup(caller.uid, body.notificationId);
    if (limitErr) {
      return jsonResponse({ error: limitErr }, 429);
    }

    const allowedRecipientSet = new Set(
      (notifDoc.fields?.recipientUids?.arrayValue?.values ?? [])
        .map((v) => v.stringValue || '')
        .filter(Boolean),
    );

    // Validate recipients against notification recipientUids + current approval status
    const uniqueUids = Array.from(new Set(body.recipientUids)).filter(
      (id) => /^[a-zA-Z0-9_-]{1,128}$/.test(id) && allowedRecipientSet.has(id),
    );
    const invalidDeletes: InvalidTokenTarget[] = [];
    let sentCount = 0;
    let skippedCount = 0;
    let invalidTokenCount = 0;
    let transientFailureCount = 0;
    let ambiguousCount = 0;

    for (const uid of uniqueUids) {
      const userDoc = await firestoreGetDoc(env, accessToken, `users/${uid}`);
      if (!userDoc.exists) {
        skippedCount++;
        continue;
      }
      if (
        userDoc.fields?.disabled?.booleanValue === true ||
        userDoc.fields?.deleted?.booleanValue === true
      ) {
        skippedCount++;
        continue;
      }
      const role = userDoc.fields?.role?.stringValue;
      const approval = userDoc.fields?.approvalStatus?.stringValue;
      const isApproved = role === 'admin' || !approval || approval === 'approved';
      if (!isApproved) {
        skippedCount++;
        continue;
      }

      const tokens = await firestoreListFcmTokens(env, accessToken, uid);
      for (const tokenObj of tokens) {
        const outcome = await sendFcmMessage(
          env,
          accessToken,
          tokenObj.token,
          body.title.trim(),
          body.message.trim(),
          {
            notificationId: body.notificationId,
            ...(body.type ? { type: String(body.type).slice(0, 40) } : {}),
            ...(body.feedbackId ? { feedbackId: String(body.feedbackId).slice(0, 128) } : {}),
          },
          tokenObj.appVersionCode,
        );
        if (outcome === 'sent') sentCount++;
        else if (outcome === 'invalid') {
          invalidTokenCount++;
          invalidDeletes.push({ uid: tokenObj.uid, tokenId: tokenObj.tokenId, updateTime: tokenObj.updateTime });
        } else if (outcome === 'transient') transientFailureCount++;
        else ambiguousCount++;
      }
    }
    await firestoreBatchDeleteInvalidTokens(env, accessToken, invalidDeletes);

    return jsonResponse({
      ok: true,
      notificationId: body.notificationId,
      sentCount,
      skippedCount,
      invalidTokenCount,
      transientFailureCount,
      ambiguousCount,
    });
  },
};
