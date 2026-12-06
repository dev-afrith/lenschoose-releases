import {
  collection,
  doc,
  onSnapshot,
  query,
  serverTimestamp,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  ArrowLeft,
  Check,
  Clock,
  Eye,
  Megaphone,
  Send,
  Users,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { useConfirm } from '../context/ConfirmationContext';
import { db } from '../lib/firebase';
import type {
  ApprovalStatus,
  NotificationRecord,
  NotificationRecipient,
  NotificationTargetType,
  UserProfile,
} from '../types/lenschoose';
import { UserAvatar } from './UserAvatar';

function formatDt(ts: unknown): string {
  if (!ts) return 'N/A';
  try {
    if (typeof ts === 'object' && ts !== null && 'seconds' in ts) {
      return new Date((ts as { seconds: number }).seconds * 1000).toLocaleString('en-IN', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      });
    }
  } catch {
    return 'N/A';
  }
  return 'N/A';
}

function toMs(ts: unknown): number {
  if (typeof ts === 'object' && ts !== null && 'seconds' in ts) {
    return (ts as { seconds: number }).seconds * 1000;
  }
  return 0;
}

export function ManageNotificationsPage() {
  const { user, isActualAdmin } = useAuth();
  const { confirmAsync } = useConfirm();
  const [approvedUsers, setApprovedUsers] = useState<UserProfile[]>([]);
  const [sentHistory, setSentHistory] = useState<NotificationRecord[]>([]);
  const [receiptCounts, setReceiptCounts] = useState<Record<string, number>>({});

  // Form state
  const [title, setTitle] = useState('');
  const [message, setMessage] = useState('');
  const [targetType, setTargetType] = useState<NotificationTargetType>('all');
  const [selectedUids, setSelectedUids] = useState<string[]>([]);
  const [sending, setSending] = useState(false);
  const [sendFeedback, setSendFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null,
  );

  // Detail read-tracking state
  const [selectedHistoryItem, setSelectedHistoryItem] = useState<NotificationRecord | null>(null);
  const [detailRecipients, setDetailRecipients] = useState<NotificationRecipient[]>([]);

  // Load all approved users (including admins) for targeting using authoritative /admins/{uid}
  useEffect(() => {
    if (!isActualAdmin) return;
    let adminUidSet = new Set<string>();
    const unsubAdmins = onSnapshot(query(collection(db, 'admins')), (admSnap) => {
      adminUidSet = new Set(admSnap.docs.map((a) => a.id));
    });
    const unsubUsers = onSnapshot(query(collection(db, 'users')), (snap) => {
      const list: UserProfile[] = snap.docs
        .map((d) => {
          const data = d.data();
          const isAdm = adminUidSet.has(d.id) || data.role === 'admin';
          const status: ApprovalStatus = isAdm
            ? 'approved'
            : ((data.approvalStatus as ApprovalStatus | undefined) ?? 'approved');
          return {
            uid: d.id,
            email: String(data.email ?? ''),
            displayName: String(data.displayName ?? 'Staff'),
            photoURL: typeof data.photoURL === 'string' ? data.photoURL : '',
            role: isAdm ? ('admin' as const) : ('user' as const),
            approvalStatus: status,
          };
        })
        .filter((u) => u.approvalStatus === 'approved')
        .sort((a, b) => a.displayName.localeCompare(b.displayName));
      setApprovedUsers(list);
    });
    return () => {
      unsubAdmins();
      unsubUsers();
    };
  }, [isActualAdmin]);

  // Load sent notifications history in real time
  useEffect(() => {
    if (!isActualAdmin) return;
    const unsub = onSnapshot(query(collection(db, 'notifications')), (snap) => {
      const list: NotificationRecord[] = snap.docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          title: String(data.title ?? ''),
          message: String(data.message ?? ''),
          senderUid: String(data.senderUid ?? ''),
          senderName: String(data.senderName ?? 'Admin'),
          senderEmail: String(data.senderEmail ?? ''),
          targetType: data.targetType === 'selected' ? 'selected' : 'all',
          recipientUids: Array.isArray(data.recipientUids) ? data.recipientUids.map(String) : [],
          recipientCount: Number(data.recipientCount ?? 0),
          createdAt: data.createdAt,
        };
      });
      list.sort((a, b) => toMs(b.createdAt) - toMs(a.createdAt));
      setSentHistory(list);
    });
    return () => unsub();
  }, [isActualAdmin]);

  // Listen to read counts for sent notifications
  useEffect(() => {
    if (!isActualAdmin || sentHistory.length === 0) return;
    const unsubs = sentHistory.slice(0, 25).map((n) =>
      onSnapshot(
        query(collection(db, 'notifications', n.id, 'recipients'), where('read', '==', true)),
        (snap) => {
          setReceiptCounts((prev) => ({ ...prev, [n.id]: snap.size }));
        },
      ),
    );
    return () => unsubs.forEach((u) => u());
  }, [isActualAdmin, sentHistory]);

  // Listen to recipient-level details when inspecting a sent notification
  useEffect(() => {
    if (!isActualAdmin || !selectedHistoryItem) {
      setDetailRecipients([]);
      return;
    }
    const unsub = onSnapshot(
      query(collection(db, 'notifications', selectedHistoryItem.id, 'recipients')),
      (snap) => {
        const list: NotificationRecipient[] = snap.docs.map((d) => {
          const data = d.data();
          return {
            uid: d.id,
            displayName: String(data.displayName ?? 'Staff'),
            email: String(data.email ?? ''),
            photoURL: typeof data.photoURL === 'string' ? data.photoURL : '',
            read: Boolean(data.read),
            readAt: data.readAt,
            createdAt: data.createdAt,
          };
        });
        list.sort((a, b) => Number(a.read) - Number(b.read) || a.displayName.localeCompare(b.displayName));
        setDetailRecipients(list);
      },
    );
    return () => unsub();
  }, [isActualAdmin, selectedHistoryItem]);

  const intendedRecipients = useMemo(
    () =>
      targetType === 'all'
        ? approvedUsers
        : approvedUsers.filter((u) => selectedUids.includes(u.uid)),
    [approvedUsers, selectedUids, targetType],
  );

  if (!isActualAdmin) {
    return (
      <div className="bg-[var(--lc-surface)] border border-[var(--lc-border)] rounded-xl p-8 text-sm text-[var(--lc-text-muted)] text-center">
        Manage Notifications is restricted to authorized administrators.
      </div>
    );
  }

  const toggleUserSelect = (uid: string) => {
    setSelectedUids((prev) =>
      prev.includes(uid) ? prev.filter((id) => id !== uid) : [...prev, uid],
    );
  };

  const handleOpenConfirm = async (e: React.FormEvent) => {
    e.preventDefault();
    setSendFeedback(null);
    if (!title.trim() || title.trim().length > 120) {
      setSendFeedback({ type: 'error', text: 'Title is required (max 120 characters).' });
      return;
    }
    if (!message.trim() || message.trim().length > 2000) {
      setSendFeedback({ type: 'error', text: 'Message is required (max 2000 characters).' });
      return;
    }
    if (intendedRecipients.length === 0) {
      setSendFeedback({ type: 'error', text: 'Select at least one approved recipient.' });
      return;
    }

    await confirmAsync({
      title: 'Send Notification?',
      message: `Send this notification to ${
        targetType === 'all'
          ? 'all approved clinic staff'
          : `${intendedRecipients.length} selected recipient(s)`
      }?`,
      details: [
        { label: 'Title', value: title.trim() },
        {
          label: 'Recipients',
          value:
            targetType === 'all'
              ? `All approved staff (${intendedRecipients.length})`
              : `${intendedRecipients.length} approved user(s)`,
        },
      ],
      confirmLabel: 'Send',
      variant: 'default',
      icon: 'send',
      onConfirm: handleConfirmSend,
    });
  };

  const handleConfirmSend = async () => {
    if (!user || sending) return;
    setSending(true);
    setSendFeedback(null);

    try {
      const notifRef = doc(collection(db, 'notifications'));
      const batch = writeBatch(db);
      const now = serverTimestamp();

      batch.set(notifRef, {
        title: title.trim(),
        message: message.trim(),
        senderUid: user.uid,
        senderName: (user.displayName || user.email || 'Admin').slice(0, 120),
        senderEmail: (user.email || '').slice(0, 200),
        targetType,
        recipientUids: intendedRecipients.map((r) => r.uid),
        recipientCount: intendedRecipients.length,
        createdAt: now,
      });

      for (const recipient of intendedRecipients) {
        batch.set(doc(db, 'notifications', notifRef.id, 'recipients', recipient.uid), {
          uid: recipient.uid,
          displayName: recipient.displayName,
          email: recipient.email,
          photoURL: recipient.photoURL || '',
          read: false,
          readAt: null,
          createdAt: now,
        });
      }

      await batch.commit();

      // Optional free-tier Cloudflare Worker FCM push trigger (if configured)
      const workerUrl = import.meta.env.VITE_FCM_WORKER_URL as string | undefined;
      if (workerUrl) {
        try {
          const idToken = await user.getIdToken();
          await fetch(workerUrl, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${idToken}`,
            },
            body: JSON.stringify({
              notificationId: notifRef.id,
              title: title.trim(),
              message: message.trim(),
              recipientUids: intendedRecipients.map((r) => r.uid),
            }),
          });
        } catch (pushErr) {
          console.warn('Background push trigger failed (in-app Firestore inbox still delivered):', pushErr);
        }
      }

      setTitle('');
      setMessage('');
      setSelectedUids([]);
      setTargetType('all');
      setSendFeedback({
        type: 'success',
        text: `Notification sent to ${intendedRecipients.length} approved user(s).`,
      });
    } catch (error) {
      setSendFeedback({
        type: 'error',
        text: error instanceof Error ? error.message : 'Failed to send notification.',
      });
      throw error;
    } finally {
      setSending(false);
    }
  };

  if (selectedHistoryItem) {
    const total = detailRecipients.length || selectedHistoryItem.recipientCount;
    const readCount = detailRecipients.filter((r) => r.read).length;
    const unreadCount = Math.max(0, total - readCount);
    const pct = total > 0 ? Math.round((readCount / total) * 100) : 0;

    return (
      <div className="max-w-4xl mx-auto space-y-6">
        <button
          type="button"
          onClick={() => setSelectedHistoryItem(null)}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold text-[var(--lc-text)] bg-[var(--lc-surface)] hover:bg-[var(--lc-hover)] border border-[var(--lc-border-strong)]"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          Back to Notification History
        </button>

        <section className="bg-[var(--lc-surface)] border border-[var(--lc-border-strong)] rounded-2xl p-6 space-y-4 shadow-sm">
          <div className="space-y-1">
            <h1 className="font-display text-xl font-bold text-[var(--lc-text)]">
              {selectedHistoryItem.title}
            </h1>
            <p className="text-xs text-[var(--lc-text-muted)]">
              Sent by {selectedHistoryItem.senderName} ({selectedHistoryItem.senderEmail}) ·{' '}
              {formatDt(selectedHistoryItem.createdAt)}
            </p>
          </div>
          <p className="text-sm text-[var(--lc-text)] bg-[var(--lc-surface-alt)] p-4 rounded-xl border border-[var(--lc-border)] whitespace-pre-line">
            {selectedHistoryItem.message}
          </p>

          <div className="space-y-2 pt-2">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-[var(--lc-text)]">
                Read Receipts: {readCount} of {total} read ({unreadCount} unread)
              </span>
              <span className="font-mono-tabular font-bold text-[var(--lc-accent-text)]">
                {pct}%
              </span>
            </div>
            <div className="w-full h-2.5 rounded-full bg-[var(--lc-surface-alt)] border border-[var(--lc-border)] overflow-hidden">
              <div
                className="h-full bg-emerald-500 transition-all duration-300"
                style={{ width: `${pct}%` }}
              />
            </div>
          </div>
        </section>

        <section className="bg-[var(--lc-surface)] border border-[var(--lc-border)] rounded-2xl p-6 space-y-4 shadow-sm">
          <h2 className="font-display text-base font-bold text-[var(--lc-text)]">
            Recipient Read Status ({total})
          </h2>
          <div className="divide-y divide-[var(--lc-border)]">
            {detailRecipients.map((r) => (
              <div
                key={r.uid}
                className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <UserAvatar src={r.photoURL} name={r.displayName} />
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-[var(--lc-text)] truncate">
                      {r.displayName}
                    </div>
                    <div className="text-xs text-[var(--lc-text-muted)] truncate">{r.email}</div>
                  </div>
                </div>

                <div className="flex items-center gap-2 text-xs shrink-0">
                  {r.read ? (
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full font-semibold bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
                      <Check className="w-3 h-3" />
                      Read · {formatDt(r.readAt)}
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full font-semibold bg-[var(--lc-warn-bg)] text-[var(--lc-warn-text)] border border-[var(--lc-warn-border)]">
                      <Clock className="w-3 h-3" />
                      Unread
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>
    );
  }

  return (
    <div className="max-w-[1400px] mx-auto space-y-8">
      <div>
        <div className="flex items-center gap-2.5">
          <Megaphone className="w-6 h-6 text-[var(--lc-accent-text)]" />
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-[var(--lc-text)] tracking-tight">
            Manage Notifications
          </h1>
        </div>
        <p className="text-sm text-[var(--lc-text-muted)] mt-1">
          Send announcements to approved clinic staff and monitor real-time read receipts.
        </p>
      </div>

      {/* Send Notification Form + Preview */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <form
          onSubmit={handleOpenConfirm}
          className="lg:col-span-2 bg-[var(--lc-surface)] border border-[var(--lc-border)] rounded-2xl p-6 space-y-4 shadow-sm"
        >
          <h2 className="font-display text-lg font-bold text-[var(--lc-text)]">
            Send Notification
          </h2>

          {sendFeedback && (
            <div
              role={sendFeedback.type === 'error' ? 'alert' : 'status'}
              className={`p-3 rounded-xl border text-xs font-medium ${
                sendFeedback.type === 'success'
                  ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400'
                  : 'bg-[var(--lc-danger-bg)] border-[var(--lc-danger-border)] text-[var(--lc-danger-text)]'
              }`}
            >
              {sendFeedback.text}
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold text-[var(--lc-text-muted)] mb-1.5">
              Notification Title
            </label>
            <input
              type="text"
              required
              maxLength={120}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g., Updated Zeiss Lens Pricing"
              className="w-full h-10 px-3 rounded-xl border border-[var(--lc-border-strong)] bg-[var(--lc-input)] text-sm text-[var(--lc-text)] placeholder:text-[var(--lc-text-subtle)] focus:outline-none focus:ring-2 focus:ring-[var(--lc-accent)]"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-[var(--lc-text-muted)] mb-1.5">
              Notification Message
            </label>
            <textarea
              required
              rows={4}
              maxLength={2000}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="Write a clear message for clinic staff..."
              className="w-full p-3 rounded-xl border border-[var(--lc-border-strong)] bg-[var(--lc-input)] text-sm text-[var(--lc-text)] placeholder:text-[var(--lc-text-subtle)] focus:outline-none focus:ring-2 focus:ring-[var(--lc-accent)]"
            />
          </div>

          <div className="space-y-2.5">
            <label className="block text-xs font-semibold text-[var(--lc-text-muted)]">
              Recipients (Approved Users Only)
            </label>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setTargetType('all')}
                className={`px-3.5 py-2 rounded-xl text-xs font-semibold border transition-colors ${
                  targetType === 'all'
                    ? 'bg-[var(--lc-accent)] text-white border-[var(--lc-accent)]'
                    : 'bg-[var(--lc-surface-alt)] text-[var(--lc-text-muted)] border-[var(--lc-border)]'
                }`}
              >
                All Approved Users ({approvedUsers.length})
              </button>
              <button
                type="button"
                onClick={() => setTargetType('selected')}
                className={`px-3.5 py-2 rounded-xl text-xs font-semibold border transition-colors ${
                  targetType === 'selected'
                    ? 'bg-[var(--lc-accent)] text-white border-[var(--lc-accent)]'
                    : 'bg-[var(--lc-surface-alt)] text-[var(--lc-text-muted)] border-[var(--lc-border)]'
                }`}
              >
                Selected Approved Users ({selectedUids.length})
              </button>
            </div>

            {targetType === 'selected' && (
              <div className="max-h-48 overflow-y-auto rounded-xl border border-[var(--lc-border)] bg-[var(--lc-surface-alt)] p-2 space-y-1">
                {approvedUsers.map((u) => {
                  const checked = selectedUids.includes(u.uid);
                  return (
                    <label
                      key={u.uid}
                      className="flex items-center gap-3 p-2 rounded-lg hover:bg-[var(--lc-hover)] cursor-pointer text-xs"
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleUserSelect(u.uid)}
                        className="w-4 h-4 accent-[var(--lc-accent)]"
                      />
                      <UserAvatar src={u.photoURL} name={u.displayName} sizeClass="w-7 h-7" />
                      <div className="min-w-0">
                        <div className="font-semibold text-[var(--lc-text)] truncate">
                          {u.displayName}
                        </div>
                        <div className="text-[11px] text-[var(--lc-text-muted)] truncate">
                          {u.email}
                        </div>
                      </div>
                    </label>
                  );
                })}
              </div>
            )}
          </div>

          <div className="flex justify-end pt-2">
            <button
              type="submit"
              disabled={sending}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-xs font-semibold text-white bg-[var(--lc-accent)] hover:bg-[var(--lc-accent-hover)] disabled:opacity-50 transition-colors shadow-sm"
            >
              <Send className="w-3.5 h-3.5" />
              Send Notification
            </button>
          </div>
        </form>

        {/* Live Notification Preview */}
        <div className="bg-[var(--lc-surface)] border border-[var(--lc-border)] rounded-2xl p-6 space-y-4 shadow-sm h-fit">
          <h2 className="font-display text-sm font-bold uppercase tracking-wider text-[var(--lc-text-muted)]">
            Notification Preview
          </h2>
          <div className="p-4 rounded-xl bg-[var(--lc-soft-bg)]/50 border border-[var(--lc-accent)]/40 space-y-2">
            <div className="text-xs font-bold text-[var(--lc-accent-text)]">LensChoose</div>
            <div className="font-display text-sm font-bold text-[var(--lc-text)]">
              {title.trim() || 'Notification Title'}
            </div>
            <p className="text-xs text-[var(--lc-text-muted)] whitespace-pre-line leading-relaxed">
              {message.trim() || 'Your notification message preview will appear here.'}
            </p>
            <div className="pt-2 border-t border-[var(--lc-border)] text-[11px] text-[var(--lc-text-subtle)] flex items-center gap-1.5">
              <Users className="w-3.5 h-3.5" />
              <span>{intendedRecipients.length} recipient(s)</span>
            </div>
          </div>
        </div>
      </div>

      {/* Sent Notification History */}
      <section className="bg-[var(--lc-surface)] border border-[var(--lc-border)] rounded-2xl p-6 space-y-5 shadow-sm">
        <h2 className="font-display text-lg font-bold text-[var(--lc-text)]">
          Sent Notification History ({sentHistory.length})
        </h2>

        {sentHistory.length === 0 ? (
          <p className="text-xs text-[var(--lc-text-muted)] py-6 text-center">
            No notifications sent yet.
          </p>
        ) : (
          <div className="space-y-3">
            {sentHistory.map((item) => {
              const total = item.recipientCount;
              const readCount = receiptCounts[item.id] ?? 0;
              const unreadCount = Math.max(0, total - readCount);
              const pct = total > 0 ? Math.round((readCount / total) * 100) : 0;

              return (
                <div
                  key={item.id}
                  className="p-4 rounded-xl bg-[var(--lc-surface-alt)] border border-[var(--lc-border)] space-y-3"
                >
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                    <div className="space-y-1 min-w-0">
                      <h3 className="font-display text-sm font-bold text-[var(--lc-text)]">
                        {item.title}
                      </h3>
                      <p className="text-xs text-[var(--lc-text-muted)] line-clamp-2">
                        {item.message}
                      </p>
                      <div className="text-[11px] text-[var(--lc-text-subtle)]">
                        Sent by {item.senderName} · {formatDt(item.createdAt)}
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => setSelectedHistoryItem(item)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-[var(--lc-surface)] hover:bg-[var(--lc-hover)] border border-[var(--lc-border-strong)] text-[var(--lc-text)] shrink-0"
                    >
                      <Eye className="w-3.5 h-3.5 text-[var(--lc-accent-text)]" />
                      View Receipts
                    </button>
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--lc-text-muted)]">
                      <span>
                        Recipients: <strong>{total}</strong> · Read: <strong>{readCount}</strong> · Unread:{' '}
                        <strong>{unreadCount}</strong>
                      </span>
                      <span className="font-mono-tabular font-bold text-[var(--lc-accent-text)]">
                        {pct}% read
                      </span>
                    </div>
                    <div className="w-full h-2 rounded-full bg-[var(--lc-surface)] border border-[var(--lc-border)] overflow-hidden">
                      <div
                        className="h-full bg-emerald-500 transition-all duration-300"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
