/**
 * Pure, testable, durable idempotent scheduler for LensChoose Festival &
 * Special Occasion bilingual push notifications.
 *
 * Guarantees:
 * - Zero Firestore reads & zero FCM sends on days with no confirmed occasion.
 * - Never sends on provisional / unconfirmed moon-sighting dates.
 * - Durable server-side idempotency via atomic create-only claim on
 *   `occasionDeliveries/{notificationId}`.
 * - Re-checks recipient eligibility live (active admins, approved staff, legacy
 *   staff without approvalStatus); excludes pending, rejected, revoked, disabled,
 *   deleted, and tombstoned users.
 * - Deduplicates identical FCM tokens while supporting multiple devices per user.
 * - Never blindly retries ambiguous FCM responses.
 */

import {
  type AnnualOccasionDate,
  getIstDateString,
  getUnresolvedAnnualOccasionsForYear,
  resolveOccasionsForDate,
  type ResolvedOccasion,
} from './occasion-calendar';

export const OCCASION_FCM_TTL_SECONDS = 28800; // 8 hours — prevents stale greetings arriving days later

export type FcmDeliveryOutcome = 'sent' | 'invalid' | 'transient' | 'ambiguous';

export interface EligibleUserRecord {
  uid: string;
  displayName: string;
  email: string;
  photoURL?: string;
  isAdmin: boolean;
  approvalStatus?: string;
  disabled?: boolean;
  deleted?: boolean;
}

export interface UserFcmToken {
  tokenId: string;
  token: string;
  appVersionCode?: number;
  updateTime?: string;
}

export interface OccasionSweepDeps {
  listAdminUids: () => Promise<string[]>;
  listUsers: () => Promise<EligibleUserRecord[]>;
  hasTombstone: (uid: string) => Promise<boolean>;
  listUserFcmTokens: (uid: string) => Promise<UserFcmToken[]>;
  claimDeliveryLedger: (occasion: ResolvedOccasion, nowIso: string) => Promise<boolean>;
  saveNotificationRecord: (
    occasion: ResolvedOccasion,
    recipients: EligibleUserRecord[],
    nowIso: string,
  ) => Promise<void>;
  finalizeDeliveryLedger: (
    occasionId: string,
    stats: OccasionDeliveryStats,
    nowIso: string,
  ) => Promise<void>;
  sendFcm: (params: {
    token: string;
    uid?: string;
    tokenId?: string;
    updateTime?: string;
    title: string;
    body: string;
    notificationId: string;
    occasionId: string;
    appVersionCode?: number;
    ttlSeconds?: number;
  }) => Promise<FcmDeliveryOutcome>;
}

export interface OccasionDeliveryStats {
  notificationId: string;
  occasionId: string;
  date: string;
  eligibleUserCount: number;
  excludedUserCount: number;
  uniqueTokenCount: number;
  duplicateTokenCount: number;
  sentCount: number;
  invalidTokenCount: number;
  transientFailureCount: number;
  ambiguousCount: number;
  skippedAlreadyClaimed: boolean;
}

export interface OccasionSweepResult {
  istDate: string;
  dryRun: boolean;
  matchedConfirmed: string[];
  skippedProvisional: { notificationId: string; source: string; note?: string }[];
  unresolvedNextYearOccasions?: string[];
  deliveries: OccasionDeliveryStats[];
}

export function isRecipientEligible(
  user: EligibleUserRecord,
  adminUidSet: Set<string>,
  isTombstoned: boolean,
): boolean {
  if (!user.uid || user.deleted || user.disabled || isTombstoned) {
    return false;
  }
  if (adminUidSet.has(user.uid) || user.isAdmin) {
    return true;
  }
  // Matches existing production policy: legacy profiles without approvalStatus remain approved.
  if (!user.approvalStatus) {
    return true;
  }
  return user.approvalStatus === 'approved';
}

export async function runOccasionNotificationSweep(params: {
  scheduledTimeMs: number;
  deps: OccasionSweepDeps;
  annualMap?: Record<number, AnnualOccasionDate[]>;
  dryRun?: boolean;
  maxTransientRetries?: number;
  maxTotalTransientRetries?: number;
  overrideIstDate?: string;
  now?: () => number;
}): Promise<OccasionSweepResult> {
  const {
    scheduledTimeMs,
    deps,
    annualMap,
    dryRun = false,
    maxTransientRetries = 1,
    maxTotalTransientRetries = 5,
    overrideIstDate,
    now = () => Date.now(),
  } = params;

  const istDate = overrideIstDate || getIstDateString(scheduledTimeMs);
  const { confirmed, provisional } = resolveOccasionsForDate(istDate, annualMap);

  // Annual advance warning on December 1st (zero Firestore reads)
  let unresolvedNextYearOccasions: string[] | undefined;
  if (istDate.endsWith('-12-01')) {
    const nextYear = Number(istDate.slice(0, 4)) + 1;
    const missing = getUnresolvedAnnualOccasionsForYear(nextYear, annualMap);
    if (missing.length > 0) {
      unresolvedNextYearOccasions = missing;
    }
  }

  const result: OccasionSweepResult = {
    istDate,
    dryRun,
    matchedConfirmed: confirmed.map((o) => o.notificationId),
    skippedProvisional: provisional.map((o) => ({
      notificationId: o.notificationId,
      source: o.source,
      note: o.note,
    })),
    ...(unresolvedNextYearOccasions ? { unresolvedNextYearOccasions } : {}),
    deliveries: [],
  };

  // Immediate zero-read, zero-FCM exit on days without a confirmed occasion
  if (confirmed.length === 0) {
    return result;
  }

  const nowIso = new Date(scheduledTimeMs).toISOString();

  // Fetch & evaluate recipient eligibility ONCE per scheduled run
  const adminUids = await deps.listAdminUids();
  const adminUidSet = new Set(adminUids);
  const allUsers = await deps.listUsers();
  const eligibleUsers: EligibleUserRecord[] = [];
  let excludedUserCount = 0;

  for (const user of allUsers) {
    const tombstoned = await deps.hasTombstone(user.uid);
    if (isRecipientEligible(user, adminUidSet, tombstoned)) {
      eligibleUsers.push(user);
    } else {
      excludedUserCount += 1;
    }
  }

  for (const occasion of confirmed) {
    const stats: OccasionDeliveryStats = {
      notificationId: occasion.notificationId,
      occasionId: occasion.id,
      date: occasion.date,
      eligibleUserCount: eligibleUsers.length,
      excludedUserCount,
      uniqueTokenCount: 0,
      duplicateTokenCount: 0,
      sentCount: 0,
      invalidTokenCount: 0,
      transientFailureCount: 0,
      ambiguousCount: 0,
      skippedAlreadyClaimed: false,
    };

    if (!dryRun) {
      const claimed = await deps.claimDeliveryLedger(occasion, nowIso);
      if (!claimed) {
        stats.skippedAlreadyClaimed = true;
        result.deliveries.push(stats);
        continue;
      }

      if (eligibleUsers.length > 0) {
        await deps.saveNotificationRecord(occasion, eligibleUsers, nowIso);
      }
    }

    // Deduplicate identical FCM tokens while delivering to multiple devices of the same user
    const seenTokens = new Set<string>();
    const targetTokens: Array<UserFcmToken & { uid: string }> = [];

    for (const user of eligibleUsers) {
      const userTokens = await deps.listUserFcmTokens(user.uid);
      for (const t of userTokens) {
        const clean = t.token.trim();
        if (!clean) continue;
        if (seenTokens.has(clean)) {
          stats.duplicateTokenCount += 1;
          continue;
        }
        seenTokens.add(clean);
        targetTokens.push({ ...t, uid: user.uid, token: clean });
      }
    }
    stats.uniqueTokenCount = targetTokens.length;

    if (!dryRun) {
      let totalTransientRetries = 0;
      for (const target of targetTokens) {
        let outcome = await deps.sendFcm({
          token: target.token,
          uid: target.uid,
          tokenId: target.tokenId,
          updateTime: target.updateTime,
          title: occasion.title,
          body: occasion.message,
          notificationId: occasion.notificationId,
          occasionId: occasion.id,
          appVersionCode: target.appVersionCode,
          ttlSeconds: OCCASION_FCM_TTL_SECONDS,
        });

        // Retry ONLY confirmed transient failures within per-token and per-sweep budgets.
        // NEVER retry ambiguous outcomes to prevent duplicate pushes.
        let attempt = 0;
        while (
          outcome === 'transient' &&
          attempt < maxTransientRetries &&
          totalTransientRetries < maxTotalTransientRetries
        ) {
          attempt += 1;
          totalTransientRetries += 1;
          outcome = await deps.sendFcm({
            token: target.token,
            uid: target.uid,
            tokenId: target.tokenId,
            updateTime: target.updateTime,
            title: occasion.title,
            body: occasion.message,
            notificationId: occasion.notificationId,
            occasionId: occasion.id,
            appVersionCode: target.appVersionCode,
            ttlSeconds: OCCASION_FCM_TTL_SECONDS,
          });
        }

        if (outcome === 'sent') stats.sentCount += 1;
        else if (outcome === 'invalid') stats.invalidTokenCount += 1;
        else if (outcome === 'transient') stats.transientFailureCount += 1;
        else stats.ambiguousCount += 1;
      }

      const completedIso = new Date(now()).toISOString();
      await deps.finalizeDeliveryLedger(occasion.notificationId, stats, completedIso);
    }

    result.deliveries.push(stats);
  }

  return result;
}

export const AUTHORIZED_SIMULATION_UID = '5aw0an8BsuNsqcxVqAizXqoViuG2';

export interface OccasionSimulationInput {
  scheduledTimeIso?: string;
  recipientUid?: string;
  recipientUids?: unknown;
  dryRun?: boolean;
  simulationKey?: string;
}

export type OccasionSimulationValidationResult =
  | {
      ok: true;
      scheduledTimeMs: number;
      recipientUid: string;
      dryRun: boolean;
      simulationKey: string;
    }
  | { ok: false; status: number; error: string };

/**
 * Validates isolated occasion simulation requests:
 * - dryRun defaults to true.
 * - Rejects multiple/array recipientUids or unauthorized UIDs.
 * - Requires explicit allowLiveSimulation flag for live (dryRun=false) sends.
 */
export function validateOccasionSimulationRequest(
  body: OccasionSimulationInput,
  allowLiveSimulation: boolean,
): OccasionSimulationValidationResult {
  const dryRun = body.dryRun !== false;

  if (body.recipientUids !== undefined) {
    return { ok: false, status: 403, error: 'Simulation allows at most one authorized recipientUid' };
  }

  const rawUid = typeof body.recipientUid === 'string' ? body.recipientUid.trim() : '';
  if (!dryRun) {
    if (!allowLiveSimulation) {
      return { ok: false, status: 403, error: 'Live occasion simulation is disabled in production' };
    }
    if (!rawUid || rawUid !== AUTHORIZED_SIMULATION_UID) {
      return {
        ok: false,
        status: 403,
        error: 'Forbidden: live simulation is restricted to the authorized test account',
      };
    }
  } else if (rawUid && rawUid !== AUTHORIZED_SIMULATION_UID) {
    return {
      ok: false,
      status: 403,
      error: 'Forbidden: simulation is restricted to the authorized test account',
    };
  }

  let scheduledTimeMs = Date.now();
  if (typeof body.scheduledTimeIso === 'string' && body.scheduledTimeIso.trim()) {
    const parsed = Date.parse(body.scheduledTimeIso.trim());
    if (!Number.isFinite(parsed)) {
      return { ok: false, status: 400, error: 'Invalid scheduledTimeIso' };
    }
    scheduledTimeMs = parsed;
  }

  const rawKey = typeof body.simulationKey === 'string' ? body.simulationKey.trim() : '';
  const simulationKey =
    rawKey && /^[a-zA-Z0-9_-]{1,64}$/.test(rawKey) ? rawKey : 'default';

  return {
    ok: true,
    scheduledTimeMs,
    recipientUid: rawUid || AUTHORIZED_SIMULATION_UID,
    dryRun,
    simulationKey,
  };
}

/**
 * Evaluates whether a device token should receive an update notification for `targetVersionCode`.
 * Missing appVersionCode is treated as eligible (older build before versionCode tracking).
 */
export function isDeviceEligibleForUpdate(
  appVersionCode: number | undefined,
  targetVersionCode: number,
): boolean {
  if (typeof appVersionCode === 'number' && appVersionCode >= targetVersionCode) {
    return false;
  }
  return true;
}

/**
 * Classifies an FCM HTTP v1 response without treating generic payload
 * INVALID_ARGUMENT errors or unrelated 404 responses as permanently invalid
 * registration tokens.
 */
export function classifyFcmErrorOutcome(
  status: number,
  errorCode: string,
  errorMessage: string,
): 'sent' | 'invalid' | 'error' {
  if (status >= 200 && status < 300) return 'sent';
  const normalizedCode = (errorCode || '').trim().toUpperCase();
  const message = errorMessage || '';
  if (normalizedCode === 'UNREGISTERED') return 'invalid';
  if (
    status === 404 &&
    normalizedCode === 'NOT_FOUND' &&
    /requested entity was not found|registration\s+token/i.test(message)
  ) {
    return 'invalid';
  }
  if (
    status === 400 &&
    normalizedCode === 'INVALID_ARGUMENT' &&
    /registration\s+token/i.test(message)
  ) {
    return 'invalid';
  }
  return 'error';
}

/**
 * Full FCM HTTP v1 outcome classification distinguishing:
 * - `sent`: HTTP 2xx accepted by FCM.
 * - `invalid`: conclusively invalid/unregistered registration token.
 * - `transient`: safely retryable FCM throttling/unavailability (429/503).
 * - `ambiguous`: timeouts/5xx/config/payload errors that must NOT be blindly retried
 *   and must NOT deactivate registration tokens.
 */
export function classifyFcmDeliveryOutcome(
  status: number,
  errorCode: string,
  errorMessage: string,
): FcmDeliveryOutcome {
  const base = classifyFcmErrorOutcome(status, errorCode, errorMessage);
  if (base === 'sent' || base === 'invalid') return base;
  const normalizedCode = (errorCode || '').trim().toUpperCase();
  if (
    status === 429 ||
    status === 503 ||
    normalizedCode === 'QUOTA_EXCEEDED' ||
    normalizedCode === 'RESOURCE_EXHAUSTED' ||
    normalizedCode === 'UNAVAILABLE'
  ) {
    return 'transient';
  }
  return 'ambiguous';
}

/**
 * Detects duplicate/concurrent create-only Firestore ledger conflicts.
 */
export function isClaimConflictError(errorMessage: string): boolean {
  return (
    errorMessage.includes('conditional write conflict') ||
    errorMessage.includes('ALREADY_EXISTS') ||
    errorMessage.includes('409') ||
    errorMessage.includes('already exists')
  );
}
