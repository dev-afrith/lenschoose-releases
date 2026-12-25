import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

export const TUTORIAL_VERSION = 'v1.1.7';
export const WHATS_NEW_VERSION = 'v1.1.10';

export type TutorialMode = 'getting-started' | 'whats-new' | 'all';

export function getTutorialDoneKey(uid: string): string {
  return `lenschoose_tutorial_done_${TUTORIAL_VERSION}_${uid}`;
}

export function getTutorialCardKey(uid: string): string {
  return `lenschoose_tutorial_card_${TUTORIAL_VERSION}_${uid}`;
}

export function getWhatsNewDoneKey(uid: string): string {
  return `lenschoose_whatsnew_done_${WHATS_NEW_VERSION}_${uid}`;
}

export function getWhatsNewCardKey(uid: string): string {
  return `lenschoose_whatsnew_card_${WHATS_NEW_VERSION}_${uid}`;
}

export function isTutorialCompleted(uid: string): boolean {
  try {
    return window.localStorage.getItem(getTutorialDoneKey(uid)) === '1';
  } catch {
    return false;
  }
}

export function isWhatsNewCompleted(uid: string): boolean {
  try {
    return window.localStorage.getItem(getWhatsNewDoneKey(uid)) === '1';
  } catch {
    return false;
  }
}

interface TutorialCard {
  id: string;
  sectionBadge?: string;
  title: string;
  image: string;
  description: string;
  adminOnly?: boolean;
}

const GETTING_STARTED_CARDS: TutorialCard[] = [
  {
    id: 'welcome',
    sectionBadge: 'Getting Started',
    title: 'Welcome to LensChoose',
    image: '/tutorial/card-1-home.png',
    description:
      'Tablet-first interface with fixed top/bottom navigation, Light Clinical theme, and instant lens cost calculation.',
  },
  {
    id: 'refresh-offline',
    sectionBadge: 'Getting Started',
    title: 'Refresh & Offline Mode',
    image: '/tutorial/card-2-refresh.png',
    description:
      'Tap Refresh anytime to sync live prices and data. Previously synced brands, coating variations, and benefit images remain available offline.',
  },
  {
    id: 'calc-sheet',
    sectionBadge: 'Getting Started',
    title: 'Adaptive Calculation Sheet',
    image: '/tutorial/card-3-calc.png',
    description:
      'Compare up to 3 brands side-by-side without horizontal scrolling, or add up to 10 brands in stacked groups with live Final Specs Amounts.',
  },
  {
    id: 'notifications',
    sectionBadge: 'Getting Started',
    title: 'Notifications',
    image: '/tutorial/card-4-notifications.png',
    description:
      'Tap the notification bell to read clinic alerts and announcements. Administrators can send targeted alerts and track read receipts.',
  },
  {
    id: 'settings-theme',
    sectionBadge: 'Getting Started',
    title: 'Settings & Theme',
    image: '/tutorial/card-5-settings.png',
    description:
      'Grouped Settings for Appearance & Theme, Application Zoom (80%–150%), notification alerts, updates, and privacy.',
  },
  {
    id: 'pinch-zoom',
    sectionBadge: 'Getting Started',
    title: 'App-Wide Pinch-to-Zoom',
    image: '/tutorial/card-6-zoom.png',
    description:
      'Use two fingers anywhere in LensChoose to zoom in or out, pan around magnified content, and tap Reset Zoom to return to normal size.',
  },
  {
    id: 'help-improve',
    sectionBadge: 'Getting Started',
    title: 'Help Us Improve',
    image: '/tutorial/card-7-feedback.png',
    description:
      'Submit private identified feedback, clinic issues, or complaints, track status updates, and read administrator responses.',
  },
  {
    id: 'admin',
    sectionBadge: 'Getting Started',
    title: 'Administration',
    image: '/tutorial/card-8-admin.png',
    description:
      'Expandable Brand Management with inline Edit/Delete, Manage Priority ordering, Staff Management, and Feedback & Complaints.',
    adminOnly: true,
  },
];

const WHATS_NEW_CARDS: TutorialCard[] = [
  {
    id: 'wn-nav',
    sectionBadge: `What's New · ${WHATS_NEW_VERSION}`,
    title: 'Smooth Horizontal Menu Swipe',
    image: '/tutorial/v119-card-1-nav.png',
    description:
      'Swipe left or right across the main content area to switch between Calculate, Coating, Design, and Settings while preserving inputs and scroll.',
  },
  {
    id: 'wn-coatings',
    sectionBadge: `What's New · ${WHATS_NEW_VERSION}`,
    title: 'Coating Selection & Manual Control',
    image: '/tutorial/v119-card-3-coatings.png',
    description:
      'Select administrator-configured variations with automatic brand-specific pricing, or manual entry only when enabled for unconfigured categories.',
  },
  {
    id: 'wn-notif',
    sectionBadge: `What's New · ${WHATS_NEW_VERSION}`,
    title: 'Direct Feedback Notification Links',
    image: '/tutorial/v119-card-6-notifications.png',
    description:
      'Tapping feedback or update notifications opens the exact feedback record directly for both staff and administrators.',
  },
  {
    id: 'wn-offline',
    sectionBadge: `What's New · ${WHATS_NEW_VERSION}`,
    title: 'Reliable Startup & Offline Sync',
    image: '/tutorial/v119-card-5-offline.png',
    description:
      'Automatic coating cache recovery, authoritative server sync, and improved Android WebView startup reliability.',
  },
  {
    id: 'wn-admin-coatings',
    sectionBadge: `What's New · ${WHATS_NEW_VERSION}`,
    title: 'Coating Management 2.0 (Admin)',
    image: '/tutorial/v119-card-8-admin-coatings.png',
    description:
      'Default & Custom category sections, vertical drag-to-reorder, brand-specific price overrides, and per-category manual price entry toggles.',
    adminOnly: true,
  },
  {
    id: 'wn-admin-feedback',
    sectionBadge: `What's New · ${WHATS_NEW_VERSION}`,
    title: 'Settings & Priority Management (Admin)',
    image: '/tutorial/card-8-admin.png',
    description:
      'Grouped Brand & Coating Management settings, drag-to-reorder Lens Priority, and direct feedback handling.',
    adminOnly: true,
  },
];

interface TutorialOverlayProps {
  open: boolean;
  uid: string;
  isAdmin: boolean;
  mode?: TutorialMode;
  isManualReplay: boolean;
  onComplete: () => void;
  onCloseManual: () => void;
}

export function TutorialOverlay({
  open,
  uid,
  isAdmin,
  mode = 'getting-started',
  isManualReplay,
  onComplete,
  onCloseManual,
}: TutorialOverlayProps) {
  const rawList =
    mode === 'whats-new'
      ? WHATS_NEW_CARDS
      : mode === 'all'
        ? [...WHATS_NEW_CARDS, ...GETTING_STARTED_CARDS]
        : GETTING_STARTED_CARDS;
  const cards = isAdmin ? rawList : rawList.filter((c) => !c.adminOnly);

  const cardStorageKey =
    mode === 'whats-new' ? getWhatsNewCardKey(uid) : getTutorialCardKey(uid);

  const [index, setIndex] = useState<number>(() => {
    if (isManualReplay) return 0;
    try {
      const saved = Number(window.localStorage.getItem(cardStorageKey));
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
      window.localStorage.setItem(cardStorageKey, String(index));
    } catch {
      // Ignore storage errors
    }
  }, [open, isManualReplay, cardStorageKey, index]);

  useEffect(() => {
    if (open && isManualReplay) {
      setIndex(0);
    }
  }, [open, isManualReplay, mode]);

  if (!open || cards.length === 0) return null;

  const current = cards[Math.min(index, cards.length - 1)];
  const isFirst = index === 0;
  const isLast = index === cards.length - 1;

  const markDoneAndFinish = () => {
    if (!isManualReplay) {
      try {
        if (mode === 'whats-new') {
          window.localStorage.setItem(getWhatsNewDoneKey(uid), '1');
          window.localStorage.removeItem(getWhatsNewCardKey(uid));
        } else {
          window.localStorage.setItem(getTutorialDoneKey(uid), '1');
          window.localStorage.removeItem(getTutorialCardKey(uid));
        }
      } catch {
        // Ignore storage errors
      }
      onComplete();
    } else {
      onCloseManual();
    }
  };

  const handleNextOrProceed = () => {
    if (!isLast) {
      setIndex((i) => Math.min(cards.length - 1, i + 1));
      return;
    }
    markDoneAndFinish();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={mode === 'whats-new' ? "What's New in LensChoose" : 'LensChoose App Tutorial'}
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
              {current.sectionBadge ? `${current.sectionBadge} · ` : ''}Card {index + 1} of {cards.length}
            </div>
            <h2 className="font-display text-base sm:text-lg font-bold text-[var(--lc-text)] truncate">
              {current.title}
            </h2>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {!isLast && (
              <button
                type="button"
                onClick={markDoneAndFinish}
                className="px-2.5 py-1.5 rounded-lg text-xs font-semibold text-[var(--lc-text-muted)] hover:bg-[var(--lc-hover)]"
              >
                Skip
              </button>
            )}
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
          <div className="flex items-center justify-center gap-1.5 flex-wrap">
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
              <span>{isLast ? 'Proceed to LensChoose' : 'Next'}</span>
              {!isLast && <ChevronRight className="w-4 h-4" />}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
