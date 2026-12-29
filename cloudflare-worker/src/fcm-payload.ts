/**
 * Pure, testable helpers for LensChoose FCM HTTP v1 payload construction,
 * rollback gating, safe invalid-token soft-deactivation writes, release
 * pagination cursor calculation, Retry-After parsing, and sanitized logging.
 *
 * Compatible with Cloudflare Workers runtime (ES2022 + Web APIs only, no Node deps).
 */

export const BLOCKED_RELEASE_VERSION_CODES = new Set<number>([15]);

export const ANDROID_NOTIFICATION_CHANNEL_ID = 'lenschoose_alerts';
export const ANDROID_NOTIFICATION_ICON = 'ic_stat_lenschoose';
export const ANDROID_NOTIFICATION_COLOR = '#2563EB';
export const HYBRID_DATA_ONLY_MIN_VERSION_CODE = 13;

export type FcmPayloadMode = 'hybrid' | 'data_only' | 'notification_legacy';

export interface BuildFcmMessageParams {
  token: string;
  title: string;
  body: string;
  dataPayload: Record<string, string>;
  appVersionCode?: number;
  ttlSeconds?: number;
  hybridEnabled?: boolean;
  eventTimeIso?: string;
}

export interface FcmMessagePayload {
  token: string;
  notification?: {
    title: string;
    body: string;
  };
  data: Record<string, string>;
  android: {
    priority: 'high';
    ttl?: string;
    notification?: {
      channel_id: string;
      icon: string;
      color: string;
      event_time: string;
      notification_priority: 'PRIORITY_HIGH';
      default_sound: true;
      default_vibrate_timings: true;
      visibility: 'PRIVATE';
      tag?: string;
    };
  };
}

export interface BuildFcmMessageResult {
  message: FcmMessagePayload;
  mode: FcmPayloadMode;
}

/**
 * Defaults to `true` (hybrid notification + data) unless explicitly rolled back
 * with `FCM_HYBRID_PAYLOAD_ENABLED = "false"`.
 */
export function isHybridPayloadEnabled(flag?: string): boolean {
  return (flag ?? '').trim().toLowerCase() !== 'false';
}

/**
 * Builds an FCM HTTP v1 message payload.
 *
 * - Default (`hybridEnabled = true`): Sends a hybrid `notification` + `data`
 *   payload for all app versions so Android system tray reliably renders pushes
 *   even when devices are Dozing, battery-optimized, or the app is killed,
 *   while foreground `LensChooseMessagingService` still avoids duplicate banners.
 *   To avoid hitting FCM's 4KB limit with multi-byte Tamil UTF-8 bodies, `title`
 *   and `body` are NOT duplicated inside `data` in hybrid/legacy mode.
 * - Rollback (`hybridEnabled = false`): Restores legacy data-only delivery for
 *   `appVersionCode >= 13` without requiring an APK update or code change.
 */
export function buildFcmMessage(params: BuildFcmMessageParams): BuildFcmMessageResult {
  const {
    token,
    title,
    body,
    dataPayload,
    appVersionCode,
    ttlSeconds,
    hybridEnabled = true,
    eventTimeIso = new Date().toISOString(),
  } = params;

  const cleanTitle = title.slice(0, 120);
  const cleanBody = body.slice(0, 1000);
  const cleanData: Record<string, string> = {};
  for (const [k, v] of Object.entries(dataPayload)) {
    if (typeof v === 'string') {
      cleanData[k] = v;
    }
  }

  const dedupTag = (cleanData.notificationId || cleanData.feedbackId || '').slice(0, 128);
  const ttlProp =
    typeof ttlSeconds === 'number' && Number.isFinite(ttlSeconds) && ttlSeconds >= 60
      ? { ttl: `${Math.floor(ttlSeconds)}s` }
      : {};

  const isModernNative =
    typeof appVersionCode === 'number' && appVersionCode >= HYBRID_DATA_ONLY_MIN_VERSION_CODE;

  if (isModernNative && !hybridEnabled) {
    return {
      mode: 'data_only',
      message: {
        token,
        data: {
          ...cleanData,
          title: cleanTitle,
          body: cleanBody,
        },
        android: {
          priority: 'high',
          ...ttlProp,
        },
      },
    };
  }

  const mode: FcmPayloadMode = isModernNative ? 'hybrid' : 'notification_legacy';
  return {
    mode,
    message: {
      token,
      notification: {
        title: cleanTitle,
        body: cleanBody,
      },
      data: cleanData,
      android: {
        priority: 'high',
        ...ttlProp,
        notification: {
          channel_id: ANDROID_NOTIFICATION_CHANNEL_ID,
          icon: ANDROID_NOTIFICATION_ICON,
          color: ANDROID_NOTIFICATION_COLOR,
          event_time: eventTimeIso,
          notification_priority: 'PRIORITY_HIGH',
          default_sound: true,
          default_vibrate_timings: true,
          visibility: 'PRIVATE',
          ...(dedupTag ? { tag: dedupTag } : {}),
        },
      },
    },
  };
}

/**
 * Parses an HTTP `Retry-After` header (delta-seconds or HTTP-date) clamped to `[0, maxMs]`.
 */
export function parseRetryAfterMs(
  headerValue: string | null | undefined,
  maxMs = 2000,
  nowMs = Date.now(),
): number | undefined {
  if (!headerValue) return undefined;
  const trimmed = headerValue.trim();
  if (!trimmed) return undefined;

  if (/^\d+(?:\.\d+)?$/.test(trimmed)) {
    const seconds = Number(trimmed);
    if (!Number.isFinite(seconds)) return undefined;
    return Math.max(0, Math.min(Math.round(seconds * 1000), maxMs));
  }

  const targetMs = Date.parse(trimmed);
  if (!Number.isFinite(targetMs)) return undefined;
  return Math.max(0, Math.min(targetMs - nowMs, maxMs));
}

/**
 * Redacts FCM tokens, bearer secrets, private keys, email addresses, and long
 * opaque tokens before emitting logs to Cloudflare Observability.
 */
export function sanitizeLogText(input: unknown, maxLen = 200): string {
  const raw = input instanceof Error ? input.message : typeof input === 'string' ? input : String(input ?? '');
  const sanitized = raw
    .replace(/-----BEGIN [^-]*PRIVATE KEY-----[\s\S]*?-----END [^-]*PRIVATE KEY-----/g, '[REDACTED_KEY]')
    .replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/gi, 'Bearer [REDACTED]')
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[REDACTED_EMAIL]')
    .replace(/\b[A-Za-z0-9_-]{8,}:[A-Za-z0-9_-]{20,}\b/g, '[REDACTED_TOKEN]')
    .replace(/[A-Za-z0-9_-]{40,}/g, '[REDACTED_TOKEN]')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();
  if (sanitized.length <= maxLen) return sanitized;
  return `${sanitized.slice(0, maxLen)}…`;
}

export function sanitizeLogError(err: unknown, maxLen = 200): string {
  return sanitizeLogText(err, maxLen);
}

export interface InvalidTokenTarget {
  uid: string;
  tokenId: string;
  updateTime?: string;
}

export interface InvalidTokenWritePlan {
  writes: Record<string, unknown>[];
  skippedMissingUpdateTime: number;
  deduplicatedCount: number;
}

/**
 * Builds soft-deactivation Firestore writes (`invalid: true`, `invalidatedAt`)
 * strictly guarded by `currentDocument.updateTime`.
 *
 * - Never emits `delete` writes (Worker service account is least-privilege).
 * - Never falls back to unguarded `{ exists: true }` so a concurrently refreshed
 *   token document cannot be falsely deactivated.
 * - Deduplicates repeated `(uid, tokenId)` pairs so a commit never fails due to
 *   duplicate document transforms in the same batch.
 */
export function buildInvalidTokenDeactivationWrites(
  projectId: string,
  databaseId: string,
  targets: InvalidTokenTarget[],
  nowIso: string,
): InvalidTokenWritePlan {
  const db = databaseId || '(default)';
  const seen = new Set<string>();
  const writes: Record<string, unknown>[] = [];
  let skippedMissingUpdateTime = 0;
  let deduplicatedCount = 0;

  for (const t of targets) {
    const uid = (t.uid || '').trim();
    const tokenId = (t.tokenId || '').trim();
    if (!uid || !tokenId) continue;

    const dedupKey = `${uid}/${tokenId}`;
    if (seen.has(dedupKey)) {
      deduplicatedCount += 1;
      continue;
    }

    const updateTime = (t.updateTime || '').trim();
    if (!updateTime) {
      skippedMissingUpdateTime += 1;
      continue;
    }

    seen.add(dedupKey);
    writes.push({
      update: {
        name: `projects/${projectId}/databases/${db}/documents/users/${encodeURIComponent(uid)}/fcmTokens/${encodeURIComponent(tokenId)}`,
        fields: {
          invalid: { booleanValue: true },
          invalidatedAt: { timestampValue: nowIso },
        },
      },
      updateMask: { fieldPaths: ['invalid', 'invalidatedAt'] },
      currentDocument: { updateTime },
    });
  }

  return { writes, skippedMissingUpdateTime, deduplicatedCount };
}

/**
 * Computes the next cursor for paginated `/release-notify` responses from the
 * deduplicated union of all durable ledger key sets (including uncertain keys).
 */
export function computeReleaseNextCursor(params: {
  hasMore: boolean;
  claimedKeys: Set<string>;
  sentKeys: Set<string>;
  invalidKeys: Set<string>;
  uncertainKeys: Set<string>;
}): number | null {
  if (!params.hasMore) return null;
  const processed = new Set<string>([
    ...params.claimedKeys,
    ...params.sentKeys,
    ...params.invalidKeys,
    ...params.uncertainKeys,
  ]);
  return processed.size;
}
