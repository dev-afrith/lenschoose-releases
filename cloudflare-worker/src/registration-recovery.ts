export interface AuthRegistrationCandidate {
  uid: string;
  email: string;
  emailVerified: boolean;
  displayName?: string;
  photoURL?: string;
  createdAtMs: number;
  providerIds: string[];
}

export interface RegistrationRecoveryStore {
  hasProfile(uid: string): Promise<boolean>;
  hasTombstone(uid: string): Promise<boolean>;
  hasLedger(uid: string): Promise<boolean>;
  rememberExistingProfile(uid: string, nowMs: number): Promise<void>;
  createPendingProfileIfAbsent(
    candidate: AuthRegistrationCandidate,
    nowMs: number,
  ): Promise<void>;
}

export type RecoveryResult =
  | 'ineligible'
  | 'tombstoned'
  | 'already-processed'
  | 'profile-existed'
  | 'recovered';

/**
 * Reconciles one Firebase Auth account with its Firestore staff profile.
 * The store's create operation must be atomic and conditional on both documents
 * being absent. This function never updates a profile or approval status.
 */
export async function recoverStaffRegistration(
  candidate: AuthRegistrationCandidate,
  rolloutStartedAtMs: number,
  nowMs: number,
  store: RegistrationRecoveryStore,
): Promise<RecoveryResult> {
  if (
    !candidate.uid ||
    !/^[A-Za-z0-9_-]{1,128}$/.test(candidate.uid) ||
    !candidate.emailVerified ||
    !candidate.email ||
    !candidate.providerIds.includes('google.com') ||
    !Number.isFinite(candidate.createdAtMs) ||
    candidate.createdAtMs < rolloutStartedAtMs
  ) {
    return 'ineligible';
  }

  if (await store.hasTombstone(candidate.uid)) return 'tombstoned';
  if (await store.hasLedger(candidate.uid)) return 'already-processed';

  if (await store.hasProfile(candidate.uid)) {
    await store.rememberExistingProfile(candidate.uid, nowMs);
    return 'profile-existed';
  }

  try {
    await store.createPendingProfileIfAbsent(candidate, nowMs);
    return 'recovered';
  } catch (error) {
    // A concurrent client registration or another Worker run may win the
    // create-only commit. Observe the winner and remember it without mutation.
    for (let attempt = 0; attempt < 3; attempt++) {
      if (await store.hasTombstone(candidate.uid)) return 'tombstoned';
      if (await store.hasLedger(candidate.uid)) return 'already-processed';
      if (await store.hasProfile(candidate.uid)) {
        await store.rememberExistingProfile(candidate.uid, nowMs);
        return 'profile-existed';
      }
      if (attempt < 2) await new Promise((resolve) => setTimeout(resolve, 25 * (attempt + 1)));
    }
    throw error;
  }
}
