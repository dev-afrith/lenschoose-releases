import {
  collection,
  doc,
  getDocs,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  CheckCircle2,
  ChevronDown,
  Clock,
  Lock,
  Send,
  Trash2,
  WifiOff,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { useConfirm } from '../context/ConfirmationContext';
import { db } from '../lib/firebase';
import type {
  FeedbackCategory,
  FeedbackStatus,
  FeedbackSubmission,
} from '../types/lenschoose';

const CATEGORIES: FeedbackCategory[] = [
  'App Issue',
  'Clinic Issue',
  'Workplace Complaint',
  'Suggestion',
  'Other',
];

interface DraftFeedback {
  id: string;
  referenceNumber: string;
  category: FeedbackCategory;
  subject: string;
  description: string;
  queuedOffline: boolean;
  savedAtMs: number;
}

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

function generateRef(): string {
  const rand = Math.random().toString(36).slice(2, 7).toUpperCase();
  return `LC-FB-${rand}`;
}

interface HelpImprovePageProps {
  initialFeedbackId?: string | null;
  onClearInitialFeedback?: () => void;
}

export function HelpImprovePage({
  initialFeedbackId,
  onClearInitialFeedback,
}: HelpImprovePageProps = {}) {
  const { user, isOnline } = useAuth();
  const { confirm, confirmAsync } = useConfirm();
  const [category, setCategory] = useState<FeedbackCategory>('App Issue');
  const [subject, setSubject] = useState('');
  const [description, setDescription] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [formFeedback, setFormFeedback] = useState<{ type: 'success' | 'error' | 'offline'; text: string } | null>(null);
  const [submissions, setSubmissions] = useState<FeedbackSubmission[]>([]);
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const [queuedDraft, setQueuedDraft] = useState<DraftFeedback | null>(null);

  const draftKey = user ? `lenschoose_feedback_draft_${user.uid}` : '';
  const outboxKey = user ? `lenschoose_feedback_outbox_${user.uid}` : '';

  useEffect(() => {
    if (!initialFeedbackId || submissions.length === 0) return;
    const match = submissions.find((s) => s.id === initialFeedbackId && s.uid === user?.uid);
    if (!match) return;
    setExpandedIds((prev) => ({ ...prev, [match.id]: true }));
    window.requestAnimationFrame(() => {
      document.getElementById(`staff-feedback-${match.id}`)?.scrollIntoView({
        behavior: 'smooth',
        block: 'center',
      });
    });
    onClearInitialFeedback?.();
  }, [initialFeedbackId, submissions, user?.uid, onClearInitialFeedback]);

  // Load local draft & queued offline submission
  useEffect(() => {
    if (!user) return;
    try {
      const rawDraft = window.localStorage.getItem(draftKey);
      if (rawDraft) {
        const parsed = JSON.parse(rawDraft) as Partial<DraftFeedback>;
        if (parsed.category && CATEGORIES.includes(parsed.category)) setCategory(parsed.category);
        if (typeof parsed.subject === 'string') setSubject(parsed.subject);
        if (typeof parsed.description === 'string') setDescription(parsed.description);
      }
      const rawOutbox = window.localStorage.getItem(outboxKey);
      if (rawOutbox) {
        setQueuedDraft(JSON.parse(rawOutbox) as DraftFeedback);
      }
    } catch {
      // Ignore storage read errors
    }
  }, [user, draftKey, outboxKey]);

  // Persist form draft locally
  useEffect(() => {
    if (!user || !draftKey) return;
    try {
      if (!subject && !description) {
        window.localStorage.removeItem(draftKey);
      } else {
        window.localStorage.setItem(
          draftKey,
          JSON.stringify({ category, subject, description, savedAtMs: Date.now() }),
        );
      }
    } catch {
      // Ignore storage write errors
    }
  }, [user, draftKey, category, subject, description]);

  // Subscribe to own feedback submissions
  useEffect(() => {
    if (!user) return;
    const q = query(collection(db, 'feedbackSubmissions'), where('uid', '==', user.uid));
    const unsub = onSnapshot(q, (snap) => {
      const list: FeedbackSubmission[] = snap.docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          referenceNumber: String(data.referenceNumber ?? d.id),
          uid: String(data.uid ?? ''),
          userName: String(data.userName ?? ''),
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
      setSubmissions(list);
    });
    return () => unsub();
  }, [user]);

  const submitToFirestore = async (draft: DraftFeedback) => {
    if (!user) return;
    const safeName = (user.displayName || user.email?.split('@')[0] || 'Staff').slice(0, 120);
    const safeEmail = (user.email || '').slice(0, 200);
    const nowMs = Date.now();

    await setDoc(doc(db, 'feedbackSubmissions', draft.id), {
      referenceNumber: draft.referenceNumber,
      uid: user.uid,
      userName: safeName,
      userEmail: safeEmail,
      category: draft.category,
      subject: draft.subject.trim().slice(0, 150),
      description: draft.description.trim().slice(0, 2000),
      status: 'Pending',
      adminResponse: '',
      history: [
        {
          status: 'Pending',
          note: 'Submitted by staff',
          updatedByUid: user.uid,
          updatedByName: safeName,
          updatedAtMs: nowMs,
        },
      ],
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      resolvedAt: null,
    });

    // Notify admins in-app with preview + trigger secure Worker push (/feedback-notify)
    try {
      const adminsSnap = await getDocs(collection(db, 'admins'));
      const adminTargets = adminsSnap.docs
        .map((a) => ({
          uid: a.id,
          email: String(a.data().email ?? ''),
        }))
        .filter((a) => a.uid && a.uid !== user.uid);

      let createdNotifId = '';
      if (adminTargets.length > 0) {
        const notifRef = doc(collection(db, 'notifications'));
        createdNotifId = notifRef.id;
        const batch = writeBatch(db);
        const nowTs = serverTimestamp();
        const previewDesc = draft.description.trim().slice(0, 220);
        const msgBody = `${draft.subject.trim()}\n\n${previewDesc}${draft.description.trim().length > 220 ? '…' : ''}`;
        batch.set(notifRef, {
          title: 'New Staff Feedback',
          message: msgBody.slice(0, 2000),
          senderUid: user.uid,
          senderName: safeName,
          senderEmail: safeEmail,
          targetType: 'selected',
          recipientUids: adminTargets.map((a) => a.uid),
          recipientCount: adminTargets.length,
          type: 'feedback',
          feedbackId: draft.id,
          createdAt: nowTs,
        });
        for (const adm of adminTargets) {
          batch.set(doc(db, 'notifications', notifRef.id, 'recipients', adm.uid), {
            uid: adm.uid,
            displayName: 'Administrator',
            email: adm.email || 'admin@lenschoose.app',
            read: false,
            readAt: null,
            createdAt: nowTs,
          });
        }
        await batch.commit();
      }

      const workerUrl = import.meta.env.VITE_FCM_WORKER_URL as string | undefined;
      if (workerUrl) {
        const idToken = await user.getIdToken();
        void fetch(`${workerUrl.replace(/\/+$/, '')}/feedback-notify`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${idToken}`,
          },
          body: JSON.stringify({
            feedbackId: draft.id,
            notificationId: createdNotifId || undefined,
          }),
        }).catch(() => {});
      }
    } catch {
      // Non-blocking: feedback itself is already saved
    }
  };

  // Auto-flush queued offline submission when connectivity returns
  useEffect(() => {
    if (!isOnline || !queuedDraft || !user) return;
    let cancelled = false;
    void (async () => {
      try {
        await submitToFirestore(queuedDraft);
        if (!cancelled) {
          window.localStorage.removeItem(outboxKey);
          setQueuedDraft(null);
          setFormFeedback({
            type: 'success',
            text: `Queued draft (${queuedDraft.referenceNumber}) submitted.`,
          });
        }
      } catch {
        // Keep queued for next retry
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [isOnline, queuedDraft, user, outboxKey]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || submitting) return;
    setFormFeedback(null);

    if (!subject.trim()) {
      setFormFeedback({ type: 'error', text: 'Subject is required.' });
      return;
    }
    if (!description.trim()) {
      setFormFeedback({ type: 'error', text: 'Description is required.' });
      return;
    }

    const draft: DraftFeedback = {
      id: `fb_${user.uid.slice(0, 8)}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      referenceNumber: generateRef(),
      category,
      subject: subject.trim(),
      description: description.trim(),
      queuedOffline: !isOnline,
      savedAtMs: Date.now(),
    };

    await confirmAsync({
      title: isOnline ? 'Submit Feedback?' : 'Save Feedback Draft Offline?',
      message: isOnline
        ? 'Are you sure you want to submit this feedback to Krishna Eye Care administrators?'
        : 'You are currently offline. Save this feedback as a queued draft for automatic sync when online?',
      details: [
        { label: 'Category', value: category },
        { label: 'Subject', value: subject.trim() },
      ],
      confirmLabel: isOnline ? 'Submit' : 'Save Draft',
      variant: 'default',
      icon: 'send',
      onConfirm: async () => {
        if (!isOnline) {
          window.localStorage.setItem(outboxKey, JSON.stringify(draft));
          window.localStorage.removeItem(draftKey);
          setQueuedDraft(draft);
          setSubject('');
          setDescription('');
          setFormFeedback({
            type: 'offline',
            text: `Saved offline (${draft.referenceNumber}). Will submit automatically when connected.`,
          });
          return;
        }

        setSubmitting(true);
        try {
          await submitToFirestore(draft);
          window.localStorage.removeItem(draftKey);
          setSubject('');
          setDescription('');
          setFormFeedback({
            type: 'success',
            text: `Submitted (${draft.referenceNumber}).`,
          });
        } catch (err) {
          setFormFeedback({
            type: 'error',
            text: err instanceof Error ? err.message : 'Submission failed.',
          });
          throw err;
        } finally {
          setSubmitting(false);
        }
      },
    });
  };

  const handleDiscardDraft = async () => {
    if (!subject.trim() && !description.trim()) return;
    const confirmed = await confirm({
      title: 'Discard Draft?',
      message: 'Are you sure you want to clear your unsent feedback draft?',
      confirmLabel: 'Discard',
      variant: 'danger',
      icon: 'delete',
    });
    if (!confirmed) return;
    window.localStorage.removeItem(draftKey);
    setSubject('');
    setDescription('');
    setFormFeedback(null);
  };

  const sortedCount = useMemo(() => submissions.length, [submissions]);

  return (
    <div className="max-w-3xl mx-auto space-y-6">
      <h1 className="font-display text-2xl font-bold text-[var(--lc-text)]">
        Help Us Improve
      </h1>

      {/* Submission Form */}
      <form
        onSubmit={(e) => void handleSubmit(e)}
        className="bg-[var(--lc-surface)] border border-[var(--lc-border)] rounded-2xl p-5 space-y-4 shadow-xs"
      >
        <div className="flex items-start gap-2.5 p-3 rounded-xl bg-[var(--lc-soft-bg)] border border-[var(--lc-border)] text-xs text-[var(--lc-soft-text)]">
          <Lock className="w-4 h-4 shrink-0 mt-0.5" />
          <div>
            <p className="font-semibold">Only you and authorized administrators can view your submission.</p>
            <p className="opacity-85 mt-0.5">
              Submitted as {user?.displayName || 'Staff'} ({user?.email}). Do not include patient names or medical records.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-semibold text-[var(--lc-text-muted)] mb-1">
              Category
            </label>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value as FeedbackCategory)}
              className="w-full h-10 px-3 rounded-lg border border-[var(--lc-border-strong)] bg-[var(--lc-input)] text-sm text-[var(--lc-text)] focus:outline-none focus:ring-2 focus:ring-[var(--lc-accent)]"
            >
              {CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-[var(--lc-text-muted)] mb-1">
              Subject
            </label>
            <input
              type="text"
              maxLength={150}
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              placeholder="Brief summary"
              className="w-full h-10 px-3 rounded-lg border border-[var(--lc-border-strong)] bg-[var(--lc-input)] text-sm text-[var(--lc-text)] focus:outline-none focus:ring-2 focus:ring-[var(--lc-accent)]"
            />
          </div>
        </div>

        <div>
          <label className="block text-xs font-semibold text-[var(--lc-text-muted)] mb-1">
            Description
          </label>
          <textarea
            rows={4}
            maxLength={2000}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Describe the issue, complaint, or suggestion..."
            className="w-full p-3 rounded-lg border border-[var(--lc-border-strong)] bg-[var(--lc-input)] text-sm text-[var(--lc-text)] focus:outline-none focus:ring-2 focus:ring-[var(--lc-accent)]"
          />
        </div>

        {formFeedback && (
          <div
            className={`p-3 rounded-xl text-xs font-medium flex items-center gap-2 ${
              formFeedback.type === 'success'
                ? 'bg-emerald-500/15 text-emerald-500 border border-emerald-500/30'
                : formFeedback.type === 'offline'
                  ? 'bg-[var(--lc-warn-bg)] text-[var(--lc-warn-text)] border border-[var(--lc-warn-border)]'
                  : 'bg-[var(--lc-danger-bg)] text-[var(--lc-danger-text)] border border-[var(--lc-danger-border)]'
            }`}
          >
            {formFeedback.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <WifiOff className="w-4 h-4 shrink-0" />
            )}
            <span>{formFeedback.text}</span>
          </div>
        )}

        <div className="flex flex-wrap justify-end gap-2.5">
          {(subject.trim() || description.trim()) && (
            <button
              type="button"
              disabled={submitting}
              onClick={() => void handleDiscardDraft()}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl text-sm font-semibold text-rose-500 bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/30 disabled:opacity-50"
            >
              <Trash2 className="w-4 h-4" />
              <span>Discard Draft</span>
            </button>
          )}
          <button
            type="submit"
            disabled={submitting}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-semibold text-white bg-[var(--lc-accent)] hover:bg-[var(--lc-accent-hover)] disabled:opacity-50"
          >
            <Send className="w-4 h-4" />
            <span>{submitting ? 'Submitting...' : isOnline ? 'Submit' : 'Save Draft Offline'}</span>
          </button>
        </div>
      </form>

      {/* Queued Offline Draft */}
      {queuedDraft && (
        <div className="bg-[var(--lc-warn-bg)] border border-[var(--lc-warn-border)] rounded-xl p-3.5 text-xs text-[var(--lc-warn-text)] flex items-center justify-between gap-3">
          <div>
            <span className="font-bold">Queued Offline Draft:</span> {queuedDraft.subject} ({queuedDraft.referenceNumber})
          </div>
          <span className="font-semibold shrink-0">Pending Sync</span>
        </div>
      )}

      {/* My Submissions */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-lg font-bold text-[var(--lc-text)]">
            My Submissions ({sortedCount})
          </h2>
        </div>

        {submissions.length === 0 ? (
          <div className="bg-[var(--lc-surface)] border border-[var(--lc-border)] rounded-xl p-6 text-center text-sm text-[var(--lc-text-subtle)]">
            No submissions yet.
          </div>
        ) : (
          <div className="space-y-2">
            {submissions.map((item) => {
              const open = Boolean(expandedIds[item.id]);
              return (
                <div
                  key={item.id}
                  id={`staff-feedback-${item.id}`}
                  className="bg-[var(--lc-surface)] border border-[var(--lc-border)] rounded-xl overflow-hidden"
                >
                  <button
                    type="button"
                    onClick={() => setExpandedIds((p) => ({ ...p, [item.id]: !p[item.id] }))}
                    className="w-full px-4 py-3 flex items-center justify-between gap-3 text-left hover:bg-[var(--lc-hover)]"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-semibold text-[var(--lc-text)] break-words">
                          {item.subject}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${statusBadgeClass(
                            item.status,
                          )}`}
                        >
                          {item.status}
                        </span>
                      </div>
                      <div className="text-[11px] text-[var(--lc-text-subtle)] mt-0.5 flex flex-wrap gap-2">
                        <span className="font-mono">{item.referenceNumber}</span>
                        <span>· {item.category}</span>
                        <span>· {formatTs(item.createdAt)}</span>
                      </div>
                    </div>
                    <ChevronDown
                      className={`w-4 h-4 text-[var(--lc-text-muted)] shrink-0 transition-transform ${
                        open ? 'rotate-180' : ''
                      }`}
                    />
                  </button>

                  {open && (
                    <div className="px-4 pb-4 pt-3 border-t border-[var(--lc-border)] bg-[var(--lc-surface-alt)]/50 space-y-3 text-xs">
                      <p className="text-[var(--lc-text)] whitespace-pre-wrap leading-relaxed">
                        {item.description}
                      </p>

                      {item.adminResponse && (
                        <div className="p-3 rounded-lg bg-[var(--lc-soft-bg)] border border-[var(--lc-border)] space-y-1">
                          <div className="font-semibold text-[var(--lc-soft-text)]">
                            Administrator Response
                          </div>
                          <p className="text-[var(--lc-text)] whitespace-pre-wrap">{item.adminResponse}</p>
                        </div>
                      )}

                      {item.status === 'Denied' && item.denialReason && (
                        <div className="p-3 rounded-lg bg-[var(--lc-danger-bg)] border border-[var(--lc-danger-border)] text-[var(--lc-danger-text)]">
                          <span className="font-semibold">Denial Reason:</span> {item.denialReason}
                        </div>
                      )}

                      {item.history.length > 0 && (
                        <div className="space-y-1">
                          <div className="font-semibold text-[var(--lc-text-muted)] flex items-center gap-1">
                            <Clock className="w-3.5 h-3.5" />
                            <span>Status History</span>
                          </div>
                          <div className="space-y-1 pl-2 border-l-2 border-[var(--lc-border-strong)]">
                            {item.history.map((h, i) => (
                              <div key={i} className="text-[11px] text-[var(--lc-text-muted)]">
                                <span className="font-semibold text-[var(--lc-text)]">{h.status}</span> —{' '}
                                {h.note} ({h.updatedByName}, {formatTs(h.updatedAtMs)})
                              </div>
                            ))}
                          </div>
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
  );
}
