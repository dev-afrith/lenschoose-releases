/**
 * Subrequest-bounded batch planner for Cloudflare Workers Free tier.
 *
 * Official Cloudflare Workers Free limits:
 * - 50 subrequests (`fetch()` calls) per invocation
 * - 10 ms CPU time per invocation
 *
 * By fetching all FCM tokens in a single Firestore `collectionGroup` query,
 * batching invalid-token deletes into one `documents:commit`, and capping
 * per-invocation FCM sends via `planTokenBatch`, every invocation stays safely
 * under the 50-subrequest hard limit regardless of user count (24, 50, 250, 500+).
 */

export const CLOUDFLARE_FREE_SUBREQUEST_LIMIT = 50;
export const SAFE_SUBREQUEST_BUDGET = 42;
export const DEFAULT_MAX_TOKENS_PER_BATCH = 25;

export interface BatchableToken {
  uid: string;
  tokenId: string;
  token: string;
  appVersionCode?: number;
  updateTime?: string;
}

export interface TokenBatchPlan<T extends BatchableToken = BatchableToken> {
  batch: T[];
  skippedAlreadyDelivered: number;
  skippedDuplicateInRun: number;
  totalUniqueEligible: number;
  nextCursor: number | null;
  hasMore: boolean;
  estimatedSubrequests: number;
}

/**
 * Deterministic non-cryptographic short hash for ledger keys so raw FCM tokens
 * are never stored in delivery ledgers or logs.
 */
export function shortTokenKey(token: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < token.length; i++) {
    const ch = token.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= ch + i;
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  return `tk_${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}`;
}

/**
 * Estimates total fetch() subrequests for one invocation.
 */
export function estimateInvocationSubrequests(
  overheadSubrequests: number,
  fcmSendCount: number,
  hasBatchedDeleteCommit: boolean,
): number {
  return overheadSubrequests + fcmSendCount + (hasBatchedDeleteCommit ? 1 : 0);
}

/**
 * Deduplicates tokens, excludes already-delivered token keys from the durable ledger,
 * and slices a bounded batch strictly within `SAFE_SUBREQUEST_BUDGET`.
 */
export function planTokenBatch<T extends BatchableToken>(params: {
  tokens: T[];
  alreadyProcessedKeys?: Set<string>;
  overheadSubrequests?: number;
  maxTokensPerBatch?: number;
  cursor?: number;
}): TokenBatchPlan<T> {
  const overhead = params.overheadSubrequests ?? 8;
  const maxByBudget = Math.max(1, SAFE_SUBREQUEST_BUDGET - overhead - 1); // reserve 1 for batched deletes
  const cap = Math.min(params.maxTokensPerBatch ?? DEFAULT_MAX_TOKENS_PER_BATCH, maxByBudget);
  const already = params.alreadyProcessedKeys ?? new Set<string>();
  const startCursor = Math.max(0, Math.floor(params.cursor ?? 0));

  const seen = new Set<string>();
  const uniqueEligible: T[] = [];
  let skippedAlreadyDelivered = 0;
  let skippedDuplicateInRun = 0;

  for (const t of params.tokens) {
    const clean = (t.token || '').trim();
    if (!clean) continue;
    const key = shortTokenKey(clean);
    if (seen.has(key)) {
      skippedDuplicateInRun += 1;
      continue;
    }
    seen.add(key);
    if (already.has(key)) {
      skippedAlreadyDelivered += 1;
      continue;
    }
    uniqueEligible.push({ ...t, token: clean });
  }

  const effectiveStart = Math.min(startCursor, uniqueEligible.length);
  const batch = uniqueEligible.slice(effectiveStart, effectiveStart + cap);
  const nextIndex = effectiveStart + batch.length;
  const hasMore = nextIndex < uniqueEligible.length;

  return {
    batch,
    skippedAlreadyDelivered,
    skippedDuplicateInRun,
    totalUniqueEligible: uniqueEligible.length,
    nextCursor: hasMore ? nextIndex : null,
    hasMore,
    estimatedSubrequests: estimateInvocationSubrequests(overhead, batch.length, true),
  };
}
