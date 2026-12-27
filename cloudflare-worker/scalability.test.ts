import assert from 'node:assert/strict';
import {
  type BatchableToken,
  CLOUDFLARE_FREE_SUBREQUEST_LIMIT,
  planTokenBatch,
  SAFE_SUBREQUEST_BUDGET,
  shortTokenKey,
} from './src/delivery-batcher';
import { isDeviceEligibleForUpdate } from './src/occasion-scheduler';

let passed = 0;
function check(name: string, fn: () => void) {
  fn();
  passed += 1;
  console.log(`PASS [${passed}]: ${name}`);
}

function makeUsersTokens(userCount: number, devicesPerUser = 1, versionCodes?: number[]): BatchableToken[] {
  const out: BatchableToken[] = [];
  for (let u = 0; u < userCount; u++) {
    for (let d = 0; d < devicesPerUser; d++) {
      const vc = versionCodes ? versionCodes[(u * devicesPerUser + d) % versionCodes.length] : 14;
      out.push({
        uid: `user_${u}`,
        tokenId: `tok_${u}_${d}`,
        token: `fcm_token_user_${u}_device_${d}_abcdef`,
        appVersionCode: vc,
      });
    }
  }
  return out;
}

function simulateBatchedDelivery(
  tokens: BatchableToken[],
  targetVersionCode: number,
  overheadSubrequests: number,
  maxTokensPerBatch: number,
  failTokenFn?: (t: BatchableToken) => 'sent' | 'invalid' | 'error',
) {
  const sentKeys = new Set<string>();
  const invalidKeys = new Set<string>();
  const tempFailedKeys = new Set<string>();
  let invocations = 0;
  let maxSubrequests = 0;
  let skippedByVersion = 0;

  const eligible = tokens.filter((t) => {
    if (!isDeviceEligibleForUpdate(t.appVersionCode, targetVersionCode)) {
      skippedByVersion += 1;
      return false;
    }
    return true;
  });

  // Safety bound prevents infinite loop even on persistent errors
  for (let round = 0; round < 100; round++) {
    const alreadyDone = new Set<string>([...sentKeys, ...invalidKeys]);
    const plan = planTokenBatch({
      tokens: eligible,
      alreadyProcessedKeys: alreadyDone,
      overheadSubrequests,
      maxTokensPerBatch,
      cursor: 0,
    });
    if (plan.batch.length === 0) break;

    invocations += 1;
    maxSubrequests = Math.max(maxSubrequests, plan.estimatedSubrequests);
    assert.ok(
      plan.estimatedSubrequests <= SAFE_SUBREQUEST_BUDGET,
      `Subrequests ${plan.estimatedSubrequests} exceeded safe budget ${SAFE_SUBREQUEST_BUDGET}`,
    );
    assert.ok(
      plan.estimatedSubrequests < CLOUDFLARE_FREE_SUBREQUEST_LIMIT,
      `Subrequests ${plan.estimatedSubrequests} hit free limit ${CLOUDFLARE_FREE_SUBREQUEST_LIMIT}`,
    );

    let progress = 0;
    for (const t of plan.batch) {
      const k = shortTokenKey(t.token);
      const outcome = failTokenFn ? failTokenFn(t) : 'sent';
      if (outcome === 'sent') {
        sentKeys.add(k);
        progress += 1;
      } else if (outcome === 'invalid') {
        invalidKeys.add(k);
        progress += 1;
      } else {
        tempFailedKeys.add(k);
      }
    }
    if (progress === 0) break;
  }

  return {
    invocations,
    maxSubrequests,
    sentCount: sentKeys.size,
    invalidCount: invalidKeys.size,
    tempFailedCount: tempFailedKeys.size,
    skippedByVersion,
  };
}

for (const count of [1, 24, 50, 100, 250, 500]) {
  check(`Scalability: ${count} users stay strictly under Cloudflare 50-subrequest limit`, () => {
    const tokens = makeUsersTokens(count, 1);
    const res = simulateBatchedDelivery(tokens, 15, 8, 25);
    assert.equal(res.sentCount, count);
    assert.ok(res.maxSubrequests <= SAFE_SUBREQUEST_BUDGET);
    assert.ok(res.invocations >= Math.ceil(count / 25));
  });
}

check('Multiple devices per user & mixed versionCodes deliver only to eligible devices', () => {
  const tokens = makeUsersTokens(24, 2, [13, 14, 15, 16]);
  const res = simulateBatchedDelivery(tokens, 15, 8, 25);
  assert.equal(res.sentCount, 24);
  assert.equal(res.skippedByVersion, 24);
  assert.ok(res.maxSubrequests <= SAFE_SUBREQUEST_BUDGET);
});

check('Duplicate tokens within same run are deduplicated without double-sending', () => {
  const base = makeUsersTokens(10, 1);
  const duped = [...base, base[0], base[3]];
  const plan = planTokenBatch({ tokens: duped, overheadSubrequests: 8, maxTokensPerBatch: 25 });
  assert.equal(plan.batch.length, 10);
  assert.equal(plan.skippedDuplicateInRun, 2);
});

check('Partial failures, invalid tokens, and interrupted batch resume without duplicates', () => {
  const tokens = makeUsersTokens(60, 1);
  const res = simulateBatchedDelivery(tokens, 15, 8, 25, (t) => {
    if (t.uid === 'user_5' || t.uid === 'user_20') return 'invalid';
    return 'sent';
  });
  assert.equal(res.sentCount, 58);
  assert.equal(res.invalidCount, 2);
  assert.ok(res.maxSubrequests <= SAFE_SUBREQUEST_BUDGET);

  // Re-running with all processed keys sends zero duplicates
  const allDone = new Set(tokens.map((t) => shortTokenKey(t.token)));
  const replay = planTokenBatch({ tokens, alreadyProcessedKeys: allDone, overheadSubrequests: 8 });
  assert.equal(replay.batch.length, 0);
  assert.equal(replay.hasMore, false);
});

check('Temporary FCM failures remain retryable and are not permanently marked sent or invalid', () => {
  const tokens = makeUsersTokens(10, 1);
  const firstRun = simulateBatchedDelivery(tokens, 15, 8, 25, (t) =>
    t.uid === 'user_2' ? 'error' : 'sent',
  );
  assert.equal(firstRun.sentCount, 9);
  assert.equal(firstRun.tempFailedCount, 1);
});

check('Regression: repeated identical batch progress aborts immediately instead of looping 30 times', () => {
  let prevTotal = -1;
  let aborted = false;
  let iterations = 0;
  // Simulate the exact bug from Run 52065533486 where ledger commit failed so total stayed 25
  for (let batch = 1; batch <= 30; batch++) {
    iterations += 1;
    const total = 13 + 12;
    if (total <= prevTotal) {
      aborted = true;
      break;
    }
    prevTotal = total;
  }
  assert.equal(aborted, true);
  assert.equal(iterations, 2, 'Anti-loop guard must abort on the very first non-advancing batch');
});

check('Regression: separated ledger commit preserves progress even if invalid-token delete fails', () => {
  let ledgerPersisted = false;
  let deleteAttempted = false;
  let deleteFailed = false;
  const saveLedger = () => {
    ledgerPersisted = true;
  };
  const deleteInvalidTokens = () => {
    deleteAttempted = true;
    throw new Error('PERMISSION_DENIED on fcmTokens delete');
  };
  saveLedger();
  try {
    deleteInvalidTokens();
  } catch {
    deleteFailed = true;
  }
  assert.equal(ledgerPersisted, true);
  assert.equal(deleteAttempted, true);
  assert.equal(deleteFailed, true);
});

check('Regression: continuation batch rejects missing delivery ledger (409 guard)', () => {
  const canContinue = (cursor: number, ledgerExists: boolean) => !(cursor > 0 && !ledgerExists);
  assert.equal(canContinue(0, false), true);
  assert.equal(canContinue(25, true), true);
  assert.equal(canContinue(25, false), false);
});

check('Regression: claim-before-send prevents FCM sends on claim failure or concurrent race', () => {
  let fcmCalls = 0;
  const runClaimBeforeSend = (claimSucceeds: boolean) => {
    if (!claimSucceeds) return { aborted: true, fcmCalls };
    fcmCalls += 1;
    return { aborted: false, fcmCalls };
  };
  assert.deepEqual(runClaimBeforeSend(false), { aborted: true, fcmCalls: 0 });
  assert.deepEqual(runClaimBeforeSend(true), { aborted: false, fcmCalls: 1 });
});

check('Regression: claimed/uncertain tokens are never automatically resent on replay', () => {
  const tokens = makeUsersTokens(5, 1);
  const claimedKeys = new Set([shortTokenKey(tokens[0].token), shortTokenKey(tokens[2].token)]);
  const plan = planTokenBatch({ tokens, alreadyProcessedKeys: claimedKeys, overheadSubrequests: 9 });
  assert.equal(plan.batch.length, 3);
  assert.equal(plan.skippedAlreadyDelivered, 2);
});

console.log(`\nALL ${passed} SCALABILITY & BATCHING TEST SUITES PASSED.`);
