import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

export const TUTORIAL_VERSION = 'v1.1.7';

export function getTutorialDoneKey(uid: string): string {
  return `lenschoose_tutorial_done_${TUTORIAL_VERSION}_${uid}`;
}

export function getTutorialCardKey(uid: string): string {
  return `lenschoose_tutorial_card_${TUTORIAL_VERSION}_${uid}`;
}

export function isTutorialCompleted(uid: string): boolean {
  try {
    return window.localStorage.getItem(getTutorialDoneKey(uid)) === '1';
  } catch {
    return false;
  }
}

interface TutorialCard {
  id: string;
  title: string;
  image: string;
  description: string;
  adminOnly?: boolean;
}

const TUTORIAL_CARDS: TutorialCard[] = [
  {
    id: 'welcome',
    title: 'Welcome to the New LensChoose',
    image: '/tutorial/card-1-home.png',
    description:
      'Redesigned tablet-first interface with quick navigation, crisp Light Clinical theme, and instant lens cost calculation.',
  },
  {
    id: 'refresh-offline',
    title: 'Refresh & Offline Mode',
    image: '/tutorial/card-2-refresh.png',
    description:
      'Tap Refresh anytime to sync live prices and data. Previously synced brands, prices, and benefit images work offline; live sync and admin actions require internet.',
  },
  {
    id: 'calc-sheet',
    title: 'Adaptive Calculation Sheet',
    image: '/tutorial/card-3-calc.png',
    description:
      'Compare up to 3 brands side-by-side without horizontal scrolling, or add up to 10 brands in stacked groups with live Final Specs Amounts.',
  },
  {
    id: 'notifications',
    title: 'Notifications',
    image: '/tutorial/card-4-notifications.png',
    description:
      'Tap the notification bell to read clinic alerts and announcements. Administrators can also send targeted alerts and track read receipts.',
  },
  {
    id: 'settings-theme',
    title: 'Settings & Theme',
    image: '/tutorial/card-5-settings.png',
    description:
      'Grouped Android-style Settings for Appearance & Theme, Application Zoom (80%–150%), notification alerts, updates, and privacy.',
  },
  {
    id: 'pinch-zoom',
    title: 'App-Wide Pinch-to-Zoom',
    image: '/tutorial/card-6-zoom.png',
    description:
      'Use two fingers anywhere in LensChoose to zoom in or out, pan around magnified content, and tap Reset Zoom to return to normal size.',
  },
  {
    id: 'help-improve',
    title: 'Help Us Improve',
    image: '/tutorial/card-7-feedback.png',
    description:
      'Submit private identified feedback, clinic issues, or complaints, track status updates, and read administrator responses.',
  },
  {
    id: 'admin',
    title: 'Administration',
    image: '/tutorial/card-8-admin.png',
    description:
      'Compact expandable Brand Management with inline Edit/Delete, Manage Priority ordering, Staff Management, and Feedback & Complaints.',
    adminOnly: true,
  },
];

interface TutorialOverlayProps {
  open: boolean;
  uid: string;
  isAdmin: boolean;
  isManualReplay: boolean;
  onComplete: () => void;
  onCloseManual: () => void;
}

export function TutorialOverlay({
  open,
  uid,
  isAdmin,
  isManualReplay,
  onComplete,
  onCloseManual,
}: TutorialOverlayProps) {
  const cards = isAdmin ? TUTORIAL_CARDS : TUTORIAL_CARDS.filter((c) => !c.adminOnly);
  const [index, setIndex] = useState<number>(() => {
    if (isManualReplay) return 0;
    try {
      const saved = Number(window.localStorage.getItem(getTutorialCardKey(uid)));
      if (Number.isInteger(saved) && saved >= 0 && saved < cards.length) {
        return saved;
      }
    } catch {
      // Ignore storage errors
    }
    return 0;
  });

  const touchStartX = useRef<number | null>(null);

  useEffect(() => {
    if (!open || isManualReplay) return;
    try {
      window.localStorage.setItem(getTutorialCardKey(uid), String(index));
    } catch {
      // Ignore storage errors
    }
  }, [open, isManualReplay, uid, index]);

  useEffect(() => {
    if (open && isManualReplay) {
      setIndex(0);
    }
  }, [open, isManualReplay]);

  if (!open) return null;

  const current = cards[Math.min(index, cards.length - 1)];
  const isFirst = index === 0;
  const isLast = index === cards.length - 1;

  const handleNextOrProceed = () => {
    if (!isLast) {
      setIndex((i) => Math.min(cards.length - 1, i + 1));
      return;
    }
    if (!isManualReplay) {
      try {
        window.localStorage.setItem(getTutorialDoneKey(uid), '1');
        window.localStorage.removeItem(getTutorialCardKey(uid));
      } catch {
        // Ignore storage errors
      }
      onComplete();
    } else {
      onCloseManual();
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="LensChoose App Tutorial"
      className="fixed inset-0 z-50 bg-slate-950/85 backdrop-blur-md flex items-center justify-center p-3 sm:p-6 overflow-y-auto"
    >
      <div
        onTouchStart={(e) => {
          if (e.touches.length === 1) {
            touchStartX.current = e.touches[0].clientX;
          }
        }}
        onTouchEnd={(e) => {
          if (touchStartX.current === null || e.changedTouches.length === 0) return;
          const deltaX = e.changedTouches[0].clientX - touchStartX.current;
          touchStartX.current = null;
          if (deltaX < -45 && !isLast) {
            setIndex((i) => Math.min(cards.length - 1, i + 1));
          } else if (deltaX > 45 && !isFirst) {
            setIndex((i) => Math.max(0, i - 1));
          }
        }}
        className="w-full max-w-3xl bg-[var(--lc-surface)] border border-[var(--lc-border-strong)] rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[92vh]"
      >
        {/* Header */}
        <div className="px-4 sm:px-6 py-3.5 border-b border-[var(--lc-border)] flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="text-[11px] font-bold uppercase tracking-wider text-[var(--lc-accent-text)]">
              Card {index + 1} of {cards.length}
            </div>
            <h2 className="font-display text-base sm:text-lg font-bold text-[var(--lc-text)] truncate">
              {current.title}
            </h2>
          </div>

          {isManualReplay && (
            <button
              type="button"
              onClick={onCloseManual}
              aria-label="Close tutorial"
              className="p-2 rounded-xl text-[var(--lc-text-muted)] hover:bg-[var(--lc-hover)]"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Annotated Screenshot */}
        <div className="flex-1 overflow-y-auto p-3 sm:p-5 space-y-3 bg-[var(--lc-canvas)]/50">
          <div className="rounded-xl overflow-hidden border border-[var(--lc-border)] bg-[var(--lc-surface)] flex items-center justify-center">
            <img
              src={current.image}
              alt={current.title}
              className="w-full max-h-[50vh] object-contain"
            />
          </div>
          <p className="text-xs sm:text-sm text-[var(--lc-text-muted)] leading-relaxed text-center max-w-xl mx-auto">
            {current.description}
          </p>
        </div>

        {/* Pagination Dots + Navigation */}
        <div className="px-4 sm:px-6 py-3.5 border-t border-[var(--lc-border)] bg-[var(--lc-surface)] flex flex-col gap-3">
          <div className="flex items-center justify-center gap-1.5">
            {cards.map((c, i) => (
              <button
                key={c.id}
                type="button"
                aria-label={`Go to card ${i + 1}`}
                onClick={() => setIndex(i)}
                className={`h-2 rounded-full transition-all ${
                  i === index
                    ? 'w-6 bg-[var(--lc-accent)]'
                    : 'w-2 bg-[var(--lc-border-strong)] hover:bg-[var(--lc-text-subtle)]'
                }`}
              />
            ))}
          </div>

          <div className="flex items-center justify-between gap-3">
            <button
              type="button"
              disabled={isFirst}
              onClick={() => setIndex((i) => Math.max(0, i - 1))}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-[var(--lc-border-strong)] bg-[var(--lc-surface-alt)] text-xs font-semibold text-[var(--lc-text)] hover:bg-[var(--lc-hover)] disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <ChevronLeft className="w-4 h-4" />
              <span>Previous</span>
            </button>

            <button
              type="button"
              onClick={handleNextOrProceed}
              className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl bg-[var(--lc-accent)] hover:bg-[var(--lc-accent-hover)] text-xs font-semibold text-white"
            >
              <span>{isLast ? 'Proceed' : 'Next'}</span>
              {!isLast && <ChevronRight className="w-4 h-4" />}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
