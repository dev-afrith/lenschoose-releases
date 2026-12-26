import { App as CapApp } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { AuthGate } from './components/AuthGate';
import {
  type CalculatorSessionState,
  CalculatorWorkspace,
} from './components/CalculatorWorkspace';
import { ErrorBoundary } from './components/ErrorBoundary';
import { InAppNotificationBanner } from './components/InAppNotificationBanner';
import { BottomNav, type RootTab, TopHeader } from './components/Navbar';
import { PendingApprovalGate } from './components/PendingApprovalGate';
import { PinchZoomWrapper } from './components/PinchZoomWrapper';
import {
  isTutorialCompleted,
  isWhatsNewCompleted,
  type TutorialMode,
  TutorialOverlay,
} from './components/TutorialOverlay';
import { UpdateDialog } from './components/UpdateDialog';
import { WelcomeSplash } from './components/WelcomeSplash';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ConfirmationProvider, useConfirm } from './context/ConfirmationContext';
import {
  NotificationProvider,
  type NotificationTapTarget,
  useNotifications,
} from './context/NotificationContext';
import { ThemeProvider, useTheme } from './context/ThemeContext';
import { useZoom, ZoomProvider } from './context/ZoomContext';
import { useAppUpdate, type UpdateStage } from './hooks/useAppUpdate';
import { useCapacitorNative } from './hooks/useCapacitorNative';
import type { AppVersionInfo } from './lib/appUpdater';
import { loadCalculationDraft } from './lib/offlineCache';
import type { AppSection } from './types/lenschoose';

const AdminSettings = lazy(() =>
  import('./components/AdminSettings').then((m) => ({ default: m.AdminSettings })),
);
const AdminFeedbackPage = lazy(() =>
  import('./components/AdminFeedbackPage').then((m) => ({ default: m.AdminFeedbackPage })),
);
const BenefitsGallery = lazy(() =>
  import('./components/BenefitsGallery').then((m) => ({ default: m.BenefitsGallery })),
);
const BrandManagement = lazy(() =>
  import('./components/BrandManagement').then((m) => ({ default: m.BrandManagement })),
);
const HelpImprovePage = lazy(() =>
  import('./components/HelpImprovePage').then((m) => ({ default: m.HelpImprovePage })),
);
const ManageCoatingVariationsPage = lazy(() =>
  import('./components/ManageCoatingVariationsPage').then((m) => ({
    default: m.ManageCoatingVariationsPage,
  })),
);
const ManageNotificationsPage = lazy(() =>
  import('./components/ManageNotificationsPage').then((m) => ({
    default: m.ManageNotificationsPage,
  })),
);
const NotificationsPage = lazy(() =>
  import('./components/NotificationsPage').then((m) => ({ default: m.NotificationsPage })),
);
const UserSettings = lazy(() =>
  import('./components/UserSettings').then((m) => ({ default: m.UserSettings })),
);

const ROOT_TABS: RootTab[] = ['calculate', 'coating-benefits', 'design-benefits', 'admin-settings'];

function isRootTab(section: AppSection): section is RootTab {
  return (ROOT_TABS as string[]).includes(section);
}

interface AppUpdateProps {
  isNative: boolean;
  currentVersion: AppVersionInfo | null;
  stage: UpdateStage;
  errorMessage: string | null;
  onCheckUpdates: () => void;
}

function LensChooseShell({
  isNative,
  currentVersion,
  stage,
  errorMessage,
  onCheckUpdates,
  activeSection,
  setActiveSection,
  pendingTapTarget,
  clearPendingTapTarget,
}: AppUpdateProps & {
  activeSection: AppSection;
  setActiveSection: React.Dispatch<React.SetStateAction<AppSection>>;
  pendingTapTarget: NotificationTapTarget | null;
  clearPendingTapTarget: () => void;
}) {
  const {
    user,
    authReady,
    isActualAdmin,
    approvalStatus,
    effectiveRole,
    previewAsUser,
    setPreviewAsUser,
    logout,
  } = useAuth();
  const { cleanupCurrentDeviceToken, setSelectedNotificationId, markAsRead } = useNotifications();
  const { theme } = useTheme();
  const { zoom } = useZoom();
  const { confirm, confirmAsync, isConfirmOpen, dismissConfirm } = useConfirm();

  const [tutorialOpen, setTutorialOpen] = useState(false);
  const [tutorialMode, setTutorialMode] = useState<TutorialMode>('getting-started');
  const [tutorialManualReplay, setTutorialManualReplay] = useState(false);
  const [minSplashElapsed, setMinSplashElapsed] = useState(false);
  const [splashDismissed, setSplashDismissed] = useState(false);
  const [selectedFeedbackId, setSelectedFeedbackId] = useState<string | null>(null);
  const [isPinchZoomed, setIsPinchZoomed] = useState(false);
  const [swipeOffset, setSwipeOffset] = useState(0);
  const [swipeAnimating, setSwipeAnimating] = useState(false);

  const [calculatorSession, setCalculatorSession] = useState<CalculatorSessionState>({
    stage: 'count',
    requestedCount: '2',
    columns: [],
    nextColSeq: 1,
  });

  const navHistoryRef = useRef<AppSection[]>([]);
  const nestedBackRef = useRef<(() => Promise<boolean>) | null>(null);
  const middleScrollRef = useRef<HTMLDivElement | null>(null);
  const scrollPositionsRef = useRef<Record<string, number>>({});
  const swipeTouchRef = useRef<{
    startX: number;
    startY: number;
    tracking: boolean;
  } | null>(null);

  const registerBackHandler = useCallback((handler: (() => Promise<boolean>) | null) => {
    nestedBackRef.current = handler;
  }, []);

  const navigateTo = useCallback(
    (next: AppSection, pushHistory = true) => {
      if (middleScrollRef.current) {
        scrollPositionsRef.current[activeSection] = middleScrollRef.current.scrollTop;
      }
      setActiveSection((prev) => {
        if (prev === next) return prev;
        if (pushHistory) {
          const hist = navHistoryRef.current;
          if (hist[hist.length - 1] !== prev) {
            navHistoryRef.current = [...hist.slice(-15), prev];
          }
        }
        return next;
      });
    },
    [activeSection, setActiveSection],
  );

  const selectRootTab = useCallback(
    (tab: RootTab) => {
      if (middleScrollRef.current) {
        scrollPositionsRef.current[activeSection] = middleScrollRef.current.scrollTop;
      }
      nestedBackRef.current = null;
      if (activeSection !== tab) {
        setActiveSection((prev) => {
          const hist = navHistoryRef.current;
          if (prev !== tab && hist[hist.length - 1] !== prev) {
            navHistoryRef.current = [...hist.slice(-15), prev];
          }
          return tab;
        });
      }
    },
    [activeSection, setActiveSection],
  );

  const navigateBackHistory = useCallback((): boolean => {
    const hist = navHistoryRef.current;
    if (hist.length === 0) return false;
    const prev = hist[hist.length - 1];
    navHistoryRef.current = hist.slice(0, -1);
    setActiveSection(prev);
    return true;
  }, [setActiveSection]);

  // Restore scroll position on tab/section change
  useEffect(() => {
    const el = middleScrollRef.current;
    if (!el) return;
    const saved = scrollPositionsRef.current[activeSection] ?? 0;
    requestAnimationFrame(() => {
      el.scrollTop = saved;
    });
  }, [activeSection]);

  // Hydrate saved calculation draft once per authenticated user
  const draftHydratedUidRef = useRef<string | null>(null);
  useEffect(() => {
    if (!user) {
      draftHydratedUidRef.current = null;
      return;
    }
    if (draftHydratedUidRef.current === user.uid) return;
    draftHydratedUidRef.current = user.uid;
    const draft = loadCalculationDraft<CalculatorSessionState>(user.uid);
    if (draft && Array.isArray(draft.columns) && draft.columns.length > 0) {
      setCalculatorSession(draft);
    }
  }, [user]);

  useEffect(() => {
    const timer = window.setTimeout(() => setMinSplashElapsed(true), 2000);
    return () => window.clearTimeout(timer);
  }, []);

  const splashFadingOut = minSplashElapsed && authReady;

  useEffect(() => {
    if (!splashFadingOut || splashDismissed) return;
    const fadeTimer = window.setTimeout(() => setSplashDismissed(true), 350);
    return () => window.clearTimeout(fadeTimer);
  }, [splashFadingOut, splashDismissed]);

  const isAuthorizedForApp = Boolean(
    user && user.emailVerified && (isActualAdmin || approvalStatus === 'approved'),
  );

  // Show Getting Started for brand-new users, or What's New v1.1.9 once for existing/updated users
  useEffect(() => {
    if (!splashDismissed || !isAuthorizedForApp || !user) return;
    if (!isTutorialCompleted(user.uid)) {
      setTutorialManualReplay(false);
      setTutorialMode('getting-started');
      setTutorialOpen(true);
    } else if (!isWhatsNewCompleted(user.uid)) {
      setTutorialManualReplay(false);
      setTutorialMode('whats-new');
      setTutorialOpen(true);
    }
  }, [splashDismissed, isAuthorizedForApp, user]);

  // Handle cold-start / background push notification deep links
  useEffect(() => {
    if (!pendingTapTarget || !isAuthorizedForApp) return;
    if (pendingTapTarget.notificationId) {
      void markAsRead(pendingTapTarget.notificationId);
    }
    if (pendingTapTarget.type === 'feedback' && pendingTapTarget.feedbackId) {
      if (isActualAdmin && effectiveRole === 'admin') {
        setSelectedFeedbackId(pendingTapTarget.feedbackId);
        navigateTo('feedback-admin');
      } else {
        navigateTo('notifications');
      }
    } else if (pendingTapTarget.type === 'feedback_update') {
      if (pendingTapTarget.feedbackId) {
        setSelectedFeedbackId(pendingTapTarget.feedbackId);
      }
      navigateTo('help-improve');
    } else if (pendingTapTarget.type === 'app_update') {
      navigateTo('admin-settings');
      onCheckUpdates();
    } else {
      navigateTo('notifications');
    }
    clearPendingTapTarget();
  }, [
    pendingTapTarget,
    isAuthorizedForApp,
    isActualAdmin,
    effectiveRole,
    markAsRead,
    navigateTo,
    onCheckUpdates,
    clearPendingTapTarget,
  ]);

  const handleRequestExit = useCallback(async () => {
    const confirmed = await confirm({
      title: 'Exit LensChoose?',
      message: 'Close the application now? Your account stays signed in and offline data remains cached.',
      confirmLabel: 'Exit',
      variant: 'default',
      icon: 'exit',
    });
    if (confirmed && Capacitor.isNativePlatform()) {
      void CapApp.exitApp();
    }
  }, [confirm]);

  useCapacitorNative({
    theme,
    activeSection,
    calculatorStage: calculatorSession.stage,
    onBackToEntry: () => {
      setCalculatorSession((prev) => ({ ...prev, stage: 'entry' }));
    },
    isConfirmOpen,
    dismissConfirm,
    tutorialOpen,
    closeTutorial: () => setTutorialOpen(false),
    onTryNestedBack: async () => {
      if (nestedBackRef.current) {
        return nestedBackRef.current();
      }
      return false;
    },
    onNavigateBackHistory: navigateBackHistory,
    onRequestExit: () => void handleRequestExit(),
  });

  const handleRequestSignOut = async () => {
    await confirmAsync({
      title: 'Sign Out?',
      message: 'Are you sure you want to sign out of LensChoose on this device?',
      details: user?.email ? [{ label: 'Signed In As', value: user.email }] : undefined,
      confirmLabel: 'Sign Out',
      variant: 'danger',
      icon: 'logout',
      onConfirm: async () => {
        await cleanupCurrentDeviceToken();
        await logout();
        navHistoryRef.current = [];
        setActiveSection('calculate');
      },
    });
  };

  const handleReturnToAdminMode = async () => {
    const confirmed = await confirm({
      title: 'Return to Admin Mode?',
      message: 'Restore full administrator controls and pricing management?',
      confirmLabel: 'Return',
      variant: 'default',
      icon: 'shield',
    });
    if (confirmed) {
      setPreviewAsUser(false);
    }
  };

  const lastWheelNavRef = useRef<number>(0);

  const isInsideHorizontalScroller = (
    target: HTMLElement | null,
    boundary: HTMLElement | null,
  ): boolean => {
    let cur: HTMLElement | null = target;
    while (cur && cur !== boundary) {
      const style = window.getComputedStyle(cur);
      const ox = style.overflowX;
      if (
        (ox === 'auto' || ox === 'scroll') &&
        cur.scrollWidth > cur.clientWidth + 4
      ) {
        return true;
      }
      cur = cur.parentElement;
    }
    return false;
  };

  // Horizontal swipe gesture across the 4 root tabs
  const canSwipeRootTabs =
    isRootTab(activeSection) && !isPinchZoomed && !isConfirmOpen && !tutorialOpen;

  const handleMiddleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (!canSwipeRootTabs || e.touches.length !== 1) {
      swipeTouchRef.current = null;
      return;
    }
    const target = e.target as HTMLElement | null;
    if (
      target &&
      (target.closest(
        'input, select, textarea, [role="slider"], [data-no-tab-swipe="true"], [data-drag-reordering="true"]',
      ) ||
        isInsideHorizontalScroller(target, middleScrollRef.current))
    ) {
      swipeTouchRef.current = null;
      return;
    }
    if (document.querySelector('[data-drag-reordering="true"]')) {
      swipeTouchRef.current = null;
      return;
    }
    const touch = e.touches[0];
    // Ignore Android edge system back gestures (< 24px from screen edge)
    if (touch.clientX < 24 || touch.clientX > window.innerWidth - 24) {
      swipeTouchRef.current = null;
      return;
    }
    swipeTouchRef.current = {
      startX: touch.clientX,
      startY: touch.clientY,
      tracking: false,
    };
  };

  const handleMiddleTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    if (!swipeTouchRef.current || !canSwipeRootTabs || e.touches.length !== 1) return;
    const dx = e.touches[0].clientX - swipeTouchRef.current.startX;
    const dy = e.touches[0].clientY - swipeTouchRef.current.startY;
    if (!swipeTouchRef.current.tracking) {
      if (Math.abs(dy) > 16 && Math.abs(dy) > Math.abs(dx)) {
        swipeTouchRef.current = null;
        setSwipeOffset(0);
        return;
      }
      if (Math.abs(dx) > 16 && Math.abs(dx) > Math.abs(dy) * 1.25) {
        swipeTouchRef.current.tracking = true;
      }
    }
    if (swipeTouchRef.current.tracking) {
      const idx = ROOT_TABS.indexOf(activeSection as RootTab);
      if ((idx === 0 && dx > 0) || (idx === ROOT_TABS.length - 1 && dx < 0)) {
        setSwipeOffset(dx * 0.15);
      } else {
        setSwipeOffset(Math.max(-96, Math.min(96, dx * 0.38)));
      }
    }
  };

  const handleMiddleTouchEnd = (e: React.TouchEvent<HTMLDivElement>) => {
    if (!swipeTouchRef.current) {
      setSwipeOffset(0);
      return;
    }
    const { tracking, startX } = swipeTouchRef.current;
    swipeTouchRef.current = null;
    const endX = e.changedTouches[0]?.clientX ?? startX;
    const dx = endX - startX;

    setSwipeAnimating(true);
    setSwipeOffset(0);
    window.setTimeout(() => setSwipeAnimating(false), 180);

    if (!tracking || !canSwipeRootTabs) return;
    const currentIdx = ROOT_TABS.indexOf(activeSection as RootTab);
    if (dx < -52 && currentIdx < ROOT_TABS.length - 1) {
      selectRootTab(ROOT_TABS[currentIdx + 1]);
    } else if (dx > 52 && currentIdx > 0) {
      selectRootTab(ROOT_TABS[currentIdx - 1]);
    }
  };

  const handleMiddleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (!canSwipeRootTabs) return;
    if (Math.abs(e.deltaX) < 48 || Math.abs(e.deltaX) <= Math.abs(e.deltaY) * 1.8) return;
    const target = e.target as HTMLElement | null;
    if (isInsideHorizontalScroller(target, middleScrollRef.current)) return;
    const now = Date.now();
    if (now - lastWheelNavRef.current < 420) return;
    const currentIdx = ROOT_TABS.indexOf(activeSection as RootTab);
    if (e.deltaX > 0 && currentIdx < ROOT_TABS.length - 1) {
      lastWheelNavRef.current = now;
      selectRootTab(ROOT_TABS[currentIdx + 1]);
    } else if (e.deltaX < 0 && currentIdx > 0) {
      lastWheelNavRef.current = now;
      selectRootTab(ROOT_TABS[currentIdx - 1]);
    }
  };

  if (!splashDismissed) {
    return (
      <WelcomeSplash
        fadingOut={splashFadingOut}
        showLoader={minSplashElapsed && !authReady}
      />
    );
  }

  if (!user) {
    return <AuthGate />;
  }

  if (!isActualAdmin && approvalStatus !== 'approved') {
    return <PendingApprovalGate />;
  }

  const activeBottomTab: RootTab = isRootTab(activeSection)
    ? activeSection
    : activeSection === 'notifications'
      ? 'calculate'
      : 'admin-settings';

  const prefersReducedMotion =
    typeof window !== 'undefined' &&
    window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

  return (
    <div className="h-[100dvh] bg-[var(--lc-canvas)] text-[var(--lc-text)] flex flex-col overflow-hidden">
      {/* 1. Fixed Top Header (Never affected by Application Zoom) */}
      <TopHeader
        activeSection={activeSection}
        onOpenNotifications={() => {
          setSelectedNotificationId(null);
          navigateTo('notifications');
        }}
      />

      <InAppNotificationBanner
        onOpenNotification={(notifId) => {
          setSelectedNotificationId(notifId);
          navigateTo('notifications');
        }}
      />

      {previewAsUser && (
        <div className="shrink-0 bg-[var(--lc-warn-bg)] border-b border-[var(--lc-warn-border)] px-4 py-1.5">
          <div className="max-w-[1400px] mx-auto flex items-center justify-between gap-4 text-xs text-[var(--lc-warn-text)]">
            <span>Previewing standard User mode.</span>
            <button
              type="button"
              onClick={() => void handleReturnToAdminMode()}
              className="font-semibold underline underline-offset-2 whitespace-nowrap shrink-0"
            >
              Return to Admin Mode
            </button>
          </div>
        </div>
      )}

      {/* 2. Zoomable & Scrollable Middle Content */}
      <div
        ref={middleScrollRef}
        data-testid="middle-scroll-container"
        style={{ touchAction: isPinchZoomed ? 'none' : 'pan-y' }}
        onTouchStart={handleMiddleTouchStart}
        onTouchMove={handleMiddleTouchMove}
        onTouchEnd={handleMiddleTouchEnd}
        onTouchCancel={handleMiddleTouchEnd}
        onWheel={handleMiddleWheel}
        className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden flex flex-col"
      >
        <PinchZoomWrapper onZoomStateChange={setIsPinchZoomed}>
          <main
            style={{
              zoom: zoom / 100,
              transform:
                !prefersReducedMotion && swipeOffset !== 0
                  ? `translate3d(${swipeOffset}px, 0, 0)`
                  : undefined,
              transition:
                !prefersReducedMotion && swipeAnimating
                  ? 'transform 180ms cubic-bezier(0.22, 1, 0.36, 1)'
                  : 'none',
            }}
            className="flex-1 max-w-[1400px] w-full mx-auto px-3 sm:px-6 py-4 sm:py-6"
          >
            <Suspense
              fallback={
                <div className="py-12 text-center text-sm text-[var(--lc-text-muted)]">
                  Loading...
                </div>
              }
            >
              {activeSection === 'calculate' && (
                <CalculatorWorkspace
                  session={calculatorSession}
                  setSession={setCalculatorSession}
                  onOpenBenefits={(tab) => selectRootTab(tab)}
                  registerBackHandler={registerBackHandler}
                />
              )}

              {activeSection === 'coating-benefits' && (
                <BenefitsGallery
                  category="coating"
                  registerBackHandler={registerBackHandler}
                />
              )}

              {activeSection === 'design-benefits' && (
                <BenefitsGallery
                  category="design"
                  registerBackHandler={registerBackHandler}
                />
              )}

              {activeSection === 'brands' && effectiveRole === 'admin' && (
                <BrandManagement
                  onBack={() => navigateBackHistory()}
                  onOpenCoatingVariations={() => navigateTo('manage-coating-variations')}
                  registerBackHandler={registerBackHandler}
                />
              )}

              {activeSection === 'manage-coating-variations' && effectiveRole === 'admin' && (
                <ManageCoatingVariationsPage
                  onBack={() => navigateBackHistory()}
                  registerBackHandler={registerBackHandler}
                />
              )}

              {activeSection === 'notifications' && (
                <NotificationsPage
                  onOpenFeedback={(fbId, isStaffFeedback) => {
                    setSelectedFeedbackId(fbId);
                    if (isStaffFeedback && isActualAdmin && effectiveRole === 'admin') {
                      navigateTo('feedback-admin');
                    } else {
                      navigateTo('help-improve');
                    }
                  }}
                  onBack={() => navigateBackHistory()}
                  registerBackHandler={registerBackHandler}
                />
              )}

              {activeSection === 'manage-notifications' && effectiveRole === 'admin' && (
                <ManageNotificationsPage />
              )}

              {activeSection === 'help-improve' && (
                <HelpImprovePage
                  initialFeedbackId={selectedFeedbackId}
                  onClearInitialFeedback={() => setSelectedFeedbackId(null)}
                />
              )}

              {activeSection === 'feedback-admin' && effectiveRole === 'admin' && (
                <AdminFeedbackPage
                  initialFeedbackId={selectedFeedbackId}
                  onClearInitialFeedback={() => setSelectedFeedbackId(null)}
                  onBack={() => navigateBackHistory()}
                  registerBackHandler={registerBackHandler}
                />
              )}

              {activeSection === 'admin-settings' &&
                (effectiveRole === 'admin' ? (
                  <AdminSettings
                    isNative={isNative}
                    currentVersion={currentVersion}
                    updateStage={stage}
                    updateError={errorMessage}
                    onCheckUpdates={onCheckUpdates}
                    onNavigate={(s) => navigateTo(s)}
                    onReplayTutorial={(mode = 'getting-started') => {
                      setTutorialManualReplay(true);
                      setTutorialMode(mode);
                      setTutorialOpen(true);
                    }}
                    onRequestSignOut={() => void handleRequestSignOut()}
                    registerBackHandler={registerBackHandler}
                  />
                ) : (
                  <UserSettings
                    isNative={isNative}
                    currentVersion={currentVersion}
                    updateStage={stage}
                    updateError={errorMessage}
                    onCheckUpdates={onCheckUpdates}
                    onNavigate={(s) => navigateTo(s)}
                    onReplayTutorial={(mode = 'getting-started') => {
                      setTutorialManualReplay(true);
                      setTutorialMode(mode);
                      setTutorialOpen(true);
                    }}
                    onRequestSignOut={() => void handleRequestSignOut()}
                    registerBackHandler={registerBackHandler}
                  />
                ))}
            </Suspense>
          </main>
        </PinchZoomWrapper>
      </div>

      {/* 3. Fixed Bottom Navigation (Never affected by Application Zoom) */}
      <BottomNav activeTab={activeBottomTab} onSelectTab={selectRootTab} />

      <TutorialOverlay
        open={tutorialOpen}
        uid={user.uid}
        isAdmin={effectiveRole === 'admin'}
        mode={tutorialMode}
        isManualReplay={tutorialManualReplay}
        onComplete={() => setTutorialOpen(false)}
        onCloseManual={() => setTutorialOpen(false)}
      />
    </div>
  );
}

export default function App() {
  const updater = useAppUpdate();
  const [activeSection, setActiveSection] = useState<AppSection>('calculate');
  const [pendingTapTarget, setPendingTapTarget] = useState<NotificationTapTarget | null>(null);

  return (
    <ErrorBoundary>
      <ZoomProvider>
        <AuthProvider>
          <ThemeProvider>
            <NotificationProvider
              onNavigateToNotifications={(target) => {
                setPendingTapTarget(target);
              }}
            >
              <ConfirmationProvider>
                <LensChooseShell
                  isNative={updater.isNative}
                  currentVersion={updater.currentVersion}
                  stage={updater.stage}
                  errorMessage={updater.errorMessage}
                  onCheckUpdates={() => void updater.checkForUpdates(true)}
                  activeSection={activeSection}
                  setActiveSection={setActiveSection}
                  pendingTapTarget={pendingTapTarget}
                  clearPendingTapTarget={() => setPendingTapTarget(null)}
                />
                <UpdateDialog
                  open={updater.dialogOpen}
                  currentVersion={updater.currentVersion}
                  release={updater.availableRelease}
                  stage={updater.stage}
                  progress={updater.progress}
                  errorMessage={updater.errorMessage}
                  onUpdateNow={() => void updater.startUpdate()}
                  onRetryInstall={() => void updater.retryInstall()}
                  onLater={updater.dismissDialog}
                />
              </ConfirmationProvider>
            </NotificationProvider>
          </ThemeProvider>
        </AuthProvider>
      </ZoomProvider>
    </ErrorBoundary>
  );
}
