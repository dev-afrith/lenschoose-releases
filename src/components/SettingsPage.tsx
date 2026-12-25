import { doc, serverTimestamp, setDoc } from 'firebase/firestore';
import {
  ArrowLeft,
  Bell,
  BookOpen,
  ChevronRight,
  Eye,
  KeyRound,
  Layers,
  ListOrdered,
  LogOut,
  Megaphone,
  MessageSquarePlus,
  MessageSquareWarning,
  Minus,
  Palette,
  Plus,
  RotateCcw,
  Shield,
  ShieldCheck,
  Smartphone,
  Tag,
  Trash2,
  Users,
  ZoomIn,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { useConfirm } from '../context/ConfirmationContext';
import { useNotifications } from '../context/NotificationContext';
import { LENS_THEMES, useTheme } from '../context/ThemeContext';
import { DEFAULT_ZOOM, MAX_ZOOM, MIN_ZOOM, useZoom, ZOOM_STEP } from '../context/ZoomContext';
import { getAutoDownloadPref, setAutoDownloadPref, type UpdateStage } from '../hooks/useAppUpdate';
import type { AppVersionInfo } from '../lib/appUpdater';
import { db } from '../lib/firebase';
import { formatSyncTimestamp } from '../lib/offlineCache';
import type { AppSection } from '../types/lenschoose';
import { CheckUpdatesButton } from './CheckUpdatesButton';
import { LensPriorityManager } from './LensPriorityManager';
import { ThemeSelector } from './ThemeSelector';
import type { TutorialMode } from './TutorialOverlay';
import { UserAvatar } from './UserAvatar';

export type SettingsSubpage =
  | 'menu'
  | 'profile'
  | 'theme'
  | 'zoom'
  | 'notifications'
  | 'tutorial'
  | 'staff'
  | 'passcode'
  | 'authorize-admin'
  | 'priority'
  | 'updates'
  | 'privacy';

interface SettingsPageProps {
  isNative?: boolean;
  currentVersion?: AppVersionInfo | null;
  updateStage?: UpdateStage;
  updateError?: string | null;
  onCheckUpdates?: () => void;
  onNavigate?: (section: AppSection) => void;
  onReplayTutorial?: (mode?: TutorialMode) => void;
  onRequestSignOut?: () => void;
  registerBackHandler?: (handler: (() => Promise<boolean>) | null) => void;
  staffCount?: number;
  renderAdminSubpage?: (subpage: 'staff' | 'passcode' | 'authorize-admin') => React.ReactNode;
}

function SettingsRow({
  icon: Icon,
  title,
  subtitle,
  onClick,
  danger = false,
}: {
  icon: typeof Palette;
  title: string;
  subtitle?: string;
  onClick: () => void;
  danger?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="w-full px-4 py-3 flex items-center justify-between gap-3 text-left hover:bg-[var(--lc-hover)] transition-colors"
    >
      <div className="flex items-center gap-3 min-w-0">
        <div
          className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
            danger
              ? 'bg-[var(--lc-danger-bg)] text-[var(--lc-danger-text)]'
              : 'bg-[var(--lc-soft-bg)] text-[var(--lc-accent-text)]'
          }`}
        >
          <Icon className="w-4 h-4" />
        </div>
        <div className="min-w-0">
          <div
            className={`text-sm font-semibold leading-tight ${
              danger ? 'text-[var(--lc-danger-text)]' : 'text-[var(--lc-text)]'
            }`}
          >
            {title}
          </div>
          {subtitle && (
            <div className="text-xs text-[var(--lc-text-subtle)] truncate mt-0.5">{subtitle}</div>
          )}
        </div>
      </div>
      <ChevronRight
        className={`w-4 h-4 shrink-0 ${
          danger ? 'text-[var(--lc-danger-text)]' : 'text-[var(--lc-text-subtle)]'
        }`}
      />
    </button>
  );
}

export function SettingsPage({
  isNative = false,
  currentVersion = null,
  updateStage = 'idle',
  updateError = null,
  onCheckUpdates,
  onNavigate,
  onReplayTutorial,
  onRequestSignOut,
  registerBackHandler,
  staffCount,
  renderAdminSubpage,
}: SettingsPageProps) {
  const {
    user,
    isActualAdmin,
    effectiveRole,
    approvalStatus,
    setPreviewAsUser,
    isOnline,
    syncStatus,
    lastSyncedAt,
  } = useAuth();
  const { confirm, confirmAsync } = useConfirm();
  const { theme } = useTheme();
  const { zoom, setZoom } = useZoom();
  const { preferences, setPreferences } = useNotifications();
  const [subpage, setSubpage] = useState<SettingsSubpage>('menu');
  const [draftZoom, setDraftZoom] = useState<number>(zoom);
  const [autoDownload, setAutoDownload] = useState<boolean>(() => getAutoDownloadPref());
  const [showPrivacyPolicy, setShowPrivacyPolicy] = useState(false);
  const [deleteFeedback, setDeleteFeedback] = useState<string | null>(null);

  const isAdminMode = isActualAdmin && effectiveRole === 'admin';
  const versionName = currentVersion?.versionName ?? __APP_VERSION__;
  const versionCode = currentVersion?.versionCode ?? __APP_BUILD__;
  const themeLabel = LENS_THEMES.find((t) => t.id === theme)?.label ?? 'Light Clinical';
  const approvalLabel =
    approvalStatus === 'approved'
      ? 'Approved'
      : approvalStatus === 'pending'
        ? 'Pending'
        : approvalStatus === 'revoked'
          ? 'Revoked'
          : 'Staff';

  const handleToggleAutoDownload = () => {
    const next = !autoDownload;
    setAutoDownload(next);
    setAutoDownloadPref(next);
  };

  const handleSubmitDeletionRequest = async () => {
    if (!user || !isOnline) return;
    setDeleteFeedback(null);
    try {
      await setDoc(doc(db, 'accountDeletionRequests', user.uid), {
        uid: user.uid,
        email: user.email || '',
        displayName: user.displayName || 'Optician',
        reason: 'User requested account deletion from LensChoose settings',
        status: 'pending',
        requestedAt: serverTimestamp(),
      });
      setDeleteFeedback('Account deletion request submitted.');
    } catch {
      setDeleteFeedback('Unable to submit deletion request right now.');
      throw new Error('Unable to submit deletion request right now.');
    }
  };

  const handleRequestAccountDeletion = async () => {
    if (!user || !isOnline) return;
    await confirmAsync({
      title: 'Request Account Deletion?',
      message: 'This submits an account deletion request to your LensChoose Administrator.',
      details: [{ label: 'Account', value: user.email || 'Current account' }],
      confirmLabel: 'Submit Request',
      variant: 'danger',
      icon: 'delete',
      onConfirm: handleSubmitDeletionRequest,
    });
  };

  const handleBackToMenu = async () => {
    if (subpage === 'zoom' && draftZoom !== zoom) {
      const discard = await confirm({
        title: 'Discard Unsaved Zoom?',
        message: `You changed zoom to ${draftZoom}% without applying it. Discard this change?`,
        confirmLabel: 'Discard',
        variant: 'danger',
        icon: 'warning',
      });
      if (!discard) return;
      setDraftZoom(zoom);
    }
    setSubpage('menu');
  };

  const handleApplyZoom = async () => {
    if (draftZoom === zoom) return;
    const confirmed = await confirm({
      title: 'Apply Application Zoom?',
      message: `Change application zoom from ${zoom}% to ${draftZoom}%?`,
      confirmLabel: 'Apply',
      variant: 'default',
      icon: 'save',
    });
    if (confirmed) {
      setZoom(draftZoom);
    }
  };

  const handleToggleNotificationPref = async (
    key: 'sound' | 'vibration',
    nextValue: boolean,
  ) => {
    const label = key === 'sound' ? 'Notification Sound' : 'Vibration Alert';
    const confirmed = await confirm({
      title: `${nextValue ? 'Enable' : 'Disable'} ${label}?`,
      message: `Are you sure you want to ${nextValue ? 'enable' : 'disable'} ${label.toLowerCase()}?`,
      confirmLabel: nextValue ? 'Enable' : 'Disable',
      variant: 'default',
      icon: 'save',
    });
    if (confirmed) {
      setPreferences({ [key]: nextValue });
    }
  };

  const handleSwitchToUserView = async () => {
    const confirmed = await confirm({
      title: 'Switch to User View?',
      message: 'Preview LensChoose as a standard staff user? Admin tools will be temporarily hidden.',
      confirmLabel: 'Switch',
      variant: 'warning',
      icon: 'warning',
    });
    if (confirmed) {
      setPreviewAsUser(true);
    }
  };

  useEffect(() => {
    if (!registerBackHandler) return;
    registerBackHandler(async () => {
      if (subpage !== 'menu') {
        await handleBackToMenu();
        return true;
      }
      return false;
    });
    return () => registerBackHandler(null);
  });

  // Guard admin-only subpages by actual admin authorization
  if (
    (subpage === 'staff' || subpage === 'passcode' || subpage === 'authorize-admin' || subpage === 'priority') &&
    !isAdminMode
  ) {
    setSubpage('menu');
  }

  if (subpage !== 'menu') {
    const subpageTitles: Record<Exclude<SettingsSubpage, 'menu'>, string> = {
      profile: 'Profile',
      theme: 'Appearance & Theme',
      zoom: 'Application Zoom',
      notifications: 'Notification Preferences',
      tutorial: 'App Tutorial',
      staff: 'Staff Management',
      passcode: 'Admin Passcode',
      'authorize-admin': 'Authorize Admin',
      priority: 'Manage Lens Priority',
      updates: 'Version & Updates',
      privacy: 'Privacy & Account Data',
    };

    return (
      <div className="max-w-3xl mx-auto space-y-4">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => void handleBackToMenu()}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[var(--lc-border-strong)] bg-[var(--lc-surface)] hover:bg-[var(--lc-hover)] text-xs font-semibold text-[var(--lc-text)]"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back</span>
          </button>
          <h1 className="font-display text-xl font-bold text-[var(--lc-text)]">
            {subpageTitles[subpage]}
          </h1>
        </div>

        {subpage === 'profile' && (
          <div className="bg-[var(--lc-surface)] border border-[var(--lc-border)] rounded-2xl p-5 flex items-center gap-4">
            <UserAvatar
              src={user?.photoURL}
              name={user?.displayName || user?.email}
              sizeClass="w-16 h-16"
              textClass="text-lg"
            />
            <div className="min-w-0 space-y-1">
              <div className="font-display text-lg font-bold text-[var(--lc-text)] truncate">
                {user?.displayName || 'Clinic Staff'}
              </div>
              <div className="text-xs text-[var(--lc-text-muted)] truncate">{user?.email}</div>
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-[var(--lc-soft-bg)] text-[var(--lc-soft-text)] border border-[var(--lc-border)]">
                  {isAdminMode ? 'Admin' : 'Staff'}
                </span>
                {!isAdminMode && (
                  <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-500/15 text-emerald-500 border border-emerald-500/30">
                    {approvalLabel}
                  </span>
                )}
              </div>
            </div>
          </div>
        )}

        {subpage === 'theme' && (
          <div className="bg-[var(--lc-surface)] border border-[var(--lc-border)] rounded-2xl p-5">
            <ThemeSelector />
          </div>
        )}

        {subpage === 'zoom' && (
          <div className="bg-[var(--lc-surface)] border border-[var(--lc-border)] rounded-2xl p-5 space-y-4">
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => setDraftZoom((z) => Math.max(MIN_ZOOM, z - ZOOM_STEP))}
                disabled={draftZoom <= MIN_ZOOM}
                aria-label="Zoom out"
                className="w-10 h-10 rounded-xl border border-[var(--lc-border-strong)] bg-[var(--lc-surface-alt)] text-[var(--lc-text)] hover:bg-[var(--lc-hover)] disabled:opacity-40 flex items-center justify-center"
              >
                <Minus className="w-4 h-4" />
              </button>

              <div className="flex-1 min-w-[120px] h-10 rounded-xl border border-[var(--lc-border)] bg-[var(--lc-surface-alt)] flex items-center justify-center font-mono-tabular text-sm font-bold text-[var(--lc-text)]">
                {draftZoom}%
              </div>

              <button
                type="button"
                onClick={() => setDraftZoom((z) => Math.min(MAX_ZOOM, z + ZOOM_STEP))}
                disabled={draftZoom >= MAX_ZOOM}
                aria-label="Zoom in"
                className="w-10 h-10 rounded-xl border border-[var(--lc-border-strong)] bg-[var(--lc-surface-alt)] text-[var(--lc-text)] hover:bg-[var(--lc-hover)] disabled:opacity-40 flex items-center justify-center"
              >
                <Plus className="w-4 h-4" />
              </button>

              <button
                type="button"
                onClick={() => setDraftZoom(DEFAULT_ZOOM)}
                disabled={draftZoom === DEFAULT_ZOOM}
                className="inline-flex items-center gap-1.5 px-3.5 h-10 rounded-xl border border-[var(--lc-border-strong)] bg-[var(--lc-surface-alt)] text-xs font-semibold text-[var(--lc-text)] hover:bg-[var(--lc-hover)] disabled:opacity-40"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Reset
              </button>

              <button
                type="button"
                onClick={() => void handleApplyZoom()}
                disabled={draftZoom === zoom}
                className="inline-flex items-center gap-1.5 px-4 h-10 rounded-xl bg-[var(--lc-accent)] hover:bg-[var(--lc-accent-hover)] text-xs font-semibold text-white disabled:opacity-40"
              >
                Apply Zoom
              </button>
            </div>
            <p className="text-xs text-[var(--lc-text-subtle)]">
              Current: {zoom}%. Range: {MIN_ZOOM}% to {MAX_ZOOM}%. Two-finger pinch-to-zoom is also available across all screens.
            </p>
          </div>
        )}

        {subpage === 'notifications' && (
          <div className="bg-[var(--lc-surface)] border border-[var(--lc-border)] rounded-2xl p-5 space-y-3">
            <label className="flex items-center justify-between gap-3 p-3.5 rounded-xl border border-[var(--lc-border)] bg-[var(--lc-surface-alt)] cursor-pointer">
              <div>
                <div className="text-sm font-semibold text-[var(--lc-text)]">Notification Sound</div>
                <div className="text-xs text-[var(--lc-text-subtle)]">
                  Play a short chime when a new notification arrives.
                </div>
              </div>
              <input
                type="checkbox"
                checked={preferences.sound}
                onChange={(e) => void handleToggleNotificationPref('sound', e.target.checked)}
                className="w-4 h-4 rounded accent-[var(--lc-accent)]"
              />
            </label>

            <label className="flex items-center justify-between gap-3 p-3.5 rounded-xl border border-[var(--lc-border)] bg-[var(--lc-surface-alt)] cursor-pointer">
              <div>
                <div className="text-sm font-semibold text-[var(--lc-text)]">Vibration Alert</div>
                <div className="text-xs text-[var(--lc-text-subtle)]">
                  Vibrate device when supported.
                </div>
              </div>
              <input
                type="checkbox"
                checked={preferences.vibration}
                onChange={(e) => void handleToggleNotificationPref('vibration', e.target.checked)}
                className="w-4 h-4 rounded accent-[var(--lc-accent)]"
              />
            </label>
          </div>
        )}

        {subpage === 'tutorial' && (
          <div className="bg-[var(--lc-surface)] border border-[var(--lc-border)] rounded-2xl divide-y divide-[var(--lc-border)] overflow-hidden shadow-xs">
            <SettingsRow
              icon={BookOpen}
              title="Getting Started"
              subtitle="Core LensChoose workflow & features"
              onClick={() => onReplayTutorial?.('getting-started')}
            />
            <SettingsRow
              icon={BookOpen}
              title="What's New — v1.1.10"
              subtitle="Coating Management 2.0, brand pricing, swipe & drag-to-reorder"
              onClick={() => onReplayTutorial?.('whats-new')}
            />
            <SettingsRow
              icon={BookOpen}
              title="View All Tutorials"
              subtitle="Complete walkthrough"
              onClick={() => onReplayTutorial?.('all')}
            />
          </div>
        )}

        {(subpage === 'staff' || subpage === 'passcode' || subpage === 'authorize-admin') &&
          isAdminMode &&
          renderAdminSubpage?.(subpage)}

        {subpage === 'priority' && isAdminMode && (
          <LensPriorityManager onClose={() => setSubpage('menu')} />
        )}

        {subpage === 'updates' && (
          <div className="bg-[var(--lc-surface)] border border-[var(--lc-border)] rounded-2xl p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <div className="text-sm font-semibold text-[var(--lc-text)]">
                  {isNative ? `v${versionName} (Build ${versionCode})` : 'Web Edition'}
                </div>
                {isNative && updateStage === 'up-to-date' && (
                  <p className="text-xs font-medium text-emerald-500 mt-1">
                    You&apos;re using the latest version.
                  </p>
                )}
                {isNative && updateStage === 'error' && updateError && (
                  <p role="alert" className="text-xs font-medium text-[var(--lc-danger-text)] mt-1">
                    {updateError}
                  </p>
                )}
              </div>

              {isNative && onCheckUpdates && (
                <CheckUpdatesButton
                  isNative={isNative}
                  currentVersion={currentVersion}
                  stage={updateStage}
                  errorMessage={updateError}
                  onCheck={onCheckUpdates}
                />
              )}
            </div>

            {isNative && (
              <label className="inline-flex items-center gap-2 text-xs text-[var(--lc-text-muted)] cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={autoDownload}
                  onChange={handleToggleAutoDownload}
                  className="rounded border-[var(--lc-border)] accent-[var(--lc-accent)]"
                />
                <span>Auto-download verified updates</span>
              </label>
            )}

            <div className="pt-3 border-t border-[var(--lc-border)] text-xs text-[var(--lc-text-subtle)] flex items-center justify-between gap-2">
              <span>Offline Cache Status ({syncStatus})</span>
              <span>Last synced: {formatSyncTimestamp(lastSyncedAt)}</span>
            </div>
          </div>
        )}

        {subpage === 'privacy' && (
          <div className="bg-[var(--lc-surface)] border border-[var(--lc-border)] rounded-2xl p-5 space-y-4">
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => setShowPrivacyPolicy((v) => !v)}
                className="px-3.5 py-2 rounded-xl border border-[var(--lc-border-strong)] bg-[var(--lc-surface-alt)] text-xs font-semibold text-[var(--lc-text)] hover:bg-[var(--lc-hover)]"
              >
                {showPrivacyPolicy ? 'Hide Privacy Policy' : 'View Privacy Policy'}
              </button>
              <button
                type="button"
                onClick={() => void handleRequestAccountDeletion()}
                disabled={!isOnline}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-rose-500/30 bg-rose-500/10 text-xs font-semibold text-rose-500 hover:bg-rose-500/20 disabled:opacity-50"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Request Account Deletion</span>
              </button>
            </div>

            {showPrivacyPolicy && (
              <div className="rounded-xl border border-[var(--lc-border)] bg-[var(--lc-surface-alt)] p-4 text-xs text-[var(--lc-text-muted)] space-y-2 leading-relaxed">
                <p className="font-semibold text-[var(--lc-text)]">LensChoose Privacy Summary</p>
                <p>
                  LensChoose stores only your Google Sign-In identity (UID, name, email, photo) to verify Krishna Eye Care staff access and save preferences.
                </p>
                <p>
                  Authorized pricing, benefit images, and notifications are cached locally for offline reliability. No personal data is sold or shared with advertisers.
                </p>
              </div>
            )}

            {deleteFeedback && (
              <p className="text-xs font-medium text-[var(--lc-accent-text)]">{deleteFeedback}</p>
            )}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="max-w-2xl mx-auto space-y-4">
      <h1 className="font-display text-2xl font-bold text-[var(--lc-text)]">Settings</h1>

      {/* Profile Header Card */}
      <button
        type="button"
        onClick={() => setSubpage('profile')}
        className="w-full bg-[var(--lc-surface)] border border-[var(--lc-border)] rounded-2xl p-4 flex items-center justify-between gap-3 text-left hover:border-[var(--lc-border-strong)] transition-colors shadow-xs"
      >
        <div className="flex items-center gap-3.5 min-w-0">
          <UserAvatar
            src={user?.photoURL}
            name={user?.displayName || user?.email}
            sizeClass="w-12 h-12"
            textClass="text-base"
          />
          <div className="min-w-0">
            <div className="font-display text-base font-bold text-[var(--lc-text)] truncate">
              {user?.displayName || 'Clinic Staff'}
            </div>
            <div className="text-xs text-[var(--lc-text-muted)] truncate">{user?.email}</div>
            <div className="flex items-center gap-1.5 mt-1">
              <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-[var(--lc-soft-bg)] text-[var(--lc-soft-text)] border border-[var(--lc-border)]">
                {isAdminMode ? 'Admin' : 'Staff'}
              </span>
              {!isAdminMode && (
                <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/15 text-emerald-500 border border-emerald-500/30">
                  {approvalLabel}
                </span>
              )}
            </div>
          </div>
        </div>
        <ChevronRight className="w-4 h-4 text-[var(--lc-text-subtle)] shrink-0" />
      </button>

      {/* PERSONAL PREFERENCES */}
      <div className="space-y-1.5">
        <div className="px-1 text-[11px] font-bold uppercase tracking-wider text-[var(--lc-text-subtle)]">
          Personal Preferences
        </div>
        <div className="bg-[var(--lc-surface)] border border-[var(--lc-border)] rounded-2xl divide-y divide-[var(--lc-border)] overflow-hidden shadow-xs">
          <SettingsRow
            icon={Palette}
            title="Appearance & Theme"
            subtitle={themeLabel}
            onClick={() => setSubpage('theme')}
          />
          <SettingsRow
            icon={ZoomIn}
            title="Application Zoom"
            subtitle={`${zoom}%`}
            onClick={() => {
              setDraftZoom(zoom);
              setSubpage('zoom');
            }}
          />
          <SettingsRow
            icon={Bell}
            title="Notification Preferences"
            subtitle="Sound, vibration & push alerts"
            onClick={() => setSubpage('notifications')}
          />
        </div>
      </div>

      {/* BRAND & COATING MANAGEMENT (Admin Only) */}
      {isAdminMode && (
        <div className="space-y-1.5">
          <div className="px-1 text-[11px] font-bold uppercase tracking-wider text-[var(--lc-text-subtle)]">
            Brand &amp; Coating Management
          </div>
          <div className="bg-[var(--lc-surface)] border border-[var(--lc-border)] rounded-2xl divide-y divide-[var(--lc-border)] overflow-hidden shadow-xs">
            <SettingsRow
              icon={Tag}
              title="Brand Management"
              onClick={() => onNavigate?.('brands')}
            />
            <SettingsRow
              icon={ListOrdered}
              title="Manage Lens Priority"
              onClick={() => setSubpage('priority')}
            />
            <SettingsRow
              icon={Layers}
              title="Manage Coating Variations"
              onClick={() => onNavigate?.('manage-coating-variations')}
            />
          </div>
        </div>
      )}

      {/* ADMINISTRATION (Admin Only) */}
      {isAdminMode && (
        <div className="space-y-1.5">
          <div className="px-1 text-[11px] font-bold uppercase tracking-wider text-[var(--lc-text-subtle)]">
            Administration
          </div>
          <div className="bg-[var(--lc-surface)] border border-[var(--lc-border)] rounded-2xl divide-y divide-[var(--lc-border)] overflow-hidden shadow-xs">
            <SettingsRow
              icon={Users}
              title="Staff Management"
              subtitle={typeof staffCount === 'number' ? `${staffCount} registered accounts` : undefined}
              onClick={() => setSubpage('staff')}
            />
            <SettingsRow
              icon={KeyRound}
              title="Admin Passcode"
              onClick={() => setSubpage('passcode')}
            />
            <SettingsRow
              icon={ShieldCheck}
              title="Authorize Admin"
              onClick={() => setSubpage('authorize-admin')}
            />
            <SettingsRow
              icon={Megaphone}
              title="Send Notifications"
              onClick={() => onNavigate?.('manage-notifications')}
            />
            <SettingsRow
              icon={Eye}
              title="Switch to User View"
              onClick={() => void handleSwitchToUserView()}
            />
          </div>
        </div>
      )}

      {/* HELP & SUPPORT */}
      <div className="space-y-1.5">
        <div className="px-1 text-[11px] font-bold uppercase tracking-wider text-[var(--lc-text-subtle)]">
          Help &amp; Support
        </div>
        <div className="bg-[var(--lc-surface)] border border-[var(--lc-border)] rounded-2xl divide-y divide-[var(--lc-border)] overflow-hidden shadow-xs">
          <SettingsRow
            icon={BookOpen}
            title="App Tutorial"
            subtitle="Getting Started & What's New (v1.1.10)"
            onClick={() => setSubpage('tutorial')}
          />
          <SettingsRow
            icon={MessageSquarePlus}
            title="Help Us Improve"
            onClick={() => onNavigate?.('help-improve')}
          />
          {isAdminMode && (
            <SettingsRow
              icon={MessageSquareWarning}
              title="Feedback & Complaints"
              onClick={() => onNavigate?.('feedback-admin')}
            />
          )}
        </div>
      </div>

      {/* APPLICATION & SECURITY */}
      <div className="space-y-1.5">
        <div className="px-1 text-[11px] font-bold uppercase tracking-wider text-[var(--lc-text-subtle)]">
          Application &amp; Security
        </div>
        <div className="bg-[var(--lc-surface)] border border-[var(--lc-border)] rounded-2xl divide-y divide-[var(--lc-border)] overflow-hidden shadow-xs">
          <SettingsRow
            icon={Smartphone}
            title="Version & Updates"
            subtitle={`v${versionName} · Build ${versionCode}`}
            onClick={() => setSubpage('updates')}
          />
          <SettingsRow
            icon={Shield}
            title="Privacy & Account Data"
            onClick={() => setSubpage('privacy')}
          />
          {onRequestSignOut && (
            <SettingsRow
              icon={LogOut}
              title="Sign Out"
              danger
              onClick={onRequestSignOut}
            />
          )}
        </div>
      </div>

      {/* Footer */}
      <div className="pt-2 pb-4 text-center space-y-0.5">
        <div className="text-xs font-bold text-[var(--lc-accent-text)]">LensChoose</div>
        <div className="text-[11px] text-[var(--lc-text-subtle)]">Krishna Eye Care</div>
        <div className="text-[11px] text-[var(--lc-text-subtle)]">
          Version {versionName} · Build {versionCode}
        </div>
      </div>
    </div>
  );
}
