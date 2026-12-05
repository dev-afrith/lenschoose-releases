import { App as CapApp } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { lazy, Suspense, useEffect, useState } from 'react';
import { AuthGate } from './components/AuthGate';
import {
  type CalculatorSessionState,
  CalculatorWorkspace,
} from './components/CalculatorWorkspace';
import { ErrorBoundary } from './components/ErrorBoundary';
import { InAppNotificationBanner } from './components/InAppNotificationBanner';
import { Navbar } from './components/Navbar';
import { PendingApprovalGate } from './components/PendingApprovalGate';
import { PinchZoomWrapper } from './components/PinchZoomWrapper';
import { isTutorialCompleted, TutorialOverlay } from './components/TutorialOverlay';
import { UpdateDialog } from './components/UpdateDialog';
import { WelcomeSplash } from './components/WelcomeSplash';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ConfirmationProvider, useConfirm } from './context/ConfirmationContext';
import { NotificationProvider, useNotifications } from './context/NotificationContext';
import { ThemeProvider, useTheme } from './context/ThemeContext';
import { ZoomProvider } from './context/ZoomContext';
import { useAppUpdate, type UpdateStage } from './hooks/useAppUpdate';
import { useCapacitorNative } from './hooks/useCapacitorNative';
import type { AppVersionInfo } from './lib/appUpdater';
import { formatSyncTimestamp } from './lib/offlineCache';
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
const ManageNotificationsPage = lazy(() =>
  import('./components/ManageNotificationsPage').then((m) => ({ default: m.ManageNotificationsPage })),
);
const NotificationsPage = lazy(() =>
  import('./components/NotificationsPage').then((m) => ({ default: m.NotificationsPage })),
);
const UserSettings = lazy(() =>
  import('./components/UserSettings').then((m) => ({ default: m.UserSettings })),
);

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
}: AppUpdateProps & {
  activeSection: AppSection;
  setActiveSection: (s: AppSection) => void;
}) {
  const {
    user,
    authReady,
    isActualAdmin,
    approvalStatus,
    effectiveRole,
    previewAsUser,
    setPreviewAsUser,
    syncNotice,
    syncStatus,
    lastSyncedAt,
    logout,
  } = useAuth();
  const { cleanupCurrentDeviceToken, setSelectedNotificationId } = useNotifications();
  const { theme } = useTheme();
  const { confirm, confirmAsync, isConfirmOpen, dismissConfirm } = useConfirm();
  const [menuOpen, setMenuOpen] = useState(false);
  const [tutorialOpen, setTutorialOpen] = useState(false);
  const [tutorialManualReplay, setTutorialManualReplay] = useState(false);
  const [minSplashElapsed, setMinSplashElapsed] = useState(false);
  const [splashDismissed, setSplashDismissed] = useState(false);
  const [calculatorSession, setCalculatorSession] = useState<CalculatorSessionState>({
    stage: 'count',
    requestedCount: '2',
    columns: [],
    nextColSeq: 1,
  });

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

  useEffect(() => {
    if (!splashDismissed || !isAuthorizedForApp || !user) return;
    if (!isTutorialCompleted(user.uid)) {
      setTutorialManualReplay(false);
      setTutorialOpen(true);
    }
  }, [splashDismissed, isAuthorizedForApp, user]);

  const handleRequestExit = async () => {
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
  };

  useCapacitorNative({
    theme,
    activeSection,
    setActiveSection,
    menuOpen,
    setMenuOpen,
    calculatorStage: calculatorSession.stage,
    onBackToEntry: () => {
      setCalculatorSession((prev) => ({ ...prev, stage: 'entry' }));
    },
    isConfirmOpen,
    dismissConfirm,
    tutorialOpen,
    closeTutorial: () => setTutorialOpen(false),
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

  return (
    <div className="min-h-[100dvh] bg-[var(--lc-canvas)] text-[var(--lc-text)] flex flex-col overflow-x-hidden">
      <Navbar
        activeSection={activeSection}
        onNavigate={setActiveSection}
        menuOpen={menuOpen}
        setMenuOpen={setMenuOpen}
        onRequestSignOut={() => void handleRequestSignOut()}
      />

      <InAppNotificationBanner
        onOpenNotification={(notifId) => {
          setSelectedNotificationId(notifId);
          setActiveSection('notifications');
        }}
      />

      {previewAsUser && (
        <div className="bg-[var(--lc-warn-bg)] border-b border-[var(--lc-warn-border)] px-4 py-2">
          <div className="max-w-[1400px] mx-auto flex items-center justify-between gap-4 text-xs text-[var(--lc-warn-text)]">
            <span>Previewing standard User mode. Admin tools are hidden and Base Costs are read-only.</span>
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

      {(syncStatus === 'offline' || syncStatus === 'quota-limited') && (
        <div className="bg-amber-500/10 border-b border-amber-500/25 px-4 py-1.5">
          <div className="max-w-[1400px] mx-auto text-xs text-amber-300 font-medium flex flex-wrap items-center justify-between gap-2">
            <span>
              {syncStatus === 'quota-limited'
                ? 'Sync paused (quota limit reached) · Using cached lens data'
                : 'Offline mode · Using cached lens data'}
            </span>
            <span className="text-[11px] opacity-85">
              Last synced: {formatSyncTimestamp(lastSyncedAt)}
            </span>
          </div>
        </div>
      )}

      {syncNotice && (
        <div className="bg-emerald-500/15 border-b border-emerald-500/30 px-4 py-2 animate-pulse">
          <div className="max-w-[1400px] mx-auto text-xs text-emerald-400 font-medium flex items-center justify-between">
            <span>⚡ {syncNotice}</span>
          </div>
        </div>
      )}

      <PinchZoomWrapper>
        <main className="flex-1 max-w-[1400px] w-full mx-auto px-3 sm:px-6 py-4 sm:py-6">
          <Suspense
            fallback={
              <div className="py-12 text-center text-sm text-[var(--lc-text-muted)]">
                Loading section...
              </div>
            }
          >
            {activeSection === 'calculate' && (
              <CalculatorWorkspace
                session={calculatorSession}
                setSession={setCalculatorSession}
                onOpenBenefits={(tab) => setActiveSection(tab)}
              />
            )}

            {activeSection === 'coating-benefits' && (
              <BenefitsGallery category="coating" />
            )}

            {activeSection === 'design-benefits' && (
              <BenefitsGallery category="design" />
            )}

            {activeSection === 'brands' && effectiveRole === 'admin' && (
              <BrandManagement />
            )}

            {activeSection === 'notifications' && (
              <NotificationsPage />
            )}

            {activeSection === 'manage-notifications' && effectiveRole === 'admin' && (
              <ManageNotificationsPage />
            )}

            {activeSection === 'help-improve' && (
              <HelpImprovePage />
            )}

            {activeSection === 'feedback-admin' && effectiveRole === 'admin' && (
              <AdminFeedbackPage />
            )}

            {activeSection === 'admin-settings' &&
              (effectiveRole === 'admin' ? (
                <AdminSettings
                  isNative={isNative}
                  currentVersion={currentVersion}
                  updateStage={stage}
                  updateError={errorMessage}
                  onCheckUpdates={onCheckUpdates}
                  onNavigate={setActiveSection}
                  onReplayTutorial={() => {
                    setTutorialManualReplay(true);
                    setTutorialOpen(true);
                  }}
                  onRequestSignOut={() => void handleRequestSignOut()}
                />
              ) : (
                <UserSettings
                  isNative={isNative}
                  currentVersion={currentVersion}
                  updateStage={stage}
                  updateError={errorMessage}
                  onCheckUpdates={onCheckUpdates}
                  onNavigate={setActiveSection}
                  onReplayTutorial={() => {
                    setTutorialManualReplay(true);
                    setTutorialOpen(true);
                  }}
                  onRequestSignOut={() => void handleRequestSignOut()}
                />
              ))}
          </Suspense>
        </main>
      </PinchZoomWrapper>

      <TutorialOverlay
        open={tutorialOpen}
        uid={user.uid}
        isAdmin={effectiveRole === 'admin'}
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

  return (
    <ErrorBoundary>
      <ZoomProvider>
        <AuthProvider>
          <ThemeProvider>
            <NotificationProvider
              onNavigateToNotifications={() => {
                setActiveSection('notifications');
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
