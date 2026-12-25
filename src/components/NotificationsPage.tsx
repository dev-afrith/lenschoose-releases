import { ArrowLeft, Bell, Check, CheckCheck, Clock, ExternalLink, MailOpen, Trash2 } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { useNotifications, type UserNotificationItem } from '../context/NotificationContext';

function formatNotifDate(timestamp: unknown): string {
  if (!timestamp) return 'Just now';
  try {
    if (typeof timestamp === 'object' && timestamp !== null && 'seconds' in timestamp) {
      return new Date((timestamp as { seconds: number }).seconds * 1000).toLocaleString('en-IN', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      });
    }
    if (timestamp instanceof Date) {
      return timestamp.toLocaleString('en-IN', {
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

interface NotificationsPageProps {
  onOpenFeedback?: (feedbackId: string, isIncomingStaffFeedback: boolean) => void;
  onBack?: () => void;
  registerBackHandler?: (handler: (() => Promise<boolean>) | null) => void;
}

export function NotificationsPage({
  onOpenFeedback,
  onBack,
  registerBackHandler,
}: NotificationsPageProps = {}) {
  const { user, isActualAdmin, effectiveRole } = useAuth();
  const {
    notifications,
    unreadCount,
    loading,
    selectedNotificationId,
    setSelectedNotificationId,
    markAsRead,
    markAllAsRead,
  } = useNotifications();
  const [filter, setFilter] = useState<'all' | 'unread'>('all');
  const [markingAll, setMarkingAll] = useState(false);
  const [dismissedIds, setDismissedIds] = useState<string[]>(() => {
    if (!user) return [];
    try {
      const raw = window.localStorage.getItem(`lenschoose_dismissed_notifs_${user.uid}`);
      return raw ? (JSON.parse(raw) as string[]) : [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    if (!registerBackHandler) return;
    registerBackHandler(async () => {
      if (selectedNotificationId) {
        setSelectedNotificationId(null);
        return true;
      }
      return false;
    });
    return () => registerBackHandler(null);
  });

  const dismissLocally = (id: string) => {
    setDismissedIds((prev) => {
      const next = prev.includes(id) ? prev : [...prev, id];
      if (user) {
        try {
          window.localStorage.setItem(`lenschoose_dismissed_notifs_${user.uid}`, JSON.stringify(next));
        } catch {
          // Ignore storage errors
        }
      }
      return next;
    });
    if (selectedNotificationId === id) {
      setSelectedNotificationId(null);
    }
  };

  const selectedNotification = useMemo(
    () => notifications.find((n) => n.id === selectedNotificationId) ?? null,
    [notifications, selectedNotificationId],
  );

  // Record read receipt when opening a notification's complete detail view
  useEffect(() => {
    if (selectedNotification && !selectedNotification.read) {
      void markAsRead(selectedNotification.id);
    }
  }, [selectedNotification, markAsRead]);

  const visibleNotifications = useMemo(
    () => notifications.filter((n) => !dismissedIds.includes(n.id)),
    [notifications, dismissedIds],
  );

  const filtered = useMemo(
    () => (filter === 'unread' ? visibleNotifications.filter((n) => !n.read) : visibleNotifications),
    [visibleNotifications, filter],
  );

  const handleOpenDetail = (item: UserNotificationItem) => {
    setSelectedNotificationId(item.id);
    if (!item.read) {
      void markAsRead(item.id);
    }
  };

  const handleMarkAll = async () => {
    if (markingAll || unreadCount === 0) return;
    setMarkingAll(true);
    try {
      await markAllAsRead();
    } finally {
      setMarkingAll(false);
    }
  };

  if (selectedNotification) {
    return (
      <div className="max-w-3xl mx-auto space-y-6">
        <button
          type="button"
          onClick={() => setSelectedNotificationId(null)}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold text-[var(--lc-text)] bg-[var(--lc-surface)] hover:bg-[var(--lc-hover)] border border-[var(--lc-border-strong)] transition-colors"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          Back to Notifications
        </button>

        <article className="bg-[var(--lc-surface)] border border-[var(--lc-border-strong)] rounded-2xl p-6 sm:p-8 shadow-md space-y-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1">
              <h1 className="font-display text-xl sm:text-2xl font-bold text-[var(--lc-text)]">
                {selectedNotification.title}
              </h1>
              <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--lc-text-muted)]">
                <span>From {selectedNotification.senderName}</span>
                <span>·</span>
                <span className="inline-flex items-center gap-1">
                  <Clock className="w-3.5 h-3.5" />
                  {formatNotifDate(selectedNotification.createdAt)}
                </span>
              </div>
            </div>

            <span
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold border ${
                selectedNotification.read
                  ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30'
                  : 'bg-[var(--lc-soft-bg)] text-[var(--lc-soft-text)] border-[var(--lc-accent)]/40'
              }`}
            >
              {selectedNotification.read ? (
                <>
                  <Check className="w-3 h-3" />
                  Read
                </>
              ) : (
                'Unread'
              )}
            </span>
          </div>

          <div className="p-4 sm:p-5 rounded-xl bg-[var(--lc-surface-alt)] border border-[var(--lc-border)] text-sm text-[var(--lc-text)] whitespace-pre-line leading-relaxed">
            {selectedNotification.message}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            {selectedNotification.feedbackId && onOpenFeedback ? (
              <button
                type="button"
                onClick={() => {
                  const isStaffFeedback =
                    selectedNotification.type === 'feedback' &&
                    isActualAdmin &&
                    effectiveRole === 'admin';
                  onOpenFeedback(selectedNotification.feedbackId!, isStaffFeedback);
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold text-white bg-[var(--lc-accent)] hover:bg-[var(--lc-accent-hover)]"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                View Feedback
              </button>
            ) : (
              <span />
            )}

            <button
              type="button"
              onClick={() => dismissLocally(selectedNotification.id)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold text-[var(--lc-text-muted)] hover:text-rose-500 bg-[var(--lc-surface-alt)] border border-[var(--lc-border)]"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Dismiss
            </button>
          </div>
        </article>
      </div>
    );
  }

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[var(--lc-border-strong)] bg-[var(--lc-surface)] hover:bg-[var(--lc-hover)] text-xs font-semibold text-[var(--lc-text)] shrink-0 mt-0.5"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Back</span>
            </button>
          )}
          <div>
            <div className="flex items-center gap-2.5">
              <Bell className="w-5 h-5 text-[var(--lc-accent-text)]" />
              <h1 className="font-display text-2xl sm:text-3xl font-bold text-[var(--lc-text)] tracking-tight">
                Notifications
              </h1>
              {unreadCount > 0 && (
                <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-red-600 text-white">
                  {unreadCount} Unread
                </span>
              )}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-xl border border-[var(--lc-border)] bg-[var(--lc-surface)] p-1">
            {(['all', 'unread'] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setFilter(tab)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                  filter === tab
                    ? 'bg-[var(--lc-accent)] text-white'
                    : 'text-[var(--lc-text-muted)] hover:text-[var(--lc-text)]'
                }`}
              >
                {tab === 'all' ? 'All' : 'Unread'}
              </button>
            ))}
          </div>

          {unreadCount > 0 && (
            <button
              type="button"
              disabled={markingAll}
              onClick={() => void handleMarkAll()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold bg-[var(--lc-soft-bg)] hover:bg-[var(--lc-soft-hover)] border border-[var(--lc-border-strong)] text-[var(--lc-soft-text)] disabled:opacity-50 transition-colors"
            >
              <CheckCheck className="w-3.5 h-3.5" />
              Mark All as Read
            </button>
          )}
        </div>
      </div>

      {loading ? (
        <div className="py-12 text-center text-sm text-[var(--lc-text-muted)]">
          Loading notifications...
        </div>
      ) : filtered.length === 0 ? (
        <div className="py-14 text-center space-y-3 bg-[var(--lc-surface)] rounded-2xl border border-dashed border-[var(--lc-border)]">
          <MailOpen className="w-9 h-9 mx-auto text-[var(--lc-text-subtle)]" />
          <div className="text-sm font-semibold text-[var(--lc-text)]">
            {filter === 'unread' ? 'No unread notifications' : 'No notifications yet'}
          </div>
          <p className="text-xs text-[var(--lc-text-muted)] max-w-sm mx-auto">
            {filter === 'unread'
              ? 'You are all caught up!'
              : 'Updates sent by clinic administrators will appear here.'}
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.map((item) => (
            <div
              key={item.id}
              onClick={() => handleOpenDetail(item)}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  handleOpenDetail(item);
                }
              }}
              className={`p-4 sm:p-5 rounded-2xl border transition-all cursor-pointer flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-sm ${
                item.read
                  ? 'bg-[var(--lc-surface)] border-[var(--lc-border)] hover:border-[var(--lc-border-strong)]'
                  : 'bg-[var(--lc-soft-bg)]/55 border-[var(--lc-accent)]/60 ring-1 ring-[var(--lc-accent)]/20'
              }`}
            >
              <div className="space-y-1.5 min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  {!item.read && (
                    <span className="w-2 h-2 rounded-full bg-[var(--lc-accent)] shrink-0" />
                  )}
                  <h2 className="font-display text-sm sm:text-base font-bold text-[var(--lc-text)]">
                    {item.title}
                  </h2>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider border ${
                      item.read
                        ? 'bg-[var(--lc-surface-alt)] text-[var(--lc-text-subtle)] border-[var(--lc-border)]'
                        : 'bg-[var(--lc-accent)]/15 text-[var(--lc-accent-text)] border-[var(--lc-accent)]/30'
                    }`}
                  >
                    {item.read ? 'Read' : 'Unread'}
                  </span>
                </div>
                <p className="text-xs sm:text-sm text-[var(--lc-text-muted)] line-clamp-2 leading-relaxed">
                  {item.message}
                </p>
                <div className="text-[11px] text-[var(--lc-text-subtle)]">
                  {formatNotifDate(item.createdAt)} · From {item.senderName}
                </div>
              </div>

              {!item.read && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    void markAsRead(item.id);
                  }}
                  className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold bg-[var(--lc-surface)] hover:bg-[var(--lc-hover)] border border-[var(--lc-border-strong)] text-[var(--lc-text)] shrink-0"
                >
                  <Check className="w-3.5 h-3.5 text-emerald-400" />
                  Mark as Read
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
