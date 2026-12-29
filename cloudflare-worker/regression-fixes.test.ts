import assert from 'node:assert/strict';
import {
  ANDROID_NOTIFICATION_CHANNEL_ID,
  ANDROID_NOTIFICATION_COLOR,
  ANDROID_NOTIFICATION_ICON,
  BLOCKED_RELEASE_VERSION_CODES,
  buildFcmMessage,
  buildInvalidTokenDeactivationWrites,
  computeReleaseNextCursor,
  isHybridPayloadEnabled,
  parseRetryAfterMs,
  sanitizeLogError,
  sanitizeLogText,
} from './src/fcm-payload';
import {
  classifyFcmDeliveryOutcome,
  classifyFcmErrorOutcome,
  type EligibleUserRecord,
  isRecipientEligible,
  OCCASION_FCM_TTL_SECONDS,
  type OccasionSweepDeps,
  runOccasionNotificationSweep,
} from './src/occasion-scheduler';
import {
  CLOUDFLARE_FREE_SUBREQUEST_LIMIT,
  DEFAULT_MAX_TOKENS_PER_BATCH,
  planTokenBatch,
  SAFE_SUBREQUEST_BUDGET,
  shortTokenKey,
} from './src/delivery-batcher';
import { resolveOccasionsForDate } from './src/occasion-calendar';
import worker from './src/index';

let passed = 0;
async function check(name: string, fn: () => void | Promise<void>) {
  await fn();
  passed += 1;
  console.log(`PASS [${passed}]: ${name}`);
}

function utf8Bytes(str: string): number {
  return new TextEncoder().encode(str).byteLength;
}

async function run() {
  await check('Hybrid payload flag defaults to enabled and rolls back strictly on "false"', () => {
    assert.equal(isHybridPayloadEnabled(undefined), true);
    assert.equal(isHybridPayloadEnabled(''), true);
    assert.equal(isHybridPayloadEnabled('true'), true);
    assert.equal(isHybridPayloadEnabled('TRUE'), true);
    assert.equal(isHybridPayloadEnabled('1'), true);
    assert.equal(isHybridPayloadEnabled('false'), false);
    assert.equal(isHybridPayloadEnabled('FALSE'), false);
    assert.equal(isHybridPayloadEnabled(' false '), false);
  });

  await check('Hybrid FCM payload sends notification + lean data for v1.1.12 (versionCode 15) and legacy builds', () => {
    const dec29 = resolveOccasionsForDate('2026-12-29').confirmed[0];
    assert.ok(dec29, 'Dec 29 advance greeting must resolve');
    assert.equal(dec29.notificationId, 'occasion_new_year_2027-01-01_advance_3d');

    for (const vc of [15, 13, 12, undefined]) {
      const built = buildFcmMessage({
        token: 'fake_tok_123',
        title: dec29.title,
        body: dec29.message,
        dataPayload: { notificationId: dec29.notificationId, type: 'notification' },
        appVersionCode: vc,
        ttlSeconds: OCCASION_FCM_TTL_SECONDS,
        hybridEnabled: true,
        eventTimeIso: '2026-12-29T02:30:00.000Z',
      });

      assert.equal(built.mode, vc !== undefined && vc >= 13 ? 'hybrid' : 'notification_legacy');
      assert.equal(built.message.notification?.title, dec29.title);
      assert.equal(built.message.notification?.body, dec29.message);
      assert.equal(built.message.data.notificationId, dec29.notificationId);
      assert.equal(built.message.data.type, 'notification');
      // Tamil Unicode bodies must NOT be duplicated in `data` (stays safely below FCM 4KB limit)
      assert.equal(built.message.data.title, undefined);
      assert.equal(built.message.data.body, undefined);
      assert.ok(utf8Bytes(JSON.stringify(built.message)) < 4096);

      assert.equal(built.message.android.priority, 'high');
      assert.equal(built.message.android.ttl, '28800s');
      assert.deepEqual(built.message.android.notification, {
        channel_id: ANDROID_NOTIFICATION_CHANNEL_ID,
        icon: ANDROID_NOTIFICATION_ICON,
        color: ANDROID_NOTIFICATION_COLOR,
        event_time: '2026-12-29T02:30:00.000Z',
        notification_priority: 'PRIORITY_HIGH',
        default_sound: true,
        default_vibrate_timings: true,
        visibility: 'PRIVATE',
        tag: dec29.notificationId,
      });
    }
  });

  await check('Rollback flag restores data-only FCM payload for appVersionCode >= 13 only', () => {
    const modern = buildFcmMessage({
      token: 'fake_tok_modern',
      title: 'Title',
      body: 'Body text',
      dataPayload: { notificationId: 'n_1', type: 'notification' },
      appVersionCode: 15,
      ttlSeconds: 3600,
      hybridEnabled: false,
    });
    assert.equal(modern.mode, 'data_only');
    assert.equal(modern.message.notification, undefined);
    assert.equal(modern.message.android.notification, undefined);
    assert.equal(modern.message.data.title, 'Title');
    assert.equal(modern.message.data.body, 'Body text');
    assert.equal(modern.message.android.priority, 'high');
    assert.equal(modern.message.android.ttl, '3600s');

    const legacy = buildFcmMessage({
      token: 'fake_tok_legacy',
      title: 'Title',
      body: 'Body text',
      dataPayload: { feedbackId: 'fb_9', type: 'feedback', notificationId: '' },
      appVersionCode: 12,
      hybridEnabled: false,
    });
    assert.equal(legacy.mode, 'notification_legacy');
    assert.equal(legacy.message.notification?.title, 'Title');
    assert.equal(legacy.message.android.notification?.tag, 'fb_9');
  });

  await check('Payload truncation and TTL floor guards work cleanly', () => {
    const built = buildFcmMessage({
      token: 't',
      title: 'A'.repeat(200),
      body: 'B'.repeat(1500),
      dataPayload: { notificationId: 'n_trunc' },
      appVersionCode: 15,
      ttlSeconds: 30, // below 60s minimum -> omitted
      hybridEnabled: true,
    });
    assert.equal(built.message.notification?.title.length, 120);
    assert.equal(built.message.notification?.body.length, 1000);
    assert.equal(built.message.android.ttl, undefined);
  });

  await check('Invalid-token soft-deactivation enforces updateTime precondition, never deletes, deduplicates, and skips missing updateTime', () => {
    const nowIso = '2026-12-29T03:00:00.000Z';
    const plan = buildInvalidTokenDeactivationWrites(
      'lenschoose',
      '(default)',
      [
        { uid: 'u1', tokenId: 'abc123', updateTime: '2026-12-28T10:00:00.123456Z' },
        { uid: 'u1', tokenId: 'abc123', updateTime: '2026-12-28T10:00:00.123456Z' }, // duplicate
        { uid: 'u2', tokenId: 'def456' }, // missing updateTime -> MUST be skipped
        { uid: 'u3', tokenId: 'ghi789', updateTime: '   ' }, // blank updateTime -> MUST be skipped
        { uid: 'u4', tokenId: 'id/with slash', updateTime: '2026-12-27T01:00:00Z' },
      ],
      nowIso,
    );

    assert.equal(plan.writes.length, 2);
    assert.equal(plan.deduplicatedCount, 1);
    assert.equal(plan.skippedMissingUpdateTime, 2);

    const w0 = plan.writes[0] as {
      delete?: string;
      update: { name: string; fields: Record<string, unknown> };
      updateMask: { fieldPaths: string[] };
      currentDocument: { updateTime?: string; exists?: boolean };
    };
    assert.equal(w0.delete, undefined);
    assert.equal(w0.update.name, 'projects/lenschoose/databases/(default)/documents/users/u1/fcmTokens/abc123');
    assert.deepEqual(w0.update.fields, {
      invalid: { booleanValue: true },
      invalidatedAt: { timestampValue: nowIso },
    });
    assert.deepEqual(w0.updateMask, { fieldPaths: ['invalid', 'invalidatedAt'] });
    assert.deepEqual(w0.currentDocument, { updateTime: '2026-12-28T10:00:00.123456Z' });

    const w1 = plan.writes[1] as { update: { name: string } };
    assert.equal(
      w1.update.name,
      'projects/lenschoose/databases/(default)/documents/users/u4/fcmTokens/id%2Fwith%20slash',
    );
  });

  await check('FCM error classification separates invalid tokens, safe transient retries (429/503), and ambiguous errors', () => {
    // Backwards-compatible classifyFcmErrorOutcome
    assert.equal(classifyFcmErrorOutcome(200, '', ''), 'sent');
    assert.equal(classifyFcmErrorOutcome(404, 'UNREGISTERED', 'Requested entity was not found.'), 'invalid');
    assert.equal(classifyFcmErrorOutcome(404, 'NOT_FOUND', 'Requested entity was not found.'), 'invalid');
    assert.equal(classifyFcmErrorOutcome(404, 'NOT_FOUND', 'Project not found'), 'error');
    assert.equal(classifyFcmErrorOutcome(404, '', ''), 'error');
    assert.equal(
      classifyFcmErrorOutcome(400, 'INVALID_ARGUMENT', 'The registration token is not a valid FCM registration token'),
      'invalid',
    );
    assert.equal(classifyFcmErrorOutcome(400, 'INVALID_ARGUMENT', 'Invalid value at message.android.ttl'), 'error');
    assert.equal(classifyFcmErrorOutcome(403, 'SENDER_ID_MISMATCH', 'SenderId mismatch'), 'error');

    // Full delivery classification
    assert.equal(classifyFcmDeliveryOutcome(200, '', ''), 'sent');
    assert.equal(classifyFcmDeliveryOutcome(404, 'UNREGISTERED', 'Requested entity was not found.'), 'invalid');
    assert.equal(classifyFcmDeliveryOutcome(400, 'INVALID_ARGUMENT', 'Invalid registration token'), 'invalid');
    assert.equal(classifyFcmDeliveryOutcome(429, 'QUOTA_EXCEEDED', 'Too many requests'), 'transient');
    assert.equal(classifyFcmDeliveryOutcome(429, 'RESOURCE_EXHAUSTED', 'Rate limited'), 'transient');
    assert.equal(classifyFcmDeliveryOutcome(503, 'UNAVAILABLE', 'Service unavailable'), 'transient');
    // Ambiguous / non-retryable (must NEVER auto-resend or deactivate token)
    assert.equal(classifyFcmDeliveryOutcome(500, 'INTERNAL', 'Internal error'), 'ambiguous');
    assert.equal(classifyFcmDeliveryOutcome(502, 'BAD_GATEWAY', ''), 'ambiguous');
    assert.equal(classifyFcmDeliveryOutcome(504, 'DEADLINE_EXCEEDED', 'Timeout'), 'ambiguous');
    assert.equal(classifyFcmDeliveryOutcome(408, 'TIMEOUT', ''), 'ambiguous');
    assert.equal(classifyFcmDeliveryOutcome(401, 'UNAUTHENTICATED', 'Auth expired'), 'ambiguous');
    assert.equal(classifyFcmDeliveryOutcome(403, 'SENDER_ID_MISMATCH', 'Mismatch'), 'ambiguous');
    assert.equal(classifyFcmDeliveryOutcome(400, 'INVALID_ARGUMENT', 'Invalid ttl'), 'ambiguous');
  });

  await check('parseRetryAfterMs handles delta-seconds, HTTP-date, clamping, and invalid input', () => {
    const baseNow = Date.parse('2026-12-29T02:30:00.000Z');
    assert.equal(parseRetryAfterMs('1', 2000, baseNow), 1000);
    assert.equal(parseRetryAfterMs('15', 2000, baseNow), 2000);
    assert.equal(parseRetryAfterMs('0', 2000, baseNow), 0);
    assert.equal(parseRetryAfterMs('Tue, 29 Dec 2026 02:30:01 GMT', 2000, baseNow), 1000);
    assert.equal(parseRetryAfterMs('Tue, 29 Dec 2026 02:29:50 GMT', 2000, baseNow), 0);
    assert.equal(parseRetryAfterMs('not-a-date', 2000, baseNow), undefined);
    assert.equal(parseRetryAfterMs(null, 2000, baseNow), undefined);
  });

  await check('Dec 29 replay (29 tokens: 17 accepted, 12 invalid) propagates updateTime and records real completion timestamp', async () => {
    const scheduledMs = Date.parse('2026-12-29T02:30:00.000Z');
    const completionMs = Date.parse('2026-12-29T02:30:14.250Z');
    let claimedAt = '';
    let completedAt = '';
    const seenUpdateTimes: Array<string | undefined> = [];

    const deps: OccasionSweepDeps = {
      listAdminUids: async () => ['u0'],
      listUsers: async () =>
        Array.from({ length: 29 }, (_, i): EligibleUserRecord => ({
          uid: `u${i}`,
          displayName: `Staff ${i}`,
          email: `s${i}@clinic.test`,
          isAdmin: i === 0,
          approvalStatus: 'approved',
        })),
      hasTombstone: async () => false,
      listUserFcmTokens: async (uid) => [
        {
          tokenId: `hex${uid}`,
          token: `tok_${uid}`,
          appVersionCode: 15,
          updateTime: `2026-12-28T00:00:00Z`,
        },
      ],
      claimDeliveryLedger: async (_occ, nowIso) => {
        claimedAt = nowIso;
        return true;
      },
      saveNotificationRecord: async () => {},
      finalizeDeliveryLedger: async (_id, _stats, nowIso) => {
        completedAt = nowIso;
      },
      sendFcm: async ({ uid, updateTime }) => {
        seenUpdateTimes.push(updateTime);
        const idx = Number((uid || 'u0').slice(1));
        return idx < 17 ? 'sent' : 'invalid';
      },
    };

    const res = await runOccasionNotificationSweep({
      scheduledTimeMs: scheduledMs,
      deps,
      now: () => completionMs,
    });
    assert.equal(res.deliveries.length, 1);
    const stats = res.deliveries[0];
    assert.equal(stats.notificationId, 'occasion_new_year_2027-01-01_advance_3d');
    assert.equal(stats.uniqueTokenCount, 29);
    assert.equal(stats.sentCount, 17);
    assert.equal(stats.invalidTokenCount, 12);
    assert.equal(seenUpdateTimes.length, 29);
    assert.ok(seenUpdateTimes.every((t) => t === '2026-12-28T00:00:00Z'));
    assert.equal(claimedAt, '2026-12-29T02:30:00.000Z');
    assert.equal(completedAt, '2026-12-29T02:30:14.250Z');
  });

  await check('Sweep caps total transient retries to protect Cloudflare Free 50-subrequest limit during outage', async () => {
    let fcmCalls = 0;
    const deps: OccasionSweepDeps = {
      listAdminUids: async () => [],
      listUsers: async () =>
        Array.from({ length: 29 }, (_, i) => ({
          uid: `u${i}`,
          displayName: `Staff ${i}`,
          email: `s${i}@clinic.test`,
          isAdmin: false,
          approvalStatus: 'approved',
        })),
      hasTombstone: async () => false,
      listUserFcmTokens: async (uid) => [{ tokenId: `id_${uid}`, token: `t_${uid}`, appVersionCode: 15 }],
      claimDeliveryLedger: async () => true,
      saveNotificationRecord: async () => {},
      finalizeDeliveryLedger: async () => {},
      sendFcm: async () => {
        fcmCalls += 1;
        return 'transient';
      },
    };

    const res = await runOccasionNotificationSweep({
      scheduledTimeMs: Date.parse('2026-12-29T02:30:00.000Z'),
      deps,
      maxTransientRetries: 1,
      maxTotalTransientRetries: 5,
    });
    assert.equal(fcmCalls, 34, '29 initial sends + max 5 transient retries = 34 total calls');
    assert.equal(res.deliveries[0].transientFailureCount, 29);
    assert.ok(fcmCalls + 6 + 1 < CLOUDFLARE_FREE_SUBREQUEST_LIMIT);
  });

  await check('Release pagination cursor includes uncertain keys and stays strictly within subrequest budget', () => {
    const sent = new Set(['k1', 'k2']);
    const invalid = new Set(['k3']);
    const uncertain = new Set(['k4', 'k5']);
    const claimed = new Set(['k1', 'k2', 'k3', 'k4', 'k5']);
    assert.equal(
      computeReleaseNextCursor({
        hasMore: true,
        claimedKeys: claimed,
        sentKeys: sent,
        invalidKeys: invalid,
        uncertainKeys: uncertain,
      }),
      5,
    );
    assert.equal(
      computeReleaseNextCursor({
        hasMore: false,
        claimedKeys: claimed,
        sentKeys: sent,
        invalidKeys: invalid,
        uncertainKeys: uncertain,
      }),
      null,
    );

    const tokens = Array.from({ length: 60 }, (_, i) => ({
      uid: `u${i}`,
      tokenId: `tid_${i}`,
      token: `token_${i}_value`,
      appVersionCode: 15,
    }));
    const plan = planTokenBatch({
      tokens,
      alreadyProcessedKeys: new Set([shortTokenKey('token_0_value')]),
      overheadSubrequests: 11,
      maxTokensPerBatch: DEFAULT_MAX_TOKENS_PER_BATCH,
      cursor: 0,
    });
    assert.equal(plan.batch.length, 25);
    assert.equal(plan.hasMore, true);
    assert.ok(plan.estimatedSubrequests <= SAFE_SUBREQUEST_BUDGET);
    assert.ok(plan.estimatedSubrequests < CLOUDFLARE_FREE_SUBREQUEST_LIMIT);
  });

  await check('Recipient authorization enforces admin/approved/legacy and excludes disabled/deleted/tombstoned/pending', () => {
    const admins = new Set(['adm_doc']);
    assert.equal(isRecipientEligible({ uid: 'adm_doc', displayName: 'A', email: '', isAdmin: false, approvalStatus: 'pending' }, admins, false), true);
    assert.equal(isRecipientEligible({ uid: 'adm_doc', displayName: 'A', email: '', isAdmin: false, disabled: true }, admins, false), false);
    assert.equal(isRecipientEligible({ uid: 'adm_doc', displayName: 'A', email: '', isAdmin: false, deleted: true }, admins, false), false);
    assert.equal(isRecipientEligible({ uid: 'adm_doc', displayName: 'A', email: '', isAdmin: false }, admins, true), false);
    assert.equal(isRecipientEligible({ uid: 'ok', displayName: 'O', email: '', isAdmin: false, approvalStatus: 'approved' }, admins, false), true);
    assert.equal(isRecipientEligible({ uid: 'legacy', displayName: 'L', email: '', isAdmin: false }, admins, false), true);
    assert.equal(isRecipientEligible({ uid: 'pend', displayName: 'P', email: '', isAdmin: false, approvalStatus: 'pending' }, admins, false), false);
    assert.equal(isRecipientEligible({ uid: 'rev', displayName: 'R', email: '', isAdmin: false, approvalStatus: 'revoked' }, admins, false), false);
  });

  await check('Log sanitizer redacts secrets, FCM tokens, emails, and private keys', () => {
    const raw =
      'Failed Bearer super_secret_token_12345 for staff@example.com token cXYZ123456:APA91bFghijklmnopqrstuvwxyz01234567890123456789\n-----BEGIN PRIVATE KEY-----\nabc\n-----END PRIVATE KEY-----';
    const clean = sanitizeLogText(raw, 200);
    assert.ok(!clean.includes('super_secret_token_12345'));
    assert.ok(!clean.includes('staff@example.com'));
    assert.ok(!clean.includes('APA91b'));
    assert.ok(!clean.includes('BEGIN PRIVATE KEY'));
    assert.ok(clean.includes('Bearer [REDACTED]'));
    assert.ok(clean.includes('[REDACTED_EMAIL]'));
    assert.ok(clean.includes('[REDACTED_TOKEN]'));
    assert.ok(clean.includes('[REDACTED_KEY]'));
    assert.ok(!clean.includes('\n'));

    const errClean = sanitizeLogError(new Error('Oops user@clinic.com'));
    assert.ok(!errClean.includes('user@clinic.com'));
    assert.ok(errClean.includes('[REDACTED_EMAIL]'));
  });

  await check('v1.1.12 (versionCode 15) replay lock remains permanently enforced on /release-notify', async () => {
    assert.equal(BLOCKED_RELEASE_VERSION_CODES.has(15), true);
    const req = new Request('https://lenschoose-notifications.example/release-notify', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer test-secret',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ versionName: '1.1.12', versionCode: 15 }),
    });
    const res = await worker.fetch(req, {
      FIREBASE_PROJECT_ID: 'lenschoose',
      FIREBASE_DATABASE_ID: '(default)',
      RELEASE_TRIGGER_SECRET: 'test-secret',
      FCM_HYBRID_PAYLOAD_ENABLED: 'true',
    });
    assert.equal(res.status, 409);
    const json = (await res.json()) as { ok: boolean; error: string };
    assert.equal(json.ok, false);
    assert.match(json.error, /permanently locked/i);
  });

  console.log(`\nALL ${passed} REGRESSION FIX TEST SUITES PASSED.`);
}

run().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});
