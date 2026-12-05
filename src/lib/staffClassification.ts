import type { AdminRecord, ApprovalStatus, UserProfile } from '../types/lenschoose';

export interface ClassifiedAdmin extends UserProfile {
  isPrimaryAdmin: boolean;
}

export interface ClassifiedAccounts {
  administrators: ClassifiedAdmin[];
  staffMembers: UserProfile[];
  pendingStaffCount: number;
}

/**
 * Classifies and deduplicates accounts by Firebase UID using authoritative
 * Firestore /admins/{uid} records (never hardcoded emails or display names).
 */
export function classifyStaffAndAdmins(
  users: UserProfile[],
  adminRecords: AdminRecord[],
): ClassifiedAccounts {
  const adminByUid = new Map<string, AdminRecord>();
  for (const rec of adminRecords) {
    if (rec.uid && !adminByUid.has(rec.uid)) {
      adminByUid.set(rec.uid, rec);
    }
  }

  const seenUids = new Set<string>();
  const administrators: ClassifiedAdmin[] = [];
  const staffMembers: UserProfile[] = [];

  for (const u of users) {
    if (!u.uid || seenUids.has(u.uid)) continue;
    seenUids.add(u.uid);

    const adminRec = adminByUid.get(u.uid);
    if (adminRec) {
      administrators.push({
        ...u,
        role: 'admin',
        approvalStatus: 'approved',
        isPrimaryAdmin:
          adminRec.grantedBy === u.uid || adminRec.grantedBy === 'migration-role-sync',
      });
    } else {
      staffMembers.push({
        ...u,
        role: 'user',
        approvalStatus: (u.approvalStatus ?? 'approved') as ApprovalStatus,
      });
    }
  }

  // Include any /admins/{uid} doc that does not yet have a /users/{uid} doc
  for (const [uid, rec] of adminByUid.entries()) {
    if (seenUids.has(uid)) continue;
    seenUids.add(uid);
    administrators.push({
      uid,
      email: rec.email || '',
      displayName: rec.email ? rec.email.split('@')[0] : 'Administrator',
      photoURL: '',
      role: 'admin',
      approvalStatus: 'approved',
      createdAt: rec.createdAt,
      updatedAt: rec.createdAt,
      isPrimaryAdmin: rec.grantedBy === uid || rec.grantedBy === 'migration-role-sync',
    });
  }

  administrators.sort((a, b) => {
    if (a.isPrimaryAdmin !== b.isPrimaryAdmin) return a.isPrimaryAdmin ? -1 : 1;
    return a.displayName.localeCompare(b.displayName);
  });

  staffMembers.sort((a, b) => {
    const aPending = a.approvalStatus === 'pending' ? 0 : 1;
    const bPending = b.approvalStatus === 'pending' ? 0 : 1;
    if (aPending !== bPending) return aPending - bPending;
    return a.displayName.localeCompare(b.displayName);
  });

  const pendingStaffCount = staffMembers.filter((s) => s.approvalStatus === 'pending').length;

  return { administrators, staffMembers, pendingStaffCount };
}
