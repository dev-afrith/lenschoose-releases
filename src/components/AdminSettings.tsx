import { collection, doc, getDoc, onSnapshot, query, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { Check, ChevronDown, Info, KeyRound, Search, ShieldCheck, Users, UserCheck, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { useConfirm } from '../context/ConfirmationContext';
import type { UpdateStage } from '../hooks/useAppUpdate';
import type { AppVersionInfo } from '../lib/appUpdater';
import {
  auth,
  db,
  handleFirestoreError,
  OperationType,
} from '../lib/firebase';
import { classifyStaffAndAdmins } from '../lib/staffClassification';
import type { AdminRecord, ApprovalStatus, AppSection, UserProfile, UserRole } from '../types/lenschoose';
import { SettingsPage } from './SettingsPage';
import type { TutorialMode } from './TutorialOverlay';
import { UserAvatar } from './UserAvatar';
import { hashAdminPasscode } from '../lib/passcodeCrypto';

function formatDate(timestamp: unknown): string {
  if (!timestamp) return 'Not available';
  try {
    if (typeof timestamp === 'object' && timestamp !== null && 'seconds' in timestamp) {
      const date = new Date((timestamp as { seconds: number }).seconds * 1000);
      return date.toLocaleDateString('en-IN', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      });
    }
    if (timestamp instanceof Date) {
      return timestamp.toLocaleDateString('en-IN', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      });
    }
  } catch {
    return 'Not available';
  }
  return 'Not available';
}

interface AdminSettingsProps {
  isNative?: boolean;
  currentVersion?: AppVersionInfo | null;
  updateStage?: UpdateStage;
  updateError?: string | null;
  onCheckUpdates?: () => void;
  onNavigate?: (section: AppSection) => void;
  onReplayTutorial?: (mode?: TutorialMode) => void;
  onRequestSignOut?: () => void;
  registerBackHandler?: (handler: (() => Promise<boolean>) | null) => void;
}

type StaffFilter = 'all' | ApprovalStatus;

export function AdminSettings(props: AdminSettingsProps) {
  const {
    user,
    isActualAdmin,
    showLastActive,
    updateShowLastActive,
  } = useAuth();
  const { confirmAsync } = useConfirm();

  const [newPasscode, setNewPasscode] = useState('');
  const [confirmPasscode, setConfirmPasscode] = useState('');
  const [passcodeStatus, setPasscodeStatus] = useState<string | null>(null);
  const [hasStoredPasscode, setHasStoredPasscode] = useState(false);

  const [grantUid, setGrantUid] = useState('');
  const [grantEmail, setGrantEmail] = useState('');
  const [grantStatus, setGrantStatus] = useState<string | null>(null);

  const [staffList, setStaffList] = useState<UserProfile[]>([]);
  const [adminRecords, setAdminRecords] = useState<AdminRecord[]>([]);
  const [staffLoading, setStaffLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<StaffFilter>('all');
  const [expandedUids, setExpandedUids] = useState<Record<string, boolean>>({});
  const [selectedStaffDetails, setSelectedStaffDetails] = useState<UserProfile | null>(null);
  const [actionFeedback, setActionFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  useEffect(() => {
    if (!isActualAdmin) return;
    getDoc(doc(db, 'adminSettings', 'security'))
      .then((snap) => setHasStoredPasscode(snap.exists()))
      .catch(() => setHasStoredPasscode(false));

    const unsubUsers = onSnapshot(
      query(collection(db, 'users')),
      (snapshot) => {
        const users: UserProfile[] = snapshot.docs.map((d) => {
          const data = d.data();
          return {
            uid: d.id,
            email: String(data.email ?? ''),
            displayName: String(data.displayName ?? 'Staff Member'),
            photoURL: typeof data.photoURL === 'string' ? data.photoURL : '',
            theme: typeof data.theme === 'string' ? data.theme : undefined,
            showLastActive: typeof data.showLastActive === 'boolean' ? data.showLastActive : true,
            role: (data.role === 'admin' ? 'admin' : 'user') as UserRole,
            approvalStatus: (data.approvalStatus as ApprovalStatus | undefined) ?? 'approved',
            createdAt: data.createdAt,
            updatedAt: data.updatedAt,
          };
        });
        setStaffList(users);
        setStaffLoading(false);
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, 'users');
        setStaffLoading(false);
      },
    );

    const unsubAdmins = onSnapshot(
      query(collection(db, 'admins')),
      (snapshot) => {
        const admins: AdminRecord[] = snapshot.docs.map((d) => {
          const data = d.data();
          return {
            uid: d.id,
            email: String(data.email ?? ''),
            grantedBy: String(data.grantedBy ?? ''),
            createdAt: data.createdAt,
          };
        });
        setAdminRecords(admins);
      },
      () => {
        // Keep existing adminRecords on transient read error
      },
    );

    return () => {
      unsubUsers();
      unsubAdmins();
    };
  }, [isActualAdmin]);

  const { administrators, staffMembers, pendingStaffCount } = useMemo(
    () => classifyStaffAndAdmins(staffList, adminRecords),
    [staffList, adminRecords],
  );

  const filteredAdmins = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return administrators;
    return administrators.filter(
      (a) =>
        a.displayName.toLowerCase().includes(q) ||
        a.email.toLowerCase().includes(q) ||
        a.uid.toLowerCase().includes(q),
    );
  }, [administrators, searchQuery]);

  const filteredStaff = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return staffMembers.filter((staff) => {
      const effectiveStatus: ApprovalStatus = staff.approvalStatus ?? 'approved';
      if (statusFilter !== 'all' && effectiveStatus !== statusFilter) return false;
      if (!q) return true;
      return (
        staff.displayName.toLowerCase().includes(q) ||
        staff.email.toLowerCase().includes(q) ||
        staff.uid.toLowerCase().includes(q)
      );
    });
  }, [staffMembers, searchQuery, statusFilter]);

  const toggleExpanded = (uid: string) => {
    setExpandedUids((prev) => ({ ...prev, [uid]: !prev[uid] }));
  };

  if (!isActualAdmin) {
    return (
      <div className="bg-[var(--lc-surface)] border border-[var(--lc-border)] rounded-xl p-8 text-sm text-[var(--lc-text-muted)] text-center">
        Settings &amp; Staff Management are restricted to authorized administrators.
      </div>
    );
  }

  const handleSavePasscode = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setPasscodeStatus(null);

    if (newPasscode.length < 8 || !/[a-zA-Z]/.test(newPasscode) || !/[0-9]/.test(newPasscode)) {
      setPasscodeStatus('Passcode must be at least 8 characters and include both letters and numbers.');
      return;
    }
    if (newPasscode !== confirmPasscode) {
      setPasscodeStatus('Passcodes do not match.');
      return;
    }

    await confirmAsync({
      title: 'Change Admin Passcode?',
      message: 'Are you sure you want to update the administrator security passcode?',
      confirmLabel: 'Save Passcode',
      variant: 'default',
      icon: 'shield',
      onConfirm: async () => {
        try {
          const digest = await hashAdminPasscode(newPasscode);
          await setDoc(doc(db, 'adminSettings', 'security'), {
            passcodeHash: digest,
            algorithm: 'pbkdf2_sha256',
            updatedBy: user.uid,
            updatedAt: serverTimestamp(),
          });
          setHasStoredPasscode(true);
          setNewPasscode('');
          setConfirmPasscode('');
          setPasscodeStatus('Admin passcode updated securely.');
        } catch (error) {
          handleFirestoreError(error, OperationType.WRITE, 'adminSettings/security');
          throw error;
        }
      },
    });
  };

  const handleGrantAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setGrantStatus(null);

    const uid = grantUid.trim();
    const email = grantEmail.trim();
    if (!/^[a-zA-Z0-9_-]+$/.test(uid)) {
      setGrantStatus('Please enter a valid Firebase User UID.');
      return;
    }
    if (!email.includes('@')) {
      setGrantStatus('Please enter a valid email address.');
      return;
    }

    await confirmAsync({
      title: 'Authorize New Administrator?',
      message:
        'This user will receive full administrator privileges including staff approvals, brand pricing, and notifications.',
      details: [
        { label: 'Email', value: email },
        { label: 'Firebase UID', value: uid },
      ],
      confirmLabel: 'Grant Access',
      variant: 'warning',
      icon: 'shield',
      onConfirm: async () => {
        try {
          await setDoc(doc(db, 'admins', uid), {
            uid,
            email,
            grantedBy: user.uid,
            createdAt: serverTimestamp(),
          });
          await setDoc(
            doc(db, 'users', uid),
            {
              role: 'admin',
              approvalStatus: 'approved',
              updatedAt: serverTimestamp(),
            },
            { merge: true },
          );
          setGrantUid('');
          setGrantEmail('');
          setGrantStatus(`Admin role granted to ${email}.`);
        } catch (error) {
          handleFirestoreError(error, OperationType.CREATE, `admins/${uid}`);
          throw error;
        }
      },
    });
  };

  const handleStaffAction = async (
    staff: UserProfile,
    nextStatus: 'approved' | 'rejected' | 'revoked',
  ) => {
    setActionFeedback(null);
    const isRestore =
      nextStatus === 'approved' &&
      (staff.approvalStatus === 'revoked' || staff.approvalStatus === 'rejected');

    const config =
      nextStatus === 'approved'
        ? {
            title: isRestore ? 'Restore Staff Access?' : 'Approve Staff Access?',
            message: isRestore
              ? 'Are you sure you want to restore clinic access for this staff member?'
              : 'Are you sure you want to approve this staff member? They will gain access to authorized clinic data.',
            confirmLabel: isRestore ? 'Restore' : 'Approve',
            variant: 'success' as const,
            icon: 'approve' as const,
          }
        : nextStatus === 'revoked'
          ? {
              title: 'Revoke Staff Access?',
              message:
                "Are you sure you want to revoke this staff member's access? They will no longer be able to access restricted clinic data.",
              confirmLabel: 'Revoke Access',
              variant: 'danger' as const,
              icon: 'warning' as const,
            }
          : {
              title: 'Reject Access Request?',
              message: 'Are you sure you want to reject this access request?',
              confirmLabel: 'Reject Request',
              variant: 'danger' as const,
              icon: 'warning' as const,
            };

    await confirmAsync({
      title: config.title,
      message: config.message,
      details: [
        { label: 'Staff Name', value: staff.displayName },
        { label: 'Gmail', value: staff.email },
      ],
      confirmLabel: config.confirmLabel,
      variant: config.variant,
      icon: config.icon,
      onConfirm: async () => {
        try {
          await updateDoc(doc(db, 'users', staff.uid), {
            approvalStatus: nextStatus,
            updatedAt: serverTimestamp(),
          });
          if (nextStatus === 'approved') {
            const workerUrl = import.meta.env.VITE_FCM_WORKER_URL as string | undefined;
            if (workerUrl && auth.currentUser) {
              void auth.currentUser
                .getIdToken()
                .then((idToken) =>
                  fetch(`${workerUrl.replace(/\/$/, '')}/notify-staff-approval`, {
                    method: 'POST',
                    headers: {
                      Authorization: `Bearer ${idToken}`,
                      'Content-Type': 'application/json',
                    },
                    body: JSON.stringify({ staffUid: staff.uid }),
                  }),
                )
                .catch(() => {
                  // Hourly Worker fallback handles approval notifications if immediate call fails/offline
                });
            }
          }
          const verb =
            nextStatus === 'approved'
              ? isRestore
                ? 'restored'
                : 'approved'
              : nextStatus === 'rejected'
                ? 'rejected'
                : 'revoked';
          setActionFeedback({
            type: 'success',
            text: `${staff.displayName} (${staff.email}) access ${verb}.`,
          });
        } catch (error) {
          setActionFeedback({
            type: 'error',
            text: error instanceof Error ? error.message : 'Unable to update staff access.',
          });
          throw error;
        }
      },
    });
  };

  const getStatusBadgeClass = (status: ApprovalStatus) =>
    status === 'approved'
      ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30'
      : status === 'pending'
        ? 'bg-[var(--lc-warn-bg)] text-[var(--lc-warn-text)] border-[var(--lc-warn-border)]'
        : 'bg-[var(--lc-danger-bg)] text-[var(--lc-danger-text)] border-[var(--lc-danger-border)]';

  const renderAdminSubpage = (subpage: 'staff' | 'passcode' | 'authorize-admin') => {
    if (subpage === 'passcode') {
      return (
        <form
          onSubmit={(e) => void handleSavePasscode(e)}
          className="bg-[var(--lc-surface)] border border-[var(--lc-border)] rounded-2xl p-5 space-y-4 shadow-sm"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-base font-semibold text-[var(--lc-text)]">
              <KeyRound className="w-4 h-4 text-[var(--lc-accent-text)]" />
              <span>Admin Passcode</span>
            </div>
            {hasStoredPasscode && (
              <span className="text-[11px] font-medium px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-500 border border-emerald-500/30">
                Set
              </span>
            )}
          </div>
          <p className="text-xs text-[var(--lc-text-subtle)]">
            Secondary UI lock hashed with salted PBKDF2-SHA256.
          </p>

          <div className="space-y-2.5">
            <input
              type="password"
              value={newPasscode}
              onChange={(e) => setNewPasscode(e.target.value)}
              placeholder="New Passcode (min 6 chars)"
              className="w-full h-10 px-3 rounded-lg border border-[var(--lc-border-strong)] bg-[var(--lc-input)] text-sm text-[var(--lc-text)] placeholder:text-[var(--lc-text-subtle)] focus:outline-none focus:ring-2 focus:ring-[var(--lc-accent)]"
            />
            <input
              type="password"
              value={confirmPasscode}
              onChange={(e) => setConfirmPasscode(e.target.value)}
              placeholder="Confirm Passcode"
              className="w-full h-10 px-3 rounded-lg border border-[var(--lc-border-strong)] bg-[var(--lc-input)] text-sm text-[var(--lc-text)] placeholder:text-[var(--lc-text-subtle)] focus:outline-none focus:ring-2 focus:ring-[var(--lc-accent)]"
            />
          </div>

          {passcodeStatus && (
            <p className="text-xs font-medium text-[var(--lc-accent-text)]">{passcodeStatus}</p>
          )}

          <button
            type="submit"
            className="w-full py-2.5 px-4 text-xs font-semibold text-white bg-[var(--lc-accent)] hover:bg-[var(--lc-accent-hover)] rounded-xl transition-colors"
          >
            Save Passcode
          </button>
        </form>
      );
    }

    if (subpage === 'authorize-admin') {
      return (
        <form
          onSubmit={(e) => void handleGrantAdmin(e)}
          className="bg-[var(--lc-surface)] border border-[var(--lc-border)] rounded-2xl p-5 space-y-4 shadow-sm"
        >
          <div className="flex items-center gap-2 text-base font-semibold text-[var(--lc-text)]">
            <ShieldCheck className="w-4 h-4 text-[var(--lc-accent-text)]" />
            <span>Authorize Admin</span>
          </div>

          <div className="space-y-2.5">
            <input
              type="text"
              value={grantUid}
              onChange={(e) => setGrantUid(e.target.value)}
              placeholder="Firebase User UID"
              className="w-full h-10 px-3 rounded-lg border border-[var(--lc-border-strong)] bg-[var(--lc-input)] text-xs font-mono text-[var(--lc-text)] placeholder:text-[var(--lc-text-subtle)] focus:outline-none focus:ring-2 focus:ring-[var(--lc-accent)]"
            />
            <input
              type="email"
              value={grantEmail}
              onChange={(e) => setGrantEmail(e.target.value)}
              placeholder="colleague@gmail.com"
              className="w-full h-10 px-3 rounded-lg border border-[var(--lc-border-strong)] bg-[var(--lc-input)] text-sm text-[var(--lc-text)] placeholder:text-[var(--lc-text-subtle)] focus:outline-none focus:ring-2 focus:ring-[var(--lc-accent)]"
            />
          </div>

          {grantStatus && (
            <p className="text-xs font-medium text-[var(--lc-accent-text)]">{grantStatus}</p>
          )}

          <button
            type="submit"
            className="w-full py-2.5 px-4 text-xs font-semibold text-white bg-[var(--lc-accent)] hover:bg-[var(--lc-accent-hover)] rounded-xl transition-colors"
          >
            Grant Admin Access
          </button>
        </form>
      );
    }

    return (
      <div className="space-y-4">
        <section className="bg-[var(--lc-surface)] border border-[var(--lc-border)] rounded-2xl p-4 sm:p-5 space-y-4 shadow-sm">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <Users className="w-5 h-5 text-[var(--lc-accent-text)]" />
              <h2 className="font-display text-lg font-bold text-[var(--lc-text)]">
                Staff Management
              </h2>
              <span className="px-2.5 py-0.5 text-xs font-semibold bg-[var(--lc-soft-bg)] text-[var(--lc-soft-text)] rounded-full border border-[var(--lc-border)]">
                {administrators.length + staffMembers.length} Total
              </span>
              {pendingStaffCount > 0 && (
                <span className="px-2.5 py-0.5 text-xs font-semibold bg-[var(--lc-warn-bg)] text-[var(--lc-warn-text)] rounded-full border border-[var(--lc-warn-border)]">
                  {pendingStaffCount} Pending
                </span>
              )}
            </div>

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-[var(--lc-text-subtle)] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search name or email..."
                aria-label="Search staff by name or email"
                className="w-full sm:w-56 h-9 pl-8 pr-3 rounded-xl border border-[var(--lc-border-strong)] bg-[var(--lc-input)] text-xs text-[var(--lc-text)] placeholder:text-[var(--lc-text-subtle)] focus:outline-none focus:ring-2 focus:ring-[var(--lc-accent)]"
              />
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {(['all', 'pending', 'approved', 'rejected', 'revoked'] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => setStatusFilter(f)}
                  className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold border transition-colors ${
                    statusFilter === f
                      ? 'bg-[var(--lc-accent)] text-white border-[var(--lc-accent)]'
                      : 'bg-[var(--lc-surface-alt)] text-[var(--lc-text-muted)] border-[var(--lc-border)] hover:bg-[var(--lc-hover)]'
                  }`}
                >
                  {f.charAt(0).toUpperCase() + f.slice(1)}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="bg-[var(--lc-surface)] border border-[var(--lc-border)] rounded-2xl p-3.5 sm:p-4 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="text-xs font-semibold text-[var(--lc-text)]">Show my last active</div>
            <div className="text-[11px] text-[var(--lc-text-muted)]">
              Allow other administrators to view your last active timestamp.
            </div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={showLastActive}
            aria-label="Show my last active"
            onClick={() => void updateShowLastActive(!showLastActive)}
            className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors ${
              showLastActive ? 'bg-[var(--lc-accent)]' : 'bg-[var(--lc-border-strong)]'
            }`}
          >
            <span
              className={`pointer-events-none inline-block h-5 w-5 rounded-full bg-white shadow transition-transform ${
                showLastActive ? 'translate-x-5' : 'translate-x-0'
              }`}
            />
          </button>
        </div>

        {actionFeedback && (
          <div
            role={actionFeedback.type === 'error' ? 'alert' : 'status'}
            className={`p-3 rounded-xl border text-xs font-medium ${
              actionFeedback.type === 'success'
                ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400'
                : 'bg-[var(--lc-danger-bg)] border-[var(--lc-danger-border)] text-[var(--lc-danger-text)]'
            }`}
          >
            {actionFeedback.text}
          </div>
        )}

        {staffLoading ? (
          <div className="py-12 text-center text-sm text-[var(--lc-text-muted)]">
            Loading accounts...
          </div>
        ) : (
          <div className="space-y-6">
            {/* Section 1: Administrators */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-[var(--lc-border)]">
                <h3 className="font-display text-sm font-bold text-[var(--lc-text)] flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-[var(--lc-accent-text)]" />
                  <span>Administrators ({filteredAdmins.length})</span>
                </h3>
              </div>

              {filteredAdmins.length === 0 ? (
                <div className="py-5 text-center text-xs text-[var(--lc-text-subtle)] bg-[var(--lc-surface-alt)] rounded-xl border border-dashed border-[var(--lc-border)]">
                  No matching administrator accounts.
                </div>
              ) : (
                <div className="space-y-2">
                  {filteredAdmins.map((admin) => {
                    const expanded = Boolean(expandedUids[admin.uid]);
                    return (
                      <div
                        key={admin.uid}
                        className="rounded-xl bg-[var(--lc-surface-alt)] border border-[var(--lc-border)] overflow-hidden"
                      >
                        <div
                          role="button"
                          tabIndex={0}
                          aria-expanded={expanded}
                          onClick={() => toggleExpanded(admin.uid)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              toggleExpanded(admin.uid);
                            }
                          }}
                          className="px-3 py-2.5 flex items-center justify-between gap-2.5 cursor-pointer hover:bg-[var(--lc-hover)] transition-colors"
                        >
                          <div className="flex items-center gap-2.5 min-w-0 flex-1">
                            <UserAvatar src={admin.photoURL} name={admin.displayName} sizeClass="w-9 h-9" />
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="font-semibold text-sm text-[var(--lc-text)] truncate">
                                  {admin.displayName}
                                </span>
                                <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-blue-500/15 text-blue-400 border border-blue-500/30">
                                  Admin
                                </span>
                                {admin.isPrimaryAdmin && (
                                  <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/15 text-emerald-500 border border-emerald-500/30">
                                    Primary
                                  </span>
                                )}
                              </div>
                              <div className="text-xs text-[var(--lc-text-muted)] truncate">
                                {admin.email || '—'}
                              </div>
                            </div>
                          </div>

                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setSelectedStaffDetails(admin);
                              }}
                              aria-label={`View details for ${admin.displayName}`}
                              title="Account Details"
                              className="p-1.5 rounded-full bg-[var(--lc-surface)] hover:bg-[var(--lc-hover)] border border-[var(--lc-border-strong)] text-[var(--lc-accent-text)]"
                            >
                              <Info className="w-3.5 h-3.5" />
                            </button>
                            <ChevronDown
                              className={`w-4 h-4 text-[var(--lc-text-muted)] transition-transform ${
                                expanded ? 'rotate-180' : ''
                              }`}
                            />
                          </div>
                        </div>

                        {expanded && (
                          <div className="px-3.5 py-2.5 border-t border-[var(--lc-border)] bg-[var(--lc-surface)]/70 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--lc-text-muted)]">
                            <span className="font-mono break-all">UID: {admin.uid}</span>
                            {admin.showLastActive !== false && (
                              <span>Last active: {formatDate(admin.updatedAt)}</span>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Section 2: Staff Members */}
            <div className="space-y-2.5 pt-2 border-t border-[var(--lc-border-strong)]">
              <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-[var(--lc-border)]">
                <h3 className="font-display text-sm font-bold text-[var(--lc-text)] flex items-center gap-2">
                  <Users className="w-4 h-4 text-[var(--lc-accent-text)]" />
                  <span>Staff Members ({filteredStaff.length})</span>
                </h3>
              </div>

              {filteredStaff.length === 0 ? (
                <div className="py-8 text-center space-y-2 bg-[var(--lc-surface-alt)] rounded-xl border border-dashed border-[var(--lc-border)]">
                  <UserCheck className="w-7 h-7 mx-auto text-[var(--lc-text-subtle)]" />
                  <div className="text-xs font-medium text-[var(--lc-text)]">
                    No matching staff accounts
                  </div>
                </div>
              ) : (
                <div className="space-y-2">
                  {filteredStaff.map((staff) => {
                    const status: ApprovalStatus = staff.approvalStatus ?? 'approved';
                    const canManage = staff.uid !== user?.uid;
                    const expanded = Boolean(expandedUids[staff.uid]);

                    return (
                      <div
                        key={staff.uid}
                        className="rounded-xl bg-[var(--lc-surface-alt)] border border-[var(--lc-border)] overflow-hidden"
                      >
                        <div
                          role="button"
                          tabIndex={0}
                          aria-expanded={expanded}
                          onClick={() => toggleExpanded(staff.uid)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              toggleExpanded(staff.uid);
                            }
                          }}
                          className="px-3 py-2.5 flex items-center justify-between gap-2.5 cursor-pointer hover:bg-[var(--lc-hover)] transition-colors"
                        >
                          <div className="flex items-center gap-2.5 min-w-0 flex-1">
                            <UserAvatar src={staff.photoURL} name={staff.displayName} sizeClass="w-9 h-9" />
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="font-semibold text-sm text-[var(--lc-text)] truncate">
                                  {staff.displayName}
                                </span>
                                <span
                                  className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold border ${getStatusBadgeClass(
                                    status,
                                  )}`}
                                >
                                  {status.charAt(0).toUpperCase() + status.slice(1)}
                                </span>
                              </div>
                              <div className="text-xs text-[var(--lc-text-muted)] truncate">
                                {staff.email}
                              </div>
                            </div>
                          </div>

                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setSelectedStaffDetails(staff);
                              }}
                              aria-label={`View details for ${staff.displayName}`}
                              title="Staff Details"
                              className="p-1.5 rounded-full bg-[var(--lc-surface)] hover:bg-[var(--lc-hover)] border border-[var(--lc-border-strong)] text-[var(--lc-accent-text)]"
                            >
                              <Info className="w-3.5 h-3.5" />
                            </button>
                            <ChevronDown
                              className={`w-4 h-4 text-[var(--lc-text-muted)] transition-transform ${
                                expanded ? 'rotate-180' : ''
                              }`}
                            />
                          </div>
                        </div>

                        {expanded && (
                          <div className="px-3.5 py-2.5 border-t border-[var(--lc-border)] bg-[var(--lc-surface)]/70 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--lc-text-muted)]">
                            <span>Last active: {formatDate(staff.updatedAt)}</span>
                            {canManage && (
                              <div className="flex items-center gap-1.5">
                                {status !== 'approved' && (
                                  <button
                                    type="button"
                                    onClick={() => void handleStaffAction(staff, 'approved')}
                                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold bg-emerald-600 hover:bg-emerald-500 text-white"
                                  >
                                    <Check className="w-3 h-3" />
                                    {status === 'revoked' || status === 'rejected' ? 'Restore' : 'Approve'}
                                  </button>
                                )}
                                {status === 'pending' && (
                                  <button
                                    type="button"
                                    onClick={() => void handleStaffAction(staff, 'rejected')}
                                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold bg-[var(--lc-danger-bg)] text-[var(--lc-danger-text)] border border-[var(--lc-danger-border)]"
                                  >
                                    <X className="w-3 h-3" />
                                    Reject
                                  </button>
                                )}
                                {status === 'approved' && (
                                  <button
                                    type="button"
                                    onClick={() => void handleStaffAction(staff, 'revoked')}
                                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold bg-[var(--lc-danger-bg)] text-[var(--lc-danger-text)] border border-[var(--lc-danger-border)]"
                                  >
                                    <X className="w-3 h-3" />
                                    Revoke
                                  </button>
                                )}
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}
      </section>

      {/* Staff Details Modal */}
      {selectedStaffDetails && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-xs p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Staff account details"
          onClick={() => setSelectedStaffDetails(null)}
        >
          <div
            className="w-full max-w-md rounded-2xl bg-[var(--lc-surface)] border border-[var(--lc-border-strong)] p-6 shadow-2xl space-y-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <UserAvatar
                  src={selectedStaffDetails.photoURL}
                  name={selectedStaffDetails.displayName}
                  sizeClass="w-12 h-12"
                  textClass="text-base"
                />
                <div className="min-w-0">
                  <h3 className="font-display text-lg font-bold text-[var(--lc-text)] truncate">
                    {selectedStaffDetails.displayName}
                  </h3>
                  <p className="text-xs text-[var(--lc-text-muted)] truncate">
                    {selectedStaffDetails.email}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedStaffDetails(null)}
                aria-label="Close staff details"
                className="p-1.5 rounded-lg text-[var(--lc-text-muted)] hover:bg-[var(--lc-hover)] hover:text-[var(--lc-text)]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="rounded-xl bg-[var(--lc-surface-alt)] border border-[var(--lc-border)] divide-y divide-[var(--lc-border)] text-xs">
              <div className="p-3 flex items-center justify-between gap-3">
                <span className="text-[var(--lc-text-subtle)]">Account Role</span>
                <span className="font-semibold text-[var(--lc-text)]">
                  {adminRecords.some((a) => a.uid === selectedStaffDetails.uid)
                    ? 'Admin'
                    : 'Staff'}
                </span>
              </div>
              <div className="p-3 flex items-center justify-between gap-3">
                <span className="text-[var(--lc-text-subtle)]">Approval Status</span>
                <span className="font-semibold text-[var(--lc-text)] capitalize">
                  {adminRecords.some((a) => a.uid === selectedStaffDetails.uid)
                    ? 'approved'
                    : (selectedStaffDetails.approvalStatus ?? 'approved')}
                </span>
              </div>
              <div className="p-3 flex flex-col gap-1">
                <span className="text-[var(--lc-text-subtle)]">Firebase UID</span>
                <span className="font-mono text-[11px] text-[var(--lc-text)] break-all">
                  {selectedStaffDetails.uid}
                </span>
              </div>
              <div className="p-3 flex items-center justify-between gap-3">
                <span className="text-[var(--lc-text-subtle)]">First Sign-In</span>
                <span className="text-[var(--lc-text)]">
                  {formatDate(selectedStaffDetails.createdAt)}
                </span>
              </div>
              {(!adminRecords.some((a) => a.uid === selectedStaffDetails.uid) ||
                selectedStaffDetails.showLastActive !== false) && (
                <div className="p-3 flex items-center justify-between gap-3">
                  <span className="text-[var(--lc-text-subtle)]">Last Activity</span>
                  <span className="text-[var(--lc-text)]">
                    {formatDate(selectedStaffDetails.updatedAt)}
                  </span>
                </div>
              )}
              <div className="p-3 flex items-center justify-between gap-3">
                <span className="text-[var(--lc-text-subtle)]">Theme Preference</span>
                <span className="text-[var(--lc-text)] capitalize">
                  {selectedStaffDetails.theme
                    ? selectedStaffDetails.theme.replace('-', ' ')
                    : 'Default'}
                </span>
              </div>
            </div>

            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setSelectedStaffDetails(null)}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-[var(--lc-text)] bg-[var(--lc-soft-bg)] hover:bg-[var(--lc-soft-hover)] border border-[var(--lc-border-strong)]"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
    );
  };

  return (
    <SettingsPage
      {...props}
      staffCount={staffList.length}
      renderAdminSubpage={renderAdminSubpage}
    />
  );
}
