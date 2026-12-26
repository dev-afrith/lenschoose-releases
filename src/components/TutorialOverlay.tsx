import {
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Film,
  Image as ImageIcon,
  Maximize2,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  ShieldCheck,
  Tablet,
  Trash2,
  Users,
  Volume2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { type ReactNode, useEffect, useRef, useState } from 'react';

export const TUTORIAL_VERSION = 'v1.1.7';
export const WHATS_NEW_VERSION = 'v1.1.12';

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
  image?: string;
  renderVisual?: () => ReactNode;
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
    id: 'wn112-intro',
    sectionBadge: `What's New · ${WHATS_NEW_VERSION}`,
    title: "What's New in LensChoose",
    renderVisual: () => (
      <div className="w-full py-6 px-4 flex flex-col items-center justify-center gap-4 bg-[var(--lc-surface)]">
        <div className="bg-white rounded-xl px-4 py-2.5 border border-[var(--lc-border)] shadow-xs">
          <img
            src="/krishna-logo.png"
            alt="Krishna Eye Care"
            className="h-10 sm:h-12 w-auto object-contain"
          />
        </div>
        <div className="flex flex-wrap items-center justify-center gap-2 text-xs font-semibold text-[var(--lc-text)]">
          <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--lc-soft-bg)] border border-[var(--lc-border-strong)] text-[var(--lc-accent-text)]">
            <ImageIcon className="w-3.5 h-3.5" />
            Brand Media
          </span>
          <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--lc-soft-bg)] border border-[var(--lc-border-strong)] text-[var(--lc-accent-text)]">
            <ZoomIn className="w-3.5 h-3.5" />
            Smooth Zoom
          </span>
          <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--lc-soft-bg)] border border-[var(--lc-border-strong)] text-[var(--lc-accent-text)]">
            <Tablet className="w-3.5 h-3.5" />
            Tablet Ready
          </span>
        </div>
      </div>
    ),
    description:
      'Discover new brand media features, improved image viewing, and a smoother experience in version 1.1.12.',
  },
  {
    id: 'wn112-media-row',
    sectionBadge: `What's New · ${WHATS_NEW_VERSION}`,
    title: 'Introducing Brand Media',
    renderVisual: () => (
      <div className="w-full max-w-md mx-auto py-4 px-3 sm:px-5">
        <div className="rounded-xl border border-[var(--lc-border-strong)] bg-[var(--lc-surface)] overflow-hidden text-xs">
          <div className="grid grid-cols-2 border-b border-[var(--lc-border)] bg-[var(--lc-surface-alt)] px-3 py-2 text-[var(--lc-text-muted)]">
            <span className="font-medium">Base Cost</span>
            <span className="text-right font-mono-tabular">₹1,200</span>
          </div>
          <div className="grid grid-cols-2 items-center border-b border-[var(--lc-border)] bg-[var(--lc-soft-bg)] px-3 py-2.5">
            <span className="font-semibold text-[var(--lc-accent-text)]">Media</span>
            <div className="flex items-center justify-end gap-1.5">
              <span className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-[var(--lc-surface)] border border-[var(--lc-border-strong)] text-[11px] font-semibold text-[var(--lc-text)]">
                <ImageIcon className="w-3 h-3 text-[var(--lc-accent-text)]" />
                Images (3)
              </span>
              <span className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-[var(--lc-surface)] border border-[var(--lc-border-strong)] text-[11px] font-semibold text-[var(--lc-text)]">
                <Film className="w-3 h-3 text-[var(--lc-accent-text)]" />
                Videos (2)
              </span>
            </div>
          </div>
          <div className="grid grid-cols-2 bg-[var(--lc-surface-alt)] px-3 py-2 text-[var(--lc-text-muted)]">
            <span className="font-medium">Frame Cost</span>
            <span className="text-right font-mono-tabular">₹800</span>
          </div>
        </div>
      </div>
    ),
    description:
      'View brand-specific images and videos directly from the Calculation Sheet using the new Media row below Base Cost and above Frame Cost.',
  },
  {
    id: 'wn112-viewer',
    sectionBadge: `What's New · ${WHATS_NEW_VERSION}`,
    title: 'Enhanced Media Viewer',
    renderVisual: () => (
      <div className="w-full max-w-md mx-auto py-4 px-3 sm:px-5">
        <div className="rounded-xl border border-slate-700 bg-slate-950 text-white overflow-hidden">
          <div className="flex items-center justify-between px-3 py-2 border-b border-slate-800 text-[11px]">
            <span className="font-semibold truncate">Brand Demonstration · 1 / 3</span>
            <div className="flex items-center gap-2 text-slate-300">
              <ZoomIn className="w-3.5 h-3.5" />
              <Maximize2 className="w-3.5 h-3.5" />
            </div>
          </div>
          <div className="h-24 flex items-center justify-center gap-4 bg-slate-900/70">
            <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-sky-600 text-xs font-semibold">
              <Play className="w-3.5 h-3.5" />
              Play
            </div>
            <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 text-xs font-semibold">
              <Volume2 className="w-3.5 h-3.5 text-emerald-400" />
              Sound On
            </div>
          </div>
          <div className="flex items-center gap-2 px-3 py-2 border-t border-slate-800 text-[11px] text-slate-300 overflow-x-auto">
            <span className="px-2 py-1 rounded bg-sky-600/20 border border-sky-400 text-white whitespace-nowrap">
              1. Overview
            </span>
            <span className="px-2 py-1 rounded bg-slate-900 border border-slate-700 whitespace-nowrap">
              2. Coating Demo
            </span>
            <span className="px-2 py-1 rounded bg-slate-900 border border-slate-700 whitespace-nowrap">
              3. Product Video
            </span>
          </div>
        </div>
      </div>
    ),
    description:
      'View images in full screen with smooth zoom and pan, watch supported videos with sound and playback controls, and swipe or tap between items.',
  },
  {
    id: 'wn112-pinch-zoom',
    sectionBadge: `What's New · ${WHATS_NEW_VERSION}`,
    title: 'Improved Image Zoom',
    renderVisual: () => (
      <div className="w-full max-w-md mx-auto py-4 px-3 sm:px-5">
        <div className="rounded-xl border border-[var(--lc-border-strong)] bg-[var(--lc-surface)] p-4 flex flex-col items-center gap-3">
          <div className="flex items-center gap-3 text-xs font-semibold text-[var(--lc-text)]">
            <span className="px-2.5 py-1 rounded-md bg-[var(--lc-surface-alt)] border border-[var(--lc-border)]">
              Coating
            </span>
            <span className="px-2.5 py-1 rounded-md bg-[var(--lc-surface-alt)] border border-[var(--lc-border)]">
              Design
            </span>
          </div>
          <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-slate-900 text-white text-xs">
            <ZoomOut className="w-3.5 h-3.5" />
            <span className="font-mono-tabular">150%</span>
            <ZoomIn className="w-3.5 h-3.5" />
          </div>
        </div>
      </div>
    ),
    description:
      'Fixed the black screen issue when using two-finger pinch-to-zoom in the Coating and Design pages. Zoom in, zoom out, and pan images smoothly.',
  },
  {
    id: 'wn112-experience',
    sectionBadge: `What's New · ${WHATS_NEW_VERSION}`,
    title: 'A Better Experience',
    renderVisual: () => (
      <div className="w-full max-w-md mx-auto py-5 px-4 flex flex-wrap items-center justify-center gap-2.5 text-xs font-medium text-[var(--lc-text)]">
        <div className="px-3 py-2 rounded-lg bg-[var(--lc-surface)] border border-[var(--lc-border)]">
          Faster repeat image viewing
        </div>
        <div className="px-3 py-2 rounded-lg bg-[var(--lc-surface)] border border-[var(--lc-border)]">
          Tablet portrait &amp; landscape ready
        </div>
        <div className="px-3 py-2 rounded-lg bg-[var(--lc-surface)] border border-[var(--lc-border)]">
          Smoother media navigation
        </div>
      </div>
    ),
    description:
      'Enjoy faster repeated image viewing, improved tablet responsiveness in portrait and landscape, and smoother media navigation.',
  },
  {
    id: 'wn112-admin-media',
    sectionBadge: `What's New · ${WHATS_NEW_VERSION}`,
    title: 'Brand Media Management',
    renderVisual: () => (
      <div className="w-full max-w-md mx-auto py-4 px-3 sm:px-5">
        <div className="rounded-xl border border-[var(--lc-border-strong)] bg-[var(--lc-surface)] p-3 space-y-2 text-xs">
          <div className="flex items-center justify-between">
            <span className="font-bold uppercase tracking-wide text-[var(--lc-text)]">
              Brand Media
            </span>
            <span className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-[var(--lc-soft-bg)] border border-[var(--lc-border-strong)] text-[11px] font-semibold text-[var(--lc-accent-text)]">
              <Plus className="w-3 h-3" />
              Add Images / Videos
            </span>
          </div>
          <div className="flex items-center justify-between p-2 rounded-lg bg-[var(--lc-surface-alt)] border border-[var(--lc-border)]">
            <span className="font-medium text-[var(--lc-text)] truncate">Product Brochure</span>
            <div className="flex items-center gap-1.5 text-[var(--lc-text-subtle)] shrink-0">
              <ChevronUp className="w-3.5 h-3.5" />
              <Pencil className="w-3.5 h-3.5" />
              <RefreshCw className="w-3.5 h-3.5" />
              <Trash2 className="w-3.5 h-3.5" />
            </div>
          </div>
          <div className="flex justify-end">
            <span className="px-3 py-1 rounded-md bg-[var(--lc-accent)] text-white text-[11px] font-semibold">
              Save Changes
            </span>
          </div>
        </div>
      </div>
    ),
    description:
      'Open Brand Management and edit any brand to add, rename, replace, reorder, or delete images and videos. Tap Save Changes to apply pending edits.',
    adminOnly: true,
  },
  {
    id: 'wn112-admin-access',
    sectionBadge: `What's New · ${WHATS_NEW_VERSION}`,
    title: 'Simplified Admin Access',
    renderVisual: () => (
      <div className="w-full max-w-md mx-auto py-4 px-3 sm:px-5">
        <div className="rounded-xl border border-[var(--lc-border-strong)] bg-[var(--lc-surface)] divide-y divide-[var(--lc-border)] text-xs overflow-hidden">
          <div className="flex items-center gap-2.5 px-3 py-2.5">
            <Users className="w-4 h-4 text-[var(--lc-accent-text)]" />
            <span className="font-medium text-[var(--lc-text)]">Staff Management</span>
          </div>
          <div className="flex items-center gap-2.5 px-3 py-2.5">
            <ShieldCheck className="w-4 h-4 text-[var(--lc-accent-text)]" />
            <span className="font-medium text-[var(--lc-text)]">Authorize Admin</span>
          </div>
        </div>
      </div>
    ),
    description:
      'The extra Admin Passcode step has been removed. Verified administrators access Admin Mode using their Google account, and Authorize Admin remains unchanged.',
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

        {/* Visual / Screenshot */}
        <div className="flex-1 overflow-y-auto p-3 sm:p-5 space-y-3 bg-[var(--lc-canvas)]/50">
          <div className="rounded-xl overflow-hidden border border-[var(--lc-border)] bg-[var(--lc-surface)] flex items-center justify-center">
            {current.renderVisual ? (
              current.renderVisual()
            ) : (
              <img
                src={current.image}
                alt={current.title}
                className="w-full max-h-[50vh] object-contain"
              />
            )}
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
