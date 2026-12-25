import { X } from 'lucide-react';
import { useNotifications } from '../context/NotificationContext';

interface InAppNotificationBannerProps {
  onOpenNotification: (notificationId: string) => void;
}

export function InAppNotificationBanner({ onOpenNotification }: InAppNotificationBannerProps) {
  const { activeBanner, dismissBanner } = useNotifications();

  if (!activeBanner) return null;

  return (
    <div className="fixed top-3 left-3 right-3 z-40 flex justify-center pointer-events-none">
      <div
        role="button"
        tabIndex={0}
        onClick={() => {
          const id = activeBanner.id;
          dismissBanner();
          onOpenNotification(id);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            const id = activeBanner.id;
            dismissBanner();
            onOpenNotification(id);
          }
        }}
        className="pointer-events-auto w-full max-w-lg rounded-2xl bg-[var(--lc-surface)]/95 backdrop-blur-lg border border-[var(--lc-accent)]/60 shadow-2xl p-3.5 sm:p-4 flex items-start gap-3 cursor-pointer hover:border-[var(--lc-accent)] transition-all animate-[fadeIn_0.2s_ease-out]"
      >
        <div className="bg-white rounded-lg px-1.5 py-1 border border-black/10 shadow-xs shrink-0 mt-0.5">
          <img
            src="/krishna-logo.png"
            alt="Krishna Eye Care"
            className="h-6 w-auto object-contain"
          />
        </div>

        <div className="min-w-0 flex-1 space-y-0.5">
          <div className="flex items-center gap-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--lc-accent-text)]">
              LensChoose
            </span>
            <span className="text-[10px] px-1.5 py-0.5 rounded bg-[var(--lc-soft-bg)] text-[var(--lc-soft-text)] font-semibold">
              New Notification
            </span>
          </div>
          <div className="font-display text-sm font-bold text-[var(--lc-text)] truncate">
            {activeBanner.title}
          </div>
          <p className="text-xs text-[var(--lc-text-muted)] line-clamp-2 leading-relaxed">
            {activeBanner.message}
          </p>
        </div>

        <button
          type="button"
          aria-label="Dismiss notification banner"
          onClick={(e) => {
            e.stopPropagation();
            dismissBanner();
          }}
          className="p-1.5 rounded-lg text-[var(--lc-text-muted)] hover:bg-[var(--lc-hover)] hover:text-[var(--lc-text)] shrink-0"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
}
