import {
  authorizeB2,
  deleteFileFromB2,
  getSignedB2DownloadUrl,
  uploadStreamToB2,
  type B2Env,
} from './b2Client';

/**
 * Isolated Cloudflare Worker for LensChoose Private Brand Media Storage (Backblaze B2).
 *
 * Kept strictly separate from `lenschoose-notifications` so push notifications,
 * scheduled staff registration recovery, and ledgers are completely unaffected.
 *
 * Security guarantees:
 * 1. Verifies caller's Firebase ID Token (RS256 signature, aud, iss, exp, email_verified).
 * 2. Authorizes role directly against live Firestore (/admins/{uid} and /users/{uid}).
 * 3. Admin-only: POST /media/upload, DELETE /media/:mediaId
 * 4. Approved-staff & Admin only: GET /media/sign?mediaId=..., GET /media/stream/:mediaId
 * 5. Pending, rejected, revoked, and unauthenticated callers are strictly denied.
 * 6. Zero B2 credentials exposed to frontend, APK, or Git.
 * 7. Zero full-file buffering in Worker RAM; supports HTTP Range seeking (206 Partial Content).
 */

export interface Env extends B2Env {
  HMAC_SIGNING_SECRET?: string;
  FIREBASE_PROJECT_ID: string;
  FIREBASE_DATABASE_ID: string;
  FIREBASE_SERVICE_ACCOUNT_JSON?: string;
  FIREBASE_CLIENT_EMAIL?: string;
  FIREBASE_PRIVATE_KEY?: string;
  SIGNED_URL_TTL_SECONDS?: string;
  MAX_IMAGE_BYTES?: string;
  MAX_VIDEO_BYTES?: string;
  ALLOWED_ORIGINS?: string;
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

const GOOGLE_JWK_URL =
  'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';
const ALLOWED_IMAGE_MIMES = new Set(['image/webp', 'image/jpeg', 'image/png']);
const ALLOWED_VIDEO_MIMES = new Set(['video/mp4']);
const UPLOAD_RATE_LIMIT_PER_HOUR = 30;

let cachedJwks: { keys: JwkKey[]; expiresAt: number } | null = null;
let cachedOAuth: { token: string; expiresAt: number } | null = null;

function corsHeaders(origin?: string | null): Record<string, string> {
  return {
    'Access-Control-Allow-Origin': origin || '*',
    'Access-Control-Allow-Headers': 'Authorization, Content-Type, X-Brand-Id, X-Media-Id, X-Media-Type, Range',
    'Access-Control-Expose-Headers': 'Accept-Ranges, Content-Length, Content-Range, Content-Type',
    'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
  };
}

function jsonResponse(body: unknown, status = 200, origin?: string | null): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      ...corsHeaders(origin),
    },
  });
}

function base64UrlToUint8Array(input: string): Uint8Array {
  const normalized = input.replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
  const binary = atob(padded);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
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
  if (!res.ok) throw new Error('Failed to fetch Google JWKs.');
  const data = (await res.json()) as { keys?: JwkKey[] };
  const keys = data.keys ?? [];
  cachedJwks = { keys, expiresAt: now + 3600_000 };
  return keys;
}

export async function verifyFirebaseIdToken(
  idToken: string,
  projectId: string,
): Promise<VerifiedFirebaseToken> {
  const parts = idToken.split('.');
  if (parts.length !== 3) throw new Error('Malformed JWT.');
  const [headerB64, payloadB64, sigB64] = parts;
  const header = JSON.parse(new TextDecoder().decode(base64UrlToUint8Array(headerB64))) as {
    alg?: string;
    kid?: string;
  };
  if (header.alg !== 'RS256' || !header.kid) {
    throw new Error('Unsupported JWT algorithm or missing kid.');
  }
  const keys = await getGoogleJwks();
  const jwk = keys.find((k) => k.kid === header.kid);
  if (!jwk) throw new Error('Matching JWK not found.');

  const key = await crypto.subtle.importKey(
    'jwk',
    { kty: jwk.kty, n: jwk.n, e: jwk.e, alg: 'RS256', ext: true },
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['verify'],
  );
  const ok = await crypto.subtle.verify(
    'RSASSA-PKCS1-v1_5',
    key,
    new Uint8Array(base64UrlToUint8Array(sigB64)).buffer,
    new TextEncoder().encode(`${headerB64}.${payloadB64}`),
  );
  if (!ok) throw new Error('Invalid JWT signature.');

  const payload = JSON.parse(new TextDecoder().decode(base64UrlToUint8Array(payloadB64))) as {
    aud?: string;
    iss?: string;
    sub?: string;
    exp?: number;
    email?: string;
    email_verified?: boolean;
  };
  const nowSec = Math.floor(Date.now() / 1000);
  if (payload.aud !== projectId) throw new Error('Token audience mismatch.');
  if (payload.iss !== `https://securetoken.google.com/${projectId}`) {
    throw new Error('Token issuer mismatch.');
  }
  if (!payload.sub || typeof payload.exp !== 'number' || payload.exp <= nowSec) {
    throw new Error('Token expired or missing subject.');
  }
  if (!payload.email_verified) {
    throw new Error('Email is not verified.');
  }
  return { uid: payload.sub, email: payload.email || '', email_verified: true };
}

function pemToArrayBuffer(pem: string): ArrayBuffer {
  const b64 = pem
    .replace(/\\n/g, '\n')
    .replace(/-----BEGIN PRIVATE KEY-----/g, '')
    .replace(/-----END PRIVATE KEY-----/g, '')
    .replace(/\s+/g, '');
  return new Uint8Array(base64UrlToUint8Array(b64.replace(/\+/g, '-').replace(/\//g, '_'))).buffer;
}

function resolveServiceAccount(env: Env): { clientEmail: string; privateKey: string } {
  if (env.FIREBASE_SERVICE_ACCOUNT_JSON) {
    const parsed = JSON.parse(env.FIREBASE_SERVICE_ACCOUNT_JSON) as {
      client_email?: string;
      private_key?: string;
      project_id?: string;
    };
    if (parsed.project_id && env.FIREBASE_PROJECT_ID && parsed.project_id !== env.FIREBASE_PROJECT_ID) {
      throw new Error('Service account project_id mismatch.');
    }
    if (parsed.client_email && parsed.private_key) {
      return { clientEmail: parsed.client_email, privateKey: parsed.private_key };
    }
  }
  if (env.FIREBASE_CLIENT_EMAIL && env.FIREBASE_PRIVATE_KEY) {
    return { clientEmail: env.FIREBASE_CLIENT_EMAIL, privateKey: env.FIREBASE_PRIVATE_KEY };
  }
  throw new Error('Firebase service account secrets are not configured.');
}

async function getGoogleOAuthToken(env: Env): Promise<string> {
  const now = Date.now();
  if (cachedOAuth && cachedOAuth.expiresAt > now) {
    return cachedOAuth.token;
  }
  const { clientEmail, privateKey } = resolveServiceAccount(env);
  const iat = Math.floor(now / 1000);
  const exp = iat + 3600;
  const enc = new TextEncoder();
  const header = uint8ArrayToBase64Url(enc.encode(JSON.stringify({ alg: 'RS256', typ: 'JWT' })));
  const claim = uint8ArrayToBase64Url(
    enc.encode(
      JSON.stringify({
        iss: clientEmail,
        scope: 'https://www.googleapis.com/auth/datastore',
        aud: 'https://oauth2.googleapis.com/token',
        iat,
        exp,
      }),
    ),
  );
  const key = await crypto.subtle.importKey(
    'pkcs8',
    pemToArrayBuffer(privateKey),
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const sig = new Uint8Array(
    await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, enc.encode(`${header}.${claim}`)),
  );
  const assertion = `${header}.${claim}.${uint8ArrayToBase64Url(sig)}`;
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion,
    }),
  });
  if (!res.ok) throw new Error(`OAuth token exchange failed (${res.status}).`);
  const data = (await res.json()) as { access_token: string; expires_in?: number };
  cachedOAuth = {
    token: data.access_token,
    expiresAt: now + Math.max(60, (data.expires_in ?? 3600) - 120) * 1000,
  };
  return data.access_token;
}

interface FirestoreDoc {
  fields?: Record<string, { stringValue?: string; booleanValue?: boolean; integerValue?: string }>;
}

async function getFirestoreDoc(
  env: Env,
  oauthToken: string,
  path: string,
): Promise<FirestoreDoc | null> {
  const dbId = env.FIREBASE_DATABASE_ID || '(default)';
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(env.FIREBASE_PROJECT_ID)}/databases/${encodeURIComponent(dbId)}/documents/${path}`;
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${oauthToken}` },
  });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`Firestore GET failed (${res.status}).`);
  return (await res.json()) as FirestoreDoc;
}

function sanitizeId(value: string | null): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(trimmed)) return null;
  return trimmed;
}

function mimeToExt(mime: string): string {
  switch (mime) {
    case 'image/webp':
      return 'webp';
    case 'image/jpeg':
      return 'jpg';
    case 'image/png':
      return 'png';
    case 'video/mp4':
      return 'mp4';
    default:
      return 'bin';
  }
}

async function checkAdmin(env: Env, oauthToken: string, uid: string): Promise<boolean> {
  const adminDoc = await getFirestoreDoc(env, oauthToken, `admins/${uid}`);
  return Boolean(adminDoc);
}

async function checkApprovedStaff(env: Env, oauthToken: string, uid: string): Promise<{ isAdmin: boolean; isApproved: boolean }> {
  const isAdmin = await checkAdmin(env, oauthToken, uid);
  if (isAdmin) return { isAdmin: true, isApproved: true };
  const userDoc = await getFirestoreDoc(env, oauthToken, `users/${uid}`);
  if (!userDoc) return { isAdmin: false, isApproved: false };
  const status = userDoc.fields?.approvalStatus?.stringValue;
  // Legacy users without approvalStatus remain approved; pending/rejected/revoked denied
  return { isAdmin: false, isApproved: !status || status === 'approved' };
}

async function enforceHourlyUploadLimit(uid: string): Promise<boolean> {
  try {
    const cache = (caches as unknown as { default: Cache }).default;
    const hourKey = Math.floor(Date.now() / 3600_000);
    const keyUrl = new Request(`https://rate-limit.internal/media-upload/${encodeURIComponent(uid)}/${hourKey}`);
    const existing = await cache.match(keyUrl);
    const count = existing ? Number(await existing.text()) || 0 : 0;
    if (count >= UPLOAD_RATE_LIMIT_PER_HOUR) {
      return false;
    }
    await cache.put(
      keyUrl,
      new Response(String(count + 1), { headers: { 'Cache-Control': 'max-age=3600' } }),
    );
    return true;
  } catch {
    return true;
  }
}

async function signStreamToken(
  env: Env,
  mediaId: string,
  uid: string,
  exp: number,
): Promise<string> {
  const secretSource = env.HMAC_SIGNING_SECRET?.trim();
  if (!secretSource || secretSource.length < 32) {
    throw new Error('HMAC_SIGNING_SECRET is not configured.');
  }
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(secretSource),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const sig = new Uint8Array(
    await crypto.subtle.sign('HMAC', key, enc.encode(`${mediaId}|${uid}|${exp}`)),
  );
  return uint8ArrayToBase64Url(sig);
}

async function verifyStreamToken(
  env: Env,
  mediaId: string,
  uid: string,
  exp: number,
  providedSig: string,
): Promise<boolean> {
  if (!Number.isFinite(exp) || exp <= Math.floor(Date.now() / 1000)) {
    return false;
  }
  const expected = await signStreamToken(env, mediaId, uid, exp);
  if (expected.length !== providedSig.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i++) {
    diff |= expected.charCodeAt(i) ^ providedSig.charCodeAt(i);
  }
  return diff === 0;
}

function detectSignatureMime(header: Uint8Array): string | null {
  if (header.length < 4) return null;
  if (header[0] === 0x89 && header[1] === 0x50 && header[2] === 0x4e && header[3] === 0x47) {
    return 'image/png';
  }
  if (header[0] === 0xff && header[1] === 0xd8 && header[2] === 0xff) {
    return 'image/jpeg';
  }
  if (
    header.length >= 12 &&
    header[0] === 0x52 && header[1] === 0x49 && header[2] === 0x46 && header[3] === 0x46 &&
    header[8] === 0x57 && header[9] === 0x45 && header[10] === 0x42 && header[11] === 0x50
  ) {
    return 'image/webp';
  }
  if (
    header.length >= 12 &&
    header[4] === 0x66 && header[5] === 0x74 && header[6] === 0x79 && header[7] === 0x70
  ) {
    const brand = String.fromCharCode(header[8], header[9], header[10], header[11]);
    if (brand === 'qt  ') return 'video/quicktime';
    return 'video/mp4';
  }
  return null;
}

async function isParentBrandActive(env: Env, oauthToken: string, brandId: string): Promise<boolean> {
  if (!brandId || !/^[a-zA-Z0-9_-]{1,128}$/.test(brandId)) return false;
  const brandDoc = await getFirestoreDoc(env, oauthToken, `brands/${brandId}`);
  return Boolean(brandDoc && brandDoc.fields?.isActive?.booleanValue === true);
}

function getBearerToken(request: Request): string | null {
  const header = request.headers.get('Authorization') || '';
  if (!header.startsWith('Bearer ')) return null;
  const token = header.slice(7).trim();
  return token || null;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const origin = request.headers.get('Origin');
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders(origin) });
    }

    const url = new URL(request.url);

    try {
      if (url.pathname === '/health' && request.method === 'GET') {
        return jsonResponse(
          {
            ok: true,
            service: 'lenschoose-media',
            provider: 'backblaze-b2-private',
            configured: Boolean(
              env.B2_KEY_ID &&
                env.B2_APPLICATION_KEY &&
                env.B2_BUCKET_ID &&
                env.B2_BUCKET_NAME &&
                env.HMAC_SIGNING_SECRET &&
                (env.FIREBASE_SERVICE_ACCOUNT_JSON ||
                  (env.FIREBASE_CLIENT_EMAIL && env.FIREBASE_PRIVATE_KEY)),
            ),
          },
          200,
          origin,
        );
      }

      // GET /media/stream/:mediaId (CORS-free proxied streaming; accepts Bearer token OR short-lived HMAC query token)
      // Handled BEFORE strict Bearer check because HTML5 <video>/<img> tags cannot attach Authorization headers.
      if (url.pathname.startsWith('/media/stream/') && request.method === 'GET') {
        const mediaId = sanitizeId(url.pathname.slice('/media/stream/'.length));
        if (!mediaId) {
          return jsonResponse({ error: 'Invalid mediaId.' }, 400, origin);
        }

        const bearer = getBearerToken(request);
        let streamUid: string | null = null;

        if (bearer) {
          try {
            const verified = await verifyFirebaseIdToken(bearer, env.FIREBASE_PROJECT_ID);
            streamUid = verified.uid;
          } catch {
            return jsonResponse({ error: 'Invalid or expired authentication token.' }, 401, origin);
          }
        } else {
          const qUid = sanitizeId(url.searchParams.get('uid'));
          const qExp = Number(url.searchParams.get('exp') || '0');
          const qSig = url.searchParams.get('sig') || '';
          if (!qUid || !qSig || !qExp) {
            return jsonResponse({ error: 'Missing stream authorization.' }, 401, origin);
          }
          const validSig = await verifyStreamToken(env, mediaId, qUid, qExp, qSig);
          if (!validSig) {
            return jsonResponse({ error: 'Invalid or expired stream token.' }, 401, origin);
          }
          streamUid = qUid;
        }

        const oauthForStream = await getGoogleOAuthToken(env);
        const access = await checkApprovedStaff(env, oauthForStream, streamUid);
        if (!access.isApproved) {
          return jsonResponse({ error: 'Approved staff access required.' }, 403, origin);
        }

        const mediaDoc = await getFirestoreDoc(env, oauthForStream, `brandMedia/${mediaId}`);
        if (!mediaDoc) {
          return jsonResponse({ error: 'Media record not found.' }, 404, origin);
        }

        const isActive = mediaDoc.fields?.isActive?.booleanValue === true;
        if (!isActive && !access.isAdmin) {
          return jsonResponse({ error: 'Media is not active.' }, 403, origin);
        }

        const parentBrandId = mediaDoc.fields?.brandId?.stringValue || '';
        if (!access.isAdmin) {
          const parentActive = await isParentBrandActive(env, oauthForStream, parentBrandId);
          if (!parentActive) {
            return jsonResponse({ error: 'Parent brand is inactive or deleted.' }, 403, origin);
          }
        }

        const storagePath = mediaDoc.fields?.storagePath?.stringValue || '';
        if (
          !storagePath.startsWith('brand-media/') ||
          storagePath.includes('..') ||
          !/^brand-media\/[a-zA-Z0-9_-]+\/(images|videos)\/[a-zA-Z0-9_-]+\.(webp|jpg|png|mp4)$/.test(storagePath)
        ) {
          return jsonResponse({ error: 'Invalid storagePath.' }, 400, origin);
        }

        const session = await authorizeB2(env);
        const signed = await getSignedB2DownloadUrl({
          session,
          storagePath,
          validDurationSeconds: 120,
        });

        const upstreamHeaders: Record<string, string> = {};
        const rangeHeader = request.headers.get('Range');
        if (rangeHeader) {
          upstreamHeaders.Range = rangeHeader;
        }

        const upstreamRes = await fetch(signed.url, { headers: upstreamHeaders });
        const outHeaders = new Headers(corsHeaders(origin));
        for (const h of ['Content-Type', 'Content-Length', 'Content-Range', 'Accept-Ranges', 'ETag']) {
          const val = upstreamRes.headers.get(h);
          if (val) outHeaders.set(h, val);
        }
        if (!outHeaders.has('Accept-Ranges')) {
          outHeaders.set('Accept-Ranges', 'bytes');
        }
        outHeaders.set('Cache-Control', 'private, no-store');

        return new Response(upstreamRes.body, {
          status: upstreamRes.status,
          headers: outHeaders,
        });
      }

      const idToken = getBearerToken(request);
      if (!idToken) {
        return jsonResponse({ error: 'Missing Authorization Bearer token.' }, 401, origin);
      }

      let caller: VerifiedFirebaseToken;
      try {
        caller = await verifyFirebaseIdToken(idToken, env.FIREBASE_PROJECT_ID);
      } catch {
        return jsonResponse({ error: 'Invalid or expired authentication token.' }, 401, origin);
      }

      const oauthToken = await getGoogleOAuthToken(env);

      // POST /media/upload (Admin only, streaming zero-buffer upload to private B2 bucket)
      if (url.pathname === '/media/upload' && request.method === 'POST') {
        const isAdmin = await checkAdmin(env, oauthToken, caller.uid);
        if (!isAdmin) {
          return jsonResponse({ error: 'Admin authorization required.' }, 403, origin);
        }

        const withinRateLimit = await enforceHourlyUploadLimit(caller.uid);
        if (!withinRateLimit) {
          return jsonResponse({ error: 'Hourly upload limit reached. Please try again later.' }, 429, origin);
        }

        const brandId = sanitizeId(request.headers.get('X-Brand-Id'));
        const mediaId = sanitizeId(request.headers.get('X-Media-Id'));
        const mediaType = request.headers.get('X-Media-Type');
        const contentType = (request.headers.get('Content-Type') || '').split(';')[0].trim().toLowerCase();
        const contentLength = Number(request.headers.get('Content-Length') || '0');

        if (!brandId || !mediaId || (mediaType !== 'image' && mediaType !== 'video')) {
          return jsonResponse({ error: 'Invalid X-Brand-Id, X-Media-Id, or X-Media-Type header.' }, 400, origin);
        }

        const maxImage = Number(env.MAX_IMAGE_BYTES) || 10 * 1024 * 1024;
        const maxVideo = Number(env.MAX_VIDEO_BYTES) || 50 * 1024 * 1024;

        if (mediaType === 'image') {
          if (!ALLOWED_IMAGE_MIMES.has(contentType)) {
            return jsonResponse({ error: 'Unsupported image format. Allowed: WebP, JPEG, PNG.' }, 400, origin);
          }
          if (!Number.isFinite(contentLength) || contentLength < 1 || contentLength > maxImage) {
            return jsonResponse({ error: `Image size must be between 1 byte and ${maxImage} bytes.` }, 413, origin);
          }
        } else {
          if (!ALLOWED_VIDEO_MIMES.has(contentType)) {
            return jsonResponse(
              { error: 'Unsupported video format. Upload MP4 (H.264 video + AAC-LC audio).' },
              400,
              origin,
            );
          }
          if (!Number.isFinite(contentLength) || contentLength < 1 || contentLength > maxVideo) {
            return jsonResponse({ error: `Video size must be between 1 byte and ${maxVideo} bytes.` }, 413, origin);
          }
        }

        if (!request.body) {
          return jsonResponse({ error: 'Empty request body.' }, 400, origin);
        }

        // Verify actual file header signature & streamed byte count (not full-frame transcoding)
        const reader = request.body.getReader();
        const firstRead = await reader.read();
        if (firstRead.done || !firstRead.value || firstRead.value.byteLength < 12) {
          await reader.cancel().catch(() => {});
          return jsonResponse({ error: 'File is empty or truncated.' }, 400, origin);
        }
        const detectedMime = detectSignatureMime(firstRead.value.slice(0, 16));
        if (!detectedMime || detectedMime !== contentType) {
          await reader.cancel().catch(() => {});
          return jsonResponse(
            {
              error: `Uploaded file signature (${detectedMime || 'unknown'}) does not match declared Content-Type (${contentType}).`,
            },
            400,
            origin,
          );
        }

        const maxAllowed = mediaType === 'image' ? maxImage : maxVideo;
        let receivedBytes = firstRead.value.byteLength;
        const verifiedStream = new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(firstRead.value);
          },
          async pull(controller) {
            const { done, value } = await reader.read();
            if (done) {
              controller.close();
              return;
            }
            receivedBytes += value.byteLength;
            if (receivedBytes > maxAllowed) {
              controller.error(new Error('Upload exceeded allowed byte limit.'));
              await reader.cancel().catch(() => {});
              return;
            }
            controller.enqueue(value);
          },
          cancel() {
            void reader.cancel().catch(() => {});
          },
        });

        const storagePath = `brand-media/${brandId}/${mediaType}s/${mediaId}.${mimeToExt(contentType)}`;
        const session = await authorizeB2(env);
        let uploaded;
        try {
          uploaded = await uploadStreamToB2({
            session,
            storagePath,
            contentType,
            contentLength,
            body: verifiedStream,
          });
        } catch (uploadErr) {
          await deleteFileFromB2({ session, storagePath }).catch(() => {});
          throw uploadErr;
        }

        return jsonResponse(
          {
            ok: true,
            storageProvider: 'backblaze-b2',
            storagePath: uploaded.fileName,
            sizeBytes: uploaded.contentLength,
            receivedBytes,
          },
          201,
          origin,
        );
      }

      // GET /media/sign?mediaId=... (Admin or Approved Staff -> short-lived prefix-scoped B2 URL)
      if (url.pathname === '/media/sign' && request.method === 'GET') {
        const mediaId = sanitizeId(url.searchParams.get('mediaId'));
        if (!mediaId) {
          return jsonResponse({ error: 'Invalid mediaId.' }, 400, origin);
        }

        const access = await checkApprovedStaff(env, oauthToken, caller.uid);
        if (!access.isApproved) {
          return jsonResponse({ error: 'Approved staff access required.' }, 403, origin);
        }

        const mediaDoc = await getFirestoreDoc(env, oauthToken, `brandMedia/${mediaId}`);
        if (!mediaDoc) {
          return jsonResponse({ error: 'Media record not found.' }, 404, origin);
        }

        const isActive = mediaDoc.fields?.isActive?.booleanValue === true;
        if (!isActive && !access.isAdmin) {
          return jsonResponse({ error: 'Media is not active.' }, 403, origin);
        }

        const parentBrandId = mediaDoc.fields?.brandId?.stringValue || '';
        if (!access.isAdmin) {
          const parentActive = await isParentBrandActive(env, oauthToken, parentBrandId);
          if (!parentActive) {
            return jsonResponse({ error: 'Parent brand is inactive or deleted.' }, 403, origin);
          }
        }

        const storagePath = mediaDoc.fields?.storagePath?.stringValue || '';
        if (
          !storagePath.startsWith('brand-media/') ||
          storagePath.includes('..') ||
          !/^brand-media\/[a-zA-Z0-9_-]+\/(images|videos)\/[a-zA-Z0-9_-]+\.(webp|jpg|png|mp4)$/.test(storagePath)
        ) {
          return jsonResponse({ error: 'Invalid storagePath.' }, 400, origin);
        }

        const ttl = Math.max(60, Math.min(3600, Number(env.SIGNED_URL_TTL_SECONDS) || 300));
        const expSec = Math.floor(Date.now() / 1000) + ttl;
        const sig = await signStreamToken(env, mediaId, caller.uid, expSec);
        const streamUrl = `${url.origin}/media/stream/${encodeURIComponent(mediaId)}?uid=${encodeURIComponent(caller.uid)}&exp=${expSec}&sig=${encodeURIComponent(sig)}`;

        return jsonResponse(
          {
            url: streamUrl,
            expiresAtMs: expSec * 1000,
            supportsRange: true,
            proxied: true,
          },
          200,
          origin,
        );
      }

      // DELETE /media/:mediaId (Admin only)
      if (url.pathname.startsWith('/media/') && request.method === 'DELETE') {
        const mediaId = sanitizeId(url.pathname.slice('/media/'.length));
        if (!mediaId) {
          return jsonResponse({ error: 'Invalid mediaId.' }, 400, origin);
        }

        const isAdmin = await checkAdmin(env, oauthToken, caller.uid);
        if (!isAdmin) {
          return jsonResponse({ error: 'Admin authorization required.' }, 403, origin);
        }

        const mediaDoc = await getFirestoreDoc(env, oauthToken, `brandMedia/${mediaId}`);
        const storagePath = mediaDoc?.fields?.storagePath?.stringValue || '';
        if (!storagePath.startsWith('brand-media/') || storagePath.includes('..')) {
          return jsonResponse({ error: 'Media record not found or invalid storagePath.' }, 404, origin);
        }

        const session = await authorizeB2(env);
        const deletedVersions = await deleteFileFromB2({ session, storagePath });
        return jsonResponse({ ok: true, deletedVersions }, 200, origin);
      }

      return jsonResponse({ error: 'Not found.' }, 404, origin);
    } catch (err) {
      return jsonResponse(
        { error: err instanceof Error ? err.message : 'Internal server error.' },
        500,
        origin,
      );
    }
  },
};
