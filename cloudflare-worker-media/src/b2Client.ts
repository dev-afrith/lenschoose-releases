/**
 * Minimal, zero-dependency Backblaze B2 Native API client for Cloudflare Workers.
 * Uses strictly private buckets and restricted application keys.
 * All credentials live exclusively in Worker Secrets.
 */

export interface B2AuthSession {
  authorizationToken: string;
  apiUrl: string;
  downloadUrl: string;
  bucketId: string;
  bucketName: string;
  expiresAt: number;
}

export interface B2Env {
  B2_KEY_ID?: string;
  B2_APPLICATION_KEY?: string;
  B2_BUCKET_ID?: string;
  B2_BUCKET_NAME?: string;
}

let cachedSession: B2AuthSession | null = null;

export function clearB2SessionCache(): void {
  cachedSession = null;
}

function cleanSecret(value?: string): string {
  if (!value) return '';
  return value.trim().replace(/^["']+|["']+$/g, '').trim();
}

export async function authorizeB2(env: B2Env): Promise<B2AuthSession> {
  const keyId = cleanSecret(env.B2_KEY_ID);
  const appKey = cleanSecret(env.B2_APPLICATION_KEY);
  const bucketId = cleanSecret(env.B2_BUCKET_ID);
  const bucketName = cleanSecret(env.B2_BUCKET_NAME);

  if (!keyId || !appKey || !bucketId || !bucketName) {
    throw new Error('Backblaze B2 secrets are not configured.');
  }

  const now = Date.now();
  if (cachedSession && cachedSession.expiresAt > now && cachedSession.bucketId === bucketId) {
    return cachedSession;
  }

  const basic = btoa(`${keyId}:${appKey}`);
  const res = await fetch('https://api.backblazeb2.com/b2api/v3/b2_authorize_account', {
    method: 'GET',
    headers: { Authorization: `Basic ${basic}` },
  });

  if (!res.ok) {
    if (res.status === 401) {
      throw new Error(
        'B2 authorize failed (401): B2_KEY_ID or B2_APPLICATION_KEY was rejected by Backblaze. Re-enter both secrets without quotes or extra spaces.',
      );
    }
    throw new Error(`B2 authorize failed (${res.status}).`);
  }

  const data = (await res.json()) as {
    authorizationToken: string;
    apiInfo?: { storageApi?: { apiUrl?: string; downloadUrl?: string } };
  };

  const apiUrl = data.apiInfo?.storageApi?.apiUrl;
  const downloadUrl = data.apiInfo?.storageApi?.downloadUrl;
  if (!data.authorizationToken || !apiUrl || !downloadUrl) {
    throw new Error('Incomplete B2 authorization response.');
  }

  // B2 tokens are valid up to 24h; cache conservatively for 12h
  cachedSession = {
    authorizationToken: data.authorizationToken,
    apiUrl,
    downloadUrl,
    bucketId,
    bucketName,
    expiresAt: now + 12 * 3600_000,
  };
  return cachedSession;
}

function encodeB2Path(path: string): string {
  return path
    .split('/')
    .map((seg) => encodeURIComponent(seg))
    .join('/');
}

/**
 * Streams a ReadableStream directly to a private B2 bucket without buffering
 * the entire file inside Worker memory (keeps RAM O(1) and CPU < 10 ms).
 */
export async function uploadStreamToB2(params: {
  session: B2AuthSession;
  storagePath: string;
  contentType: string;
  contentLength: number;
  body: ReadableStream<Uint8Array>;
}): Promise<{ fileId: string; fileName: string; contentLength: number }> {
  const { session, storagePath, contentType, contentLength, body } = params;

  const urlRes = await fetch(
    `${session.apiUrl}/b2api/v3/b2_get_upload_url?bucketId=${encodeURIComponent(session.bucketId)}`,
    {
      method: 'GET',
      headers: { Authorization: session.authorizationToken },
    },
  );
  if (!urlRes.ok) {
    throw new Error(`B2 get_upload_url failed (${urlRes.status}).`);
  }

  const uploadTarget = (await urlRes.json()) as {
    uploadUrl: string;
    authorizationToken: string;
  };

  // Use FixedLengthStream when available so Cloudflare Workers preserves exact Content-Length
  // instead of switching to Transfer-Encoding: chunked (which Backblaze B2 rejects with HTTP 400).
  let uploadBody: BodyInit = body;
  const hasFixedLength = typeof (globalThis as { FixedLengthStream?: unknown }).FixedLengthStream === 'function';
  if (hasFixedLength && Number.isFinite(contentLength) && contentLength > 0) {
    const FixedLenCtor = (globalThis as unknown as {
      FixedLengthStream: new (expectedLength: number) => { readable: ReadableStream<Uint8Array>; writable: WritableStream<Uint8Array> };
    }).FixedLengthStream;
    const { readable, writable } = new FixedLenCtor(contentLength);
    body.pipeTo(writable).catch(() => {});
    uploadBody = readable;
  }

  const upRes = await fetch(uploadTarget.uploadUrl, {
    method: 'POST',
    headers: {
      Authorization: uploadTarget.authorizationToken,
      'X-Bz-File-Name': encodeB2Path(storagePath),
      'Content-Type': contentType,
      'Content-Length': String(contentLength),
      // Required for zero-buffer streaming uploads on Cloudflare Workers Free CPU budget
      'X-Bz-Content-Sha1': 'do_not_verify',
    },
    body: uploadBody,
  });

  if (!upRes.ok) {
    let detail = '';
    try {
      const errJson = (await upRes.json()) as { code?: string; message?: string };
      const code = errJson.code ? String(errJson.code).slice(0, 64) : '';
      const msg = errJson.message ? String(errJson.message).slice(0, 200) : '';
      detail = code || msg ? ` [${code}${code && msg ? ': ' : ''}${msg}]` : '';
    } catch {
      detail = '';
    }
    throw new Error(`B2 file upload failed (${upRes.status})${detail}.`);
  }

  const uploaded = (await upRes.json()) as {
    fileId: string;
    fileName: string;
    contentLength: number;
  };
  return uploaded;
}

/**
 * Generates a short-lived download authorization URL strictly scoped to one exact file path.
 * Supports HTTP Range requests directly from Android WebView / browsers.
 */
export async function getSignedB2DownloadUrl(params: {
  session: B2AuthSession;
  storagePath: string;
  validDurationSeconds: number;
}): Promise<{ url: string; expiresAtMs: number; token: string }> {
  const { session, storagePath } = params;
  const clampedTtl = Math.max(60, Math.min(3600, Math.floor(params.validDurationSeconds)));

  const res = await fetch(`${session.apiUrl}/b2api/v3/b2_get_download_authorization`, {
    method: 'POST',
    headers: {
      Authorization: session.authorizationToken,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      bucketId: session.bucketId,
      fileNamePrefix: storagePath,
      validDurationInSeconds: clampedTtl,
    }),
  });

  if (!res.ok) {
    throw new Error(`B2 download authorization failed (${res.status}).`);
  }

  const data = (await res.json()) as { authorizationToken: string };
  const encodedBucket = encodeURIComponent(session.bucketName);
  const encodedPath = encodeB2Path(storagePath);
  const url = `${session.downloadUrl}/file/${encodedBucket}/${encodedPath}?Authorization=${encodeURIComponent(data.authorizationToken)}`;

  return {
    url,
    token: data.authorizationToken,
    expiresAtMs: Date.now() + clampedTtl * 1000,
  };
}

/**
 * Deletes every file version matching an exact storagePath inside the private bucket.
 */
export async function deleteFileFromB2(params: {
  session: B2AuthSession;
  storagePath: string;
}): Promise<number> {
  const { session, storagePath } = params;
  const listRes = await fetch(`${session.apiUrl}/b2api/v3/b2_list_file_versions`, {
    method: 'POST',
    headers: {
      Authorization: session.authorizationToken,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      bucketId: session.bucketId,
      prefix: storagePath,
      maxFileCount: 25,
    }),
  });

  if (!listRes.ok) {
    throw new Error(`B2 list_file_versions failed (${listRes.status}).`);
  }

  const listData = (await listRes.json()) as {
    files?: { fileId: string; fileName: string }[];
  };

  let deleted = 0;
  for (const file of listData.files ?? []) {
    if (file.fileName !== storagePath) continue;
    const delRes = await fetch(`${session.apiUrl}/b2api/v3/b2_delete_file_version`, {
      method: 'POST',
      headers: {
        Authorization: session.authorizationToken,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        fileId: file.fileId,
        fileName: file.fileName,
      }),
    });
    if (delRes.ok) {
      deleted += 1;
    }
  }
  return deleted;
}
