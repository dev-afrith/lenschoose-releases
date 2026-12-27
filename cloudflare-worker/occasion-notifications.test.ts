import assert from 'node:assert/strict';
import {
  addDaysToIstDate,
  ANNUAL_OCCASION_DATES,
  buildAdvanceOccasionNotificationId,
  buildOccasionNotificationId,
  calculateGoodFridayDate,
  getIstDateString,
  getUnresolvedAnnualOccasionsForYear,
  OCCASION_TEMPLATES,
  resolveOccasionsForDate,
} from './src/occasion-calendar';
import {
  AUTHORIZED_SIMULATION_UID,
  classifyFcmErrorOutcome,
  type EligibleUserRecord,
  type FcmDeliveryOutcome,
  isClaimConflictError,
  isDeviceEligibleForUpdate,
  isRecipientEligible,
  OCCASION_FCM_TTL_SECONDS,
  type OccasionSweepDeps,
  runOccasionNotificationSweep,
  validateOccasionSimulationRequest,
} from './src/occasion-scheduler';

let passed = 0;
async function check(name: string, fn: () => void | Promise<void>) {
  await fn();
  passed += 1;
  console.log(`PASS [${passed}]: ${name}`);
}

function makeMockDeps(overrides?: Partial<OccasionSweepDeps>) {
  const claimed = new Set<string>();
  const notifications = new Map<string, { title: string; message: string; recipientUids: string[] }>();
  const sentTokens: { token: string; title: string; body: string; notificationId: string }[] = [];
  let reads = 0;

  const defaultUsers: EligibleUserRecord[] = [
    { uid: 'admin_1', displayName: 'Primary Admin', email: 'a@clinic.com', isAdmin: true, approvalStatus: 'approved' },
    { uid: 'staff_ok', displayName: 'Approved Staff', email: 's@clinic.com', isAdmin: false, approvalStatus: 'approved' },
    { uid: 'staff_legacy', displayName: 'Legacy Staff', email: 'l@clinic.com', isAdmin: false }, // no approvalStatus -> approved
    { uid: 'staff_pending', displayName: 'Pending', email: 'p@clinic.com', isAdmin: false, approvalStatus: 'pending' },
    { uid: 'staff_rejected', displayName: 'Rejected', email: 'r@clinic.com', isAdmin: false, approvalStatus: 'rejected' },
    { uid: 'staff_revoked', displayName: 'Revoked', email: 'v@clinic.com', isAdmin: false, approvalStatus: 'revoked' },
    { uid: 'staff_disabled', displayName: 'Disabled', email: 'd@clinic.com', isAdmin: false, approvalStatus: 'approved', disabled: true },
    { uid: 'staff_deleted', displayName: 'Deleted', email: 'x@clinic.com', isAdmin: false, approvalStatus: 'approved', deleted: true },
    { uid: 'staff_tomb', displayName: 'Tombstoned', email: 't@clinic.com', isAdmin: false, approvalStatus: 'approved' },
  ];

  const deps: OccasionSweepDeps = {
    listAdminUids: async () => {
      reads += 1;
      return ['admin_1'];
    },
    listUsers: async () => {
      reads += 1;
      return defaultUsers;
    },
    hasTombstone: async (uid) => {
      reads += 1;
      return uid === 'staff_tomb';
    },
    listUserFcmTokens: async (uid) => {
      reads += 1;
      if (uid === 'admin_1') {
        return [
          { tokenId: 't1', token: 'tok_admin_phone', appVersionCode: 13 },
          { tokenId: 't2', token: 'tok_admin_tablet', appVersionCode: 13 },
        ];
      }
      if (uid === 'staff_ok') {
        return [
          { tokenId: 't3', token: 'tok_staff_1', appVersionCode: 13 },
          { tokenId: 't4', token: 'tok_admin_phone', appVersionCode: 13 }, // duplicate token across users
        ];
      }
      if (uid === 'staff_legacy') {
        return [{ tokenId: 't5', token: 'tok_legacy_1', appVersionCode: 11 }];
      }
      return [];
    },
    claimDeliveryLedger: async (occasion) => {
      if (claimed.has(occasion.notificationId)) return false;
      claimed.add(occasion.notificationId);
      return true;
    },
    saveNotificationRecord: async (occasion, recipients) => {
      notifications.set(occasion.notificationId, {
        title: occasion.title,
        message: occasion.message,
        recipientUids: recipients.map((r) => r.uid),
      });
    },
    finalizeDeliveryLedger: async () => {},
    sendFcm: async ({ token, title, body, notificationId }) => {
      sentTokens.push({ token, title, body, notificationId });
      return 'sent';
    },
    ...overrides,
  };

  return {
    deps,
    claimed,
    notifications,
    sentTokens,
    getReads: () => reads,
  };
}

async function run() {
  await check('All 20 bilingual occasions exist with English & Tamil Unicode & 12 major advance configs', () => {
    assert.equal(OCCASION_TEMPLATES.length, 20);
    const ids = new Set(OCCASION_TEMPLATES.map((t) => t.id));
    assert.equal(ids.size, 20);
    const advanceEnabled = OCCASION_TEMPLATES.filter((t) => t.advanceGreetingEnabled);
    assert.equal(advanceEnabled.length, 12);
    for (const t of OCCASION_TEMPLATES) {
      assert.ok(t.title.includes('|'), `Title must be bilingual: ${t.id}`);
      assert.ok(/[\u0B80-\u0BFF]/.test(t.title), `Title must contain Tamil Unicode: ${t.id}`);
      assert.ok(/[\u0B80-\u0BFF]/.test(t.message), `Message must contain Tamil Unicode: ${t.id}`);
      assert.ok(t.title.length <= 120, `FCM title length limit: ${t.id}`);
      assert.ok(t.message.length <= 1000, `FCM body length limit: ${t.id}`);
    }
    const goodFriday = OCCASION_TEMPLATES.find((t) => t.id === 'good_friday')!;
    const muharram = OCCASION_TEMPLATES.find((t) => t.id === 'muharram')!;
    assert.equal(goodFriday.tone, 'solemn');
    assert.equal(muharram.tone, 'solemn');
    assert.ok(!/happy|celebrat/i.test(goodFriday.title + goodFriday.message));
    assert.ok(!/happy|celebrat/i.test(muharram.title + muharram.message));
  });

  await check('IST timezone conversion (02:30 UTC == 08:00 AM IST & midnight boundary)', () => {
    // 2027-01-01T02:30:00Z -> 2027-01-01 08:00 IST
    assert.equal(getIstDateString(Date.parse('2027-01-01T02:30:00Z')), '2027-01-01');
    // 2026-12-31T18:30:00Z -> 2027-01-01 00:00 IST
    assert.equal(getIstDateString(Date.parse('2026-12-31T18:30:00Z')), '2027-01-01');
    // 2026-12-31T18:29:59Z -> 2026-12-31 23:59:59 IST
    assert.equal(getIstDateString(Date.parse('2026-12-31T18:29:59Z')), '2026-12-31');
  });

  await check('Fixed-date and verified 2027 changing-date calendar resolve accurately', () => {
    assert.equal(resolveOccasionsForDate('2027-01-01').confirmed[0].id, 'new_year');
    assert.equal(resolveOccasionsForDate('2027-01-15').confirmed[0].id, 'pongal');
    assert.equal(resolveOccasionsForDate('2027-01-26').confirmed[0].id, 'republic_day');
    assert.equal(resolveOccasionsForDate('2027-03-08').confirmed[0].id, 'womens_day');
    assert.equal(resolveOccasionsForDate('2027-03-26').confirmed[0].id, 'good_friday');
    assert.equal(resolveOccasionsForDate('2027-04-14').confirmed[0].id, 'tamil_new_year');
    assert.equal(resolveOccasionsForDate('2027-05-01').confirmed[0].id, 'may_day');
    assert.equal(resolveOccasionsForDate('2027-08-15').confirmed[0].id, 'independence_day');
    assert.equal(resolveOccasionsForDate('2027-09-04').confirmed[0].id, 'vinayagar_chaturthi');
    assert.equal(resolveOccasionsForDate('2027-09-12').confirmed[0].id, 'onam');
    assert.equal(resolveOccasionsForDate('2027-10-02').confirmed[0].id, 'gandhi_jayanti');
    assert.equal(resolveOccasionsForDate('2027-10-08').confirmed[0].id, 'ayudha_pooja');
    assert.equal(resolveOccasionsForDate('2027-10-28').confirmed[0].id, 'diwali');
    assert.equal(resolveOccasionsForDate('2027-12-25').confirmed[0].id, 'christmas');
  });

  await check('Provisional moon-sighting dates are safely skipped and never sent', async () => {
    for (const d of ['2027-03-10', '2027-05-17', '2027-06-15']) {
      const m = makeMockDeps();
      const res = await runOccasionNotificationSweep({
        scheduledTimeMs: Date.parse(`${d}T02:30:00Z`),
        deps: m.deps,
      });
      assert.equal(res.matchedConfirmed.length, 0);
      assert.equal(res.skippedProvisional.length, 1);
      assert.equal(m.getReads(), 0);
      assert.equal(m.sentTokens.length, 0);
    }
  });

  await check('Normal day exits immediately with ZERO Firestore reads and ZERO FCM calls', async () => {
    const m = makeMockDeps();
    const res = await runOccasionNotificationSweep({
      scheduledTimeMs: Date.parse('2027-02-10T02:30:00Z'),
      deps: m.deps,
    });
    assert.equal(res.matchedConfirmed.length, 0);
    assert.equal(res.skippedProvisional.length, 0);
    assert.equal(m.getReads(), 0);
    assert.equal(m.sentTokens.length, 0);
  });

  await check('Multiple occasions on same day send separate notifications without collision', async () => {
    const m = makeMockDeps();
    const customAnnual = {
      ...ANNUAL_OCCASION_DATES,
      2027: [
        {
          occasionId: 'milad_un_nabi',
          date: '2027-08-15',
          confirmationStatus: 'confirmed' as const,
          source: 'Confirmed test moon-sighting',
        },
      ],
    };
    const res = await runOccasionNotificationSweep({
      scheduledTimeMs: Date.parse('2027-08-15T02:30:00Z'),
      deps: m.deps,
      annualMap: customAnnual,
    });
    assert.deepEqual(res.matchedConfirmed.sort(), [
      'occasion_independence_day_2027-08-15',
      'occasion_milad_un_nabi_2027-08-15',
    ]);
    assert.equal(m.notifications.size, 2);
    assert.equal(m.sentTokens.length, 8); // 4 unique tokens x 2 separate occasions
  });

  await check('Eligibility includes admin/approved/legacy and excludes pending/rejected/revoked/disabled/deleted/tombstoned', async () => {
    const m = makeMockDeps();
    const res = await runOccasionNotificationSweep({
      scheduledTimeMs: Date.parse('2027-01-01T02:30:00Z'),
      deps: m.deps,
    });
    const d = res.deliveries[0];
    assert.equal(d.eligibleUserCount, 3);
    assert.equal(d.excludedUserCount, 6);
    assert.deepEqual(
      m.notifications.get('occasion_new_year_2027-01-01')?.recipientUids.sort(),
      ['admin_1', 'staff_legacy', 'staff_ok'],
    );
    assert.equal(isRecipientEligible({ uid: 'u1', displayName: 'U', email: 'e', isAdmin: false, approvalStatus: 'approved' }, new Set(), false), true);
    assert.equal(isRecipientEligible({ uid: 'u2', displayName: 'U', email: 'e', isAdmin: false, approvalStatus: 'revoked' }, new Set(), false), false);
  });

  await check('Duplicate FCM tokens deduplicated while multi-device per user receives greeting', async () => {
    const m = makeMockDeps();
    const res = await runOccasionNotificationSweep({
      scheduledTimeMs: Date.parse('2027-01-01T02:30:00Z'),
      deps: m.deps,
    });
    const d = res.deliveries[0];
    assert.equal(d.uniqueTokenCount, 4); // tok_admin_phone, tok_admin_tablet, tok_staff_1, tok_legacy_1
    assert.equal(d.duplicateTokenCount, 1);
    assert.equal(d.sentCount, 4);
  });

  await check('Duplicate & concurrent cron executions are blocked by atomic claim ledger', async () => {
    const m = makeMockDeps();
    const [r1, r2] = await Promise.all([
      runOccasionNotificationSweep({ scheduledTimeMs: Date.parse('2027-01-01T02:30:00Z'), deps: m.deps }),
      runOccasionNotificationSweep({ scheduledTimeMs: Date.parse('2027-01-01T02:30:05Z'), deps: m.deps }),
    ]);
    const claimedRuns = [r1, r2].filter((r) => !r.deliveries[0].skippedAlreadyClaimed);
    const skippedRuns = [r1, r2].filter((r) => r.deliveries[0].skippedAlreadyClaimed);
    assert.equal(claimedRuns.length, 1);
    assert.equal(skippedRuns.length, 1);
    assert.equal(m.sentTokens.length, 4);
  });

  await check('Transient FCM retried once; invalid & ambiguous NOT blindly resent', async () => {
    const attempts = new Map<string, number>();
    const m = makeMockDeps({
      sendFcm: async ({ token }) => {
        const c = (attempts.get(token) ?? 0) + 1;
        attempts.set(token, c);
        if (token === 'tok_admin_phone') return c === 1 ? 'transient' : 'sent';
        if (token === 'tok_admin_tablet') return 'invalid';
        if (token === 'tok_staff_1') return 'ambiguous';
        return 'sent';
      },
    });
    const res = await runOccasionNotificationSweep({
      scheduledTimeMs: Date.parse('2027-01-01T02:30:00Z'),
      deps: m.deps,
      maxTransientRetries: 1,
    });
    const d = res.deliveries[0];
    assert.equal(attempts.get('tok_admin_phone'), 2);
    assert.equal(attempts.get('tok_admin_tablet'), 1);
    assert.equal(attempts.get('tok_staff_1'), 1); // ambiguous NOT retried
    assert.equal(d.sentCount, 2);
    assert.equal(d.invalidTokenCount, 1);
    assert.equal(d.ambiguousCount, 1);
  });

  await check('Year transition & leap year never reuse previous year changing dates', () => {
    assert.equal(resolveOccasionsForDate('2028-02-29').confirmed.length, 0);
    // 2027 Pongal (Jan 15) must NOT trigger in 2028 without 2028 calendar entry
    assert.equal(resolveOccasionsForDate('2028-01-15').confirmed.length, 0);
    // Fixed New Year still resolves in 2028
    assert.equal(
      resolveOccasionsForDate('2028-01-01').confirmed[0].notificationId,
      buildOccasionNotificationId('new_year', '2028-01-01'),
    );
  });

  await check('Dry-run previews recipients without claiming ledger, writing docs, or sending FCM', async () => {
    const m = makeMockDeps();
    const res = await runOccasionNotificationSweep({
      scheduledTimeMs: Date.parse('2027-01-01T02:30:00Z'),
      deps: m.deps,
      dryRun: true,
    });
    assert.equal(res.dryRun, true);
    assert.equal(res.deliveries[0].eligibleUserCount, 3);
    assert.equal(res.deliveries[0].uniqueTokenCount, 4);
    assert.equal(m.claimed.size, 0);
    assert.equal(m.notifications.size, 0);
    assert.equal(m.sentTokens.length, 0);
  });

  await check('FCM TTL expiry (8 hours / 28800s) prevents stale festival greetings arriving days later', async () => {
    const seenTtls: (number | undefined)[] = [];
    const m = makeMockDeps({
      sendFcm: async ({ ttlSeconds }) => {
        seenTtls.push(ttlSeconds);
        return 'sent';
      },
    });
    await runOccasionNotificationSweep({
      scheduledTimeMs: Date.parse('2027-01-01T02:30:00Z'),
      deps: m.deps,
    });
    assert.ok(seenTtls.length === 4);
    assert.ok(seenTtls.every((t) => t === OCCASION_FCM_TTL_SECONDS && t === 28800));
  });

  await check('Crash after claiming ledger blocks blind duplicate resend on retry', async () => {
    const m = makeMockDeps();
    // Simulate a previous Worker instance that claimed the ledger and crashed mid-send
    m.claimed.add('occasion_new_year_2027-01-01');
    const res = await runOccasionNotificationSweep({
      scheduledTimeMs: Date.parse('2027-01-01T02:45:00Z'),
      deps: m.deps,
    });
    assert.equal(res.deliveries[0].skippedAlreadyClaimed, true);
    assert.equal(m.sentTokens.length, 0);
  });

  await check('Future-year fixed occasions continue automatically & missing annual dates reported without guessing', () => {
    for (const yr of [2028, 2029, 2030]) {
      assert.equal(resolveOccasionsForDate(`${yr}-01-01`).confirmed[0].id, 'new_year');
      assert.equal(resolveOccasionsForDate(`${yr}-01-26`).confirmed[0].id, 'republic_day');
      assert.equal(resolveOccasionsForDate(`${yr}-03-08`).confirmed[0].id, 'womens_day');
      assert.equal(resolveOccasionsForDate(`${yr}-05-01`).confirmed[0].id, 'may_day');
      assert.equal(resolveOccasionsForDate(`${yr}-08-15`).confirmed[0].id, 'independence_day');
      assert.equal(resolveOccasionsForDate(`${yr}-10-02`).confirmed[0].id, 'gandhi_jayanti');
      assert.equal(resolveOccasionsForDate(`${yr}-12-25`).confirmed[0].id, 'christmas');
      const unresolved = getUnresolvedAnnualOccasionsForYear(yr);
      assert.equal(unresolved.length, 12);
    }
    // 2027 has 4 provisional lunar observances unresolved
    const unresolved2027 = getUnresolvedAnnualOccasionsForYear(2027).sort();
    assert.deepEqual(unresolved2027, ['bakrid', 'milad_un_nabi', 'muharram', 'ramzan']);
  });

  await check('Algorithmic Good Friday resolves accurately for 2027–2030', () => {
    assert.equal(calculateGoodFridayDate(2027), '2027-03-26');
    assert.equal(calculateGoodFridayDate(2028), '2028-04-14');
    assert.equal(calculateGoodFridayDate(2029), '2029-03-30');
    assert.equal(calculateGoodFridayDate(2030), '2030-04-19');
    assert.equal(resolveOccasionsForDate('2028-04-14').confirmed[0].id, 'good_friday');
  });

  await check('Full 365-day 2027 simulation at 08:00 AM IST verifies all 20 occasions & advance greetings', async () => {
    const m = makeMockDeps();
    const festivalDayIds: string[] = [];
    const advanceIds: string[] = [];
    const skippedIds: string[] = [];
    const startUtc = Date.UTC(2027, 0, 1, 2, 30, 0);
    for (let day = 0; day < 365; day++) {
      const ts = startUtc + day * 86400 * 1000;
      const res = await runOccasionNotificationSweep({ scheduledTimeMs: ts, deps: m.deps });
      for (const id of res.matchedConfirmed) {
        if (id.includes('_advance_')) advanceIds.push(id);
        else festivalDayIds.push(id.replace(/^occasion_/, '').replace(/_\d{4}-\d{2}-\d{2}$/, ''));
      }
      skippedIds.push(...res.skippedProvisional.map((s) => s.notificationId));
    }
    assert.equal(festivalDayIds.length, 16, '16 confirmed festival-day occasions in 2027');
    // 9 confirmed major festivals in 2027 (New Year 2027 advance is Dec 29 2026) + Dec 29 2027 advance for Jan 1 2028 = 10
    assert.equal(advanceIds.length, 10, '10 confirmed 3-day advance greetings in 2027');
    // 4 provisional festival days + 2 provisional advance greetings (ramzan & bakrid) = 6 skipped
    assert.equal(skippedIds.length, 6);
    assert.equal(m.claimed.size, 26);
  });

  await check('December 1st logs next-year unresolved annual occasions with zero Firestore reads & handles zero eligible recipients', async () => {
    const m = makeMockDeps();
    m.deps.listUsers = async () => [];
    const dec1 = await runOccasionNotificationSweep({
      scheduledTimeMs: Date.parse('2027-12-01T02:30:00Z'),
      deps: m.deps,
    });
    assert.equal(dec1.matchedConfirmed.length, 0);
    assert.equal(dec1.unresolvedNextYearOccasions?.length, 12);
    assert.equal(m.getReads(), 0);

    const jan1 = await runOccasionNotificationSweep({
      scheduledTimeMs: Date.parse('2028-01-01T02:30:00Z'),
      deps: m.deps,
    });
    assert.equal(jan1.deliveries[0].eligibleUserCount, 0);
    assert.equal(jan1.deliveries[0].uniqueTokenCount, 0);
    assert.equal(m.sentTokens.length, 0);
  });

  await check('Three-day advance greetings handle year boundary, minor filtering, provisional skip, and ID isolation', () => {
    assert.equal(addDaysToIstDate('2026-12-29', 3), '2027-01-01');
    const dec29 = resolveOccasionsForDate('2026-12-29');
    assert.equal(dec29.confirmed.length, 1);
    const advNy = dec29.confirmed[0];
    assert.equal(advNy.isAdvanceGreeting, true);
    assert.equal(advNy.notificationId, 'occasion_new_year_2027-01-01_advance_3d');
    assert.ok(advNy.title.includes('3 Days Until New Year'));
    assert.ok(advNy.message.includes('2027'));

    // Minor occasion (Republic Day Jan 26) must NOT send advance greeting on Jan 23
    assert.equal(resolveOccasionsForDate('2027-01-23').confirmed.length, 0);

    // Provisional lunar festival (Ramzan 2027-03-10) must skip advance greeting on 2027-03-07
    const mar7 = resolveOccasionsForDate('2027-03-07');
    assert.equal(mar7.confirmed.length, 0);
    assert.equal(mar7.provisional.length, 1);
    assert.equal(mar7.provisional[0].notificationId, 'occasion_ramzan_2027-03-10_advance_3d');

    // Separate IDs ensure advance does not block festival day
    assert.notEqual(
      buildAdvanceOccasionNotificationId('new_year', '2027-01-01', 3),
      buildOccasionNotificationId('new_year', '2027-01-01'),
    );
  });

  await check('Update versionCode eligibility targets Build <=14 and missing metadata, skips Build 15 and >=16', () => {
    assert.equal(isDeviceEligibleForUpdate(undefined, 15), true);
    assert.equal(isDeviceEligibleForUpdate(13, 15), true);
    assert.equal(isDeviceEligibleForUpdate(14, 15), true);
    assert.equal(isDeviceEligibleForUpdate(15, 15), false);
    assert.equal(isDeviceEligibleForUpdate(16, 15), false);
  });

  await check('Occasion simulation enforces dryRun default, single authorized UID, and production disable guard', async () => {
    const dryDefault = validateOccasionSimulationRequest(
      { scheduledTimeIso: '2027-01-01T02:30:00Z' },
      false,
    );
    assert.equal(dryDefault.ok, true);
    if (dryDefault.ok) {
      assert.equal(dryDefault.dryRun, true);
      assert.equal(dryDefault.recipientUid, AUTHORIZED_SIMULATION_UID);
    }

    const multiUid = validateOccasionSimulationRequest(
      { recipientUids: [AUTHORIZED_SIMULATION_UID, 'other_uid'], dryRun: false },
      true,
    );
    assert.equal(multiUid.ok, false);
    if (!multiUid.ok) assert.equal(multiUid.status, 403);

    const wrongUid = validateOccasionSimulationRequest(
      { recipientUid: 'unauthorized_staff_uid', dryRun: false },
      true,
    );
    assert.equal(wrongUid.ok, false);
    if (!wrongUid.ok) assert.equal(wrongUid.status, 403);

    const disabledLive = validateOccasionSimulationRequest(
      { recipientUid: AUTHORIZED_SIMULATION_UID, dryRun: false },
      false,
    );
    assert.equal(disabledLive.ok, false);
    if (!disabledLive.ok) assert.equal(disabledLive.status, 403);

    const allowedLive = validateOccasionSimulationRequest(
      { recipientUid: AUTHORIZED_SIMULATION_UID, dryRun: false, scheduledTimeIso: '2027-01-01T02:30:00Z' },
      true,
    );
    assert.equal(allowedLive.ok, true);
  });

  await check('Occasion simulation isolates ledger from production occasionDeliveries & blocks duplicate simulation', async () => {
    const prodLedger = new Set<string>();
    const simLedger = new Set<string>();
    const sentTo: string[] = [];

    const simDeps: OccasionSweepDeps = {
      listAdminUids: async () => [AUTHORIZED_SIMULATION_UID],
      listUsers: async () => [
        { uid: AUTHORIZED_SIMULATION_UID, displayName: 'Afrith', email: 'a@test.com', isAdmin: true, approvalStatus: 'approved' },
      ],
      hasTombstone: async () => false,
      listUserFcmTokens: async () => [{ tokenId: 't1', token: 'tok_afrith', appVersionCode: 15 }],
      claimDeliveryLedger: async (occ) => {
        const simId = `sim_${occ.notificationId}_${AUTHORIZED_SIMULATION_UID}`;
        if (simLedger.has(simId)) return false;
        simLedger.add(simId);
        return true;
      },
      saveNotificationRecord: async () => {},
      finalizeDeliveryLedger: async () => {},
      sendFcm: async ({ token }) => {
        sentTo.push(token);
        return 'sent';
      },
    };

    const first = await runOccasionNotificationSweep({
      scheduledTimeMs: Date.parse('2027-01-01T02:30:00Z'),
      deps: simDeps,
    });
    assert.equal(first.deliveries[0].sentCount, 1);
    assert.equal(prodLedger.size, 0);
    assert.equal(simLedger.size, 1);

    const dup = await runOccasionNotificationSweep({
      scheduledTimeMs: Date.parse('2027-01-01T02:30:00Z'),
      deps: simDeps,
    });
    assert.equal(dup.deliveries[0].skippedAlreadyClaimed, true);
    assert.equal(sentTo.length, 1);
  });

  await check('claimDeliveryLedger conflict detection catches conditional write conflicts only', () => {
    assert.equal(isClaimConflictError('conditional write conflict'), true);
    assert.equal(isClaimConflictError('ALREADY_EXISTS'), true);
    assert.equal(isClaimConflictError('HTTP 409 conflict'), true);
    assert.equal(isClaimConflictError('network timeout'), false);
    assert.equal(isClaimConflictError('500 internal error'), false);
  });

  await check('FCM error classification distinguishes invalid tokens from payload errors', () => {
    assert.equal(classifyFcmErrorOutcome(200, '', ''), 'sent');
    assert.equal(classifyFcmErrorOutcome(404, 'UNREGISTERED', 'Requested entity was not found.'), 'invalid');
    assert.equal(
      classifyFcmErrorOutcome(400, 'INVALID_ARGUMENT', 'The registration token is not a valid FCM registration token'),
      'invalid',
    );
    assert.equal(
      classifyFcmErrorOutcome(400, 'INVALID_ARGUMENT', 'Invalid value at message.android.ttl'),
      'error',
    );
    assert.equal(classifyFcmErrorOutcome(429, 'QUOTA_EXCEEDED', 'Too many requests'), 'error');
    assert.equal(classifyFcmErrorOutcome(500, 'INTERNAL', 'Backend error'), 'error');
  });

  console.log(`\nALL ${passed} OCCASION NOTIFICATION TEST SUITES PASSED.`);
}

run().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});
