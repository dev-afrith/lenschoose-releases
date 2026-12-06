import {
  collection,
  doc,
  onSnapshot,
  query,
  serverTimestamp,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import { ArrowLeft, Check, Clock, Search } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { useConfirm } from '../context/ConfirmationContext';
import { db } from '../lib/firebase';
import type {
  FeedbackCategory,
  FeedbackStatus,
  FeedbackSubmission,
} from '../types/lenschoose';

interface AdminFeedbackPageProps {
  initialFeedbackId?: string | null;
  onClearInitialFeedback?: () => void;
  onBack?: () => void;
  registerBackHandler?: (handler: (() => Promise<boolean>) | null) => void;
}

const CATEGORIES: ('All' | FeedbackCategory)[] = [
  'All',
  'App Issue',
  'Clinic Issue',
  'Workplace Complaint',
  'Suggestion',
  'Other',
];

const STATUSES: ('All' | FeedbackStatus)[] = [
  'All',
  'Pending',
  'In Progress',
  'Solved',
  'Denied',
];

function statusBadgeClass(status: FeedbackStatus): string {
  switch (status) {
    case 'Pending':
      return 'bg-amber-500/15 text-amber-500 border-amber-500/30';
    case 'In Progress':
      return 'bg-blue-500/15 text-blue-400 border-blue-500/30';
    case 'Solved':
      return 'bg-emerald-500/15 text-emerald-500 border-emerald-500/30';
    case 'Denied':
      return 'bg-rose-500/15 text-rose-500 border-rose-500/30';
  }
}

function formatTs(ts: unknown): string {
  if (!ts) return 'Just now';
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
    if (typeof ts === 'number') {
      return new Date(ts).toLocaleString('en-IN', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      });
    }
  } catch {
    return 'Recently';
  }
  return 'Recently';
}

export function AdminFeedbackPage({
  initialFeedbackId,
  onClearInitialFeedback,
  onBack,
  registerBackHandler,
}: AdminFeedbackPageProps = {}) {
  const { user, isActualAdmin, effectiveRole } = useAuth();
  const { confirmAsync } = useConfirm();
  const [items, setItems] = useState<FeedbackSubmission[]>([]);
  const [search, setSearch] = useState('');
  const [catFilter, setCatFilter] = useState<'All' | FeedbackCategory>('All');
  const [statusFilter, setStatusFilter] = useState<'All' | FeedbackStatus>('All');
  const [selected, setSelected] = useState<FeedbackSubmission | null>(null);
  const [nextStatus, setNextStatus] = useState<FeedbackStatus>('Pending');
  const [responseText, setResponseText] = useState('');
  const [denialReason, setDenialReason] = useState('');
  const [saving, setSaving] = useState(false);
  const [feedbackMsg, setFeedbackMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  useEffect(() => {
    if (!isActualAdmin) return;
    const unsub = onSnapshot(query(collection(db, 'feedbackSubmissions')), (snap) => {
      const list: FeedbackSubmission[] = snap.docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          referenceNumber: String(data.referenceNumber ?? d.id),
          uid: String(data.uid ?? ''),
          userName: String(data.userName ?? 'Staff'),
          userEmail: String(data.userEmail ?? ''),
          category: (data.category as FeedbackCategory) || 'Other',
          subject: String(data.subject ?? ''),
          description: String(data.description ?? ''),
          status: (data.status as FeedbackStatus) || 'Pending',
          adminResponse: String(data.adminResponse ?? ''),
          denialReason: typeof data.denialReason === 'string' ? data.denialReason : undefined,
          updatedByUid: typeof data.updatedByUid === 'string' ? data.updatedByUid : undefined,
          updatedByName: typeof data.updatedByName === 'string' ? data.updatedByName : undefined,
          history: Array.isArray(data.history) ? data.history : [],
          createdAt: data.createdAt,
          updatedAt: data.updatedAt,
          resolvedAt: data.resolvedAt,
        };
      });
      list.sort((a, b) => {
        const aSec = (a.createdAt as { seconds?: number } | undefined)?.seconds ?? 0;
        const bSec = (b.createdAt as { seconds?: number } | undefined)?.seconds ?? 0;
        return bSec - aSec;
      });
      setItems(list);
    });
    return () => unsub();
  }, [isActualAdmin]);

  useEffect(() => {
    if (!initialFeedbackId || items.length === 0) return;
    const match = items.find((i) => i.id === initialFeedbackId);
    if (match) {
      setSelected(match);
      setNextStatus(match.status);
      setResponseText(match.adminResponse || '');
      setDenialReason(match.denialReason || '');
      setFeedbackMsg(null);
      onClearInitialFeedback?.();
    }
  }, [initialFeedbackId, items, onClearInitialFeedback]);

  useEffect(() => {
    if (!registerBackHandler) return;
    registerBackHandler(async () => {
      if (selected) {
        setSelected(null);
        return true;
      }
      return false;
    });
    return () => registerBackHandler(null);
  });

  const pendingCount = useMemo(
    () => items.filter((i) => i.status === 'Pending').length,
    [items],
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((i) => {
      if (catFilter !== 'All' && i.category !== catFilter) return false;
      if (statusFilter !== 'All' && i.status !== statusFilter) return false;
      if (!q) return true;
      return (
        i.subject.toLowerCase().includes(q) ||
        i.userName.toLowerCase().includes(q) ||
        i.userEmail.toLowerCase().includes(q) ||
        i.referenceNumber.toLowerCase().includes(q)
      );
    });
  }, [items, search, catFilter, statusFilter]);

  if (!isActualAdmin || effectiveRole !== 'admin') {
    return (
      <div className="bg-[var(--lc-surface)] border border-[var(--lc-border)] rounded-xl p-8 text-sm text-[var(--lc-text-muted)]">
        Feedback &amp; Complaints management is restricted to Admin accounts.
      </div>
    );
  }

  const openDetail = (item: FeedbackSubmission) => {
    setSelected(item);
    setNextStatus(item.status);
    setResponseText(item.adminResponse || '');
    setDenialReason(item.denialReason || '');
    setFeedbackMsg(null);
  };

  const handleSaveUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selected || !user || saving) return;
    setFeedbackMsg(null);

    if (nextStatus === 'Denied' && denialReason.trim().length < 3) {
      setFeedbackMsg({ type: 'error', text: 'A reason is mandatory when marking as Denied.' });
      return;
    }

    const confirmConfig =
      nextStatus === 'Solved'
        ? {
            title: 'Mark Complaint as Solved?',
            message: 'Are you sure you want to mark this submission as Solved and notify the staff member?',
            confirmLabel: 'Mark Solved',
            variant: 'success' as const,
            icon: 'approve' as const,
          }
        : nextStatus === 'Denied'
          ? {
              title: 'Deny Complaint?',
              message: 'Are you sure you want to mark this submission as Denied and notify the staff member?',
              confirmLabel: 'Deny',
              variant: 'danger' as const,
              icon: 'warning' as const,
            }
          : {
              title: 'Update Complaint Status?',
              message: 'Save these status and response changes and notify the staff member?',
              confirmLabel: 'Save Update',
              variant: 'default' as const,
              icon: 'save' as const,
            };

    await confirmAsync({
      title: confirmConfig.title,
      message: confirmConfig.message,
      details: [
        { label: 'Reference', value: selected.referenceNumber },
        { label: 'New Status', value: nextStatus },
        ...(nextStatus === 'Denied' ? [{ label: 'Reason', value: denialReason.trim() }] : []),
      ],
      confirmLabel: confirmConfig.confirmLabel,
      variant: confirmConfig.variant,
      icon: confirmConfig.icon,
      onConfirm: async () => {
        setSaving(true);
        try {
          const adminName = (user.displayName || user.email || 'Admin').slice(0, 120);
          const historyNote =
            nextStatus === 'Denied'
              ? `Denied: ${denialReason.trim()}`
              : responseText.trim()
                ? responseText.trim().slice(0, 180)
                : `Status changed to ${nextStatus}`;

          const nextHistory = [
            ...selected.history,
            {
              status: nextStatus,
              note: historyNote,
              updatedByUid: user.uid,
              updatedByName: adminName,
              updatedAtMs: Date.now(),
            },
          ];

          await updateDoc(doc(db, 'feedbackSubmissions', selected.id), {
            status: nextStatus,
            adminResponse: responseText.trim().slice(0, 2000),
            denialReason: nextStatus === 'Denied' ? denialReason.trim().slice(0, 500) : '',
            updatedByUid: user.uid,
            updatedByName: adminName,
            history: nextHistory,
            updatedAt: serverTimestamp(),
            resolvedAt: nextStatus === 'Solved' || nextStatus === 'Denied' ? serverTimestamp() : null,
          });

          // Notify only the submitting staff member with a generic lock-screen-safe message
          const notifRef = doc(collection(db, 'notifications'));
          const batch = writeBatch(db);
          const nowTs = serverTimestamp();
          const notifTitle = 'Feedback Update';
          const notifMessage = 'Your feedback has been updated.';
          batch.set(notifRef, {
            title: notifTitle,
            message: notifMessage,
            senderUid: user.uid,
            senderName: adminName,
            senderEmail: user.email || '',
            targetType: 'selected',
            recipientUids: [selected.uid],
            recipientCount: 1,
            type: 'feedback_update',
            feedbackId: selected.id,
            createdAt: nowTs,
          });
          batch.set(doc(db, 'notifications', notifRef.id, 'recipients', selected.uid), {
            uid: selected.uid,
            displayName: selected.userName,
            email: selected.userEmail,
            read: false,
            readAt: null,
            createdAt: nowTs,
          });
          await batch.commit();

          const workerUrl = import.meta.env.VITE_FCM_WORKER_URL as string | undefined;
          if (workerUrl) {
            const idToken = await user.getIdToken();
            void fetch(workerUrl, {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${idToken}`,
              },
              body: JSON.stringify({
                notificationId: notifRef.id,
                title: notifTitle,
                message: notifMessage,
                recipientUids: [selected.uid],
                type: 'feedback_update',
                feedbackId: selected.id,
              }),
            }).catch(() => {});
          }

          setFeedbackMsg({ type: 'success', text: 'Updated and staff member notified.' });
          setSelected({
            ...selected,
            status: nextStatus,
            adminResponse: responseText.trim(),
            denialReason: nextStatus === 'Denied' ? denialReason.trim() : '',
            history: nextHistory,
          });
        } catch (err) {
          setFeedbackMsg({
            type: 'error',
            text: err instanceof Error ? err.message : 'Failed to update submission.',
          });
          throw err;
        } finally {
          setSaving(false);
        }
      },
    });
  };

  return (
    <div className="max-w-5xl mx-auto space-y-5">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="font-display text-2xl font-bold text-[var(--lc-text)]">
          Feedback &amp; Complaints
        </h1>
        {pendingCount > 0 && (
          <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-amber-500/15 text-amber-500 border border-amber-500/30">
            {pendingCount} Pending
          </span>
        )}
      </div>

      <div className="flex flex-col md:flex-row gap-2.5">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-[var(--lc-text-subtle)] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search subject, staff name, email, or reference..."
            className="w-full h-10 pl-9 pr-3 rounded-lg border border-[var(--lc-border-strong)] bg-[var(--lc-input)] text-sm text-[var(--lc-text)]"
          />
        </div>
        <select
          value={catFilter}
          onChange={(e) => setCatFilter(e.target.value as 'All' | FeedbackCategory)}
          className="h-10 px-3 rounded-lg border border-[var(--lc-border-strong)] bg-[var(--lc-input)] text-xs font-medium text-[var(--lc-text)]"
        >
          {CATEGORIES.map((c) => (
            <option key={c} value={c}>
              Category: {c}
            </option>
          ))}
        </select>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as 'All' | FeedbackStatus)}
          className="h-10 px-3 rounded-lg border border-[var(--lc-border-strong)] bg-[var(--lc-input)] text-xs font-medium text-[var(--lc-text)]"
        >
          {STATUSES.map((s) => (
            <option key={s} value={s}>
              Status: {s}
            </option>
          ))}
        </select>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
        {/* List */}
        <div className="space-y-2">
          {filtered.length === 0 ? (
            <div className="bg-[var(--lc-surface)] border border-[var(--lc-border)] rounded-xl p-6 text-center text-sm text-[var(--lc-text-subtle)]">
              No matching feedback submissions.
            </div>
          ) : (
            filtered.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => openDetail(item)}
                className={`w-full text-left p-3.5 rounded-xl border transition-colors ${
                  selected?.id === item.id
                    ? 'bg-[var(--lc-soft-bg)] border-[var(--lc-accent)]'
                    : 'bg-[var(--lc-surface)] border-[var(--lc-border)] hover:border-[var(--lc-border-strong)]'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <span className="text-sm font-semibold text-[var(--lc-text)] break-words">
                    {item.subject}
                  </span>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-bold border shrink-0 ${statusBadgeClass(
                      item.status,
                    )}`}
                  >
                    {item.status}
                  </span>
                </div>
                <div className="text-xs text-[var(--lc-text-muted)] mt-1">
                  {item.userName} · {item.userEmail}
                </div>
                <div className="text-[11px] text-[var(--lc-text-subtle)] mt-0.5 flex flex-wrap gap-2">
                  <span className="font-mono">{item.referenceNumber}</span>
                  <span>· {item.category}</span>
                  <span>· {formatTs(item.createdAt)}</span>
                </div>
              </button>
            ))
          )}
        </div>

        {/* Detail & Response Panel */}
        {selected && (
          <form
            onSubmit={(e) => void handleSaveUpdate(e)}
            className="bg-[var(--lc-surface)] border border-[var(--lc-border-strong)] rounded-2xl p-5 space-y-4"
          >
            <div>
              <div className="text-xs font-mono text-[var(--lc-text-subtle)]">
                {selected.referenceNumber} · {selected.category}
              </div>
              <h2 className="font-display text-lg font-bold text-[var(--lc-text)] mt-0.5">
                {selected.subject}
              </h2>
              <div className="text-xs text-[var(--lc-text-muted)] mt-0.5">
                {selected.userName} ({selected.userEmail}) · {formatTs(selected.createdAt)}
              </div>
            </div>

            <div className="p-3 rounded-xl bg-[var(--lc-surface-alt)] border border-[var(--lc-border)] text-xs text-[var(--lc-text)] whitespace-pre-wrap leading-relaxed">
              {selected.description}
            </div>

            <div>
              <label className="block text-xs font-semibold text-[var(--lc-text-muted)] mb-1">
                Status
              </label>
              <select
                value={nextStatus}
                onChange={(e) => setNextStatus(e.target.value as FeedbackStatus)}
                className="w-full h-10 px-3 rounded-lg border border-[var(--lc-border-strong)] bg-[var(--lc-input)] text-sm text-[var(--lc-text)]"
              >
                {(['Pending', 'In Progress', 'Solved', 'Denied'] as const).map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>

            {nextStatus === 'Denied' && (
              <div>
                <label className="block text-xs font-semibold text-[var(--lc-danger-text)] mb-1">
                  Denial Reason (Required)
                </label>
                <input
                  type="text"
                  maxLength={500}
                  value={denialReason}
                  onChange={(e) => setDenialReason(e.target.value)}
                  placeholder="Provide reason for denying..."
                  className="w-full h-10 px-3 rounded-lg border border-rose-500/50 bg-[var(--lc-input)] text-sm text-[var(--lc-text)]"
                />
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-[var(--lc-text-muted)] mb-1">
                Admin Response
              </label>
              <textarea
                rows={3}
                maxLength={2000}
                value={responseText}
                onChange={(e) => setResponseText(e.target.value)}
                placeholder="Write a response to the staff member..."
                className="w-full p-3 rounded-lg border border-[var(--lc-border-strong)] bg-[var(--lc-input)] text-sm text-[var(--lc-text)]"
              />
            </div>

            {feedbackMsg && (
              <p
                className={`text-xs font-medium ${
                  feedbackMsg.type === 'success' ? 'text-emerald-500' : 'text-[var(--lc-danger-text)]'
                }`}
              >
                {feedbackMsg.text}
              </p>
            )}

            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-semibold text-white bg-[var(--lc-accent)] hover:bg-[var(--lc-accent-hover)] disabled:opacity-50"
            >
              <Check className="w-4 h-4" />
              <span>{saving ? 'Saving...' : 'Save & Notify Staff'}</span>
            </button>

            {selected.history.length > 0 && (
              <div className="pt-2 border-t border-[var(--lc-border)] space-y-1">
                <div className="text-xs font-semibold text-[var(--lc-text-muted)] flex items-center gap-1">
                  <Clock className="w-3.5 h-3.5" />
                  <span>History</span>
                </div>
                <div className="space-y-1 pl-2 border-l-2 border-[var(--lc-border-strong)]">
                  {selected.history.map((h, i) => (
                    <div key={i} className="text-[11px] text-[var(--lc-text-muted)]">
                      <span className="font-semibold text-[var(--lc-text)]">{h.status}</span> — {h.note} ({h.updatedByName}, {formatTs(h.updatedAtMs)})
                    </div>
                  ))}
                </div>
              </div>
            )}
          </form>
        )}
      </div>
    </div>
  );
}
