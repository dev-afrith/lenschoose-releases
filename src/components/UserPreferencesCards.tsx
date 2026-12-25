import { doc, serverTimestamp, setDoc } from 'firebase/firestore';
import { Bell, Minus, Palette, Plus, RotateCcw, Shield, Smartphone, Trash2, ZoomIn } from 'lucide-react';
import { useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { useNotifications } from '../context/NotificationContext';
import { DEFAULT_ZOOM, MAX_ZOOM, MIN_ZOOM, useZoom } from '../context/ZoomContext';
import { getAutoDownloadPref, setAutoDownloadPref, type UpdateStage } from '../hooks/useAppUpdate';
import type { AppVersionInfo } from '../lib/appUpdater';
import { db } from '../lib/firebase';
import { CheckUpdatesButton } from './CheckUpdatesButton';
import { ConfirmDialog } from './ConfirmDialog';
import { ThemeSelector } from './ThemeSelector';
import { UserAvatar } from './UserAvatar';

interface UserPreferencesCardsProps {
  isNative?: boolean;
  currentVersion?: AppVersionInfo | null;
  updateStage?: UpdateStage;
  updateError?: string | null;
  onCheckUpdates?: () => void;
}

export function UserPreferencesCards({
  isNative = false,
  currentVersion = null,
  updateStage = 'idle',
  updateError = null,
  onCheckUpdates,
}: UserPreferencesCardsProps) {
  const { user, effectiveRole, isOnline } = useAuth();
  const { zoom, zoomIn, zoomOut, resetZoom } = useZoom();
  const { preferences, setPreferences } = useNotifications();
  const [autoDownload, setAutoDownload] = useState<boolean>(() => getAutoDownloadPref());
  const [showPrivacyPolicy, setShowPrivacyPolicy] = useState(false);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [deleteSubmitting, setDeleteSubmitting] = useState(false);
  const [deleteFeedback, setDeleteFeedback] = useState<string | null>(null);

  const handleToggleAutoDownload = () => {
    const next = !autoDownload;
    setAutoDownload(next);
    setAutoDownloadPref(next);
  };

  const handleSubmitDeletionRequest = async () => {
    if (!user || !isOnline || deleteSubmitting) return;
    setDeleteSubmitting(true);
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
      setDeleteDialogOpen(false);
      setDeleteFeedback('Account deletion request submitted. An administrator will process it.');
    } catch {
      setDeleteFeedback('Unable to submit deletion request right now. Please try again when online.');
    } finally {
      setDeleteSubmitting(false);
    }
  };

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
      {/* Card 1: Profile */}
      <section className="bg-[var(--lc-surface)] border border-[var(--lc-border)] rounded-2xl p-6 space-y-4 shadow-sm">
        <div className="flex items-center gap-4">
          <UserAvatar
            src={user?.photoURL}
            name={user?.displayName || user?.email}
            sizeClass="w-14 h-14"
            textClass="text-lg"
          />
          <div className="min-w-0 flex-1">
            <h2 className="font-display text-base font-bold text-[var(--lc-text)] truncate">
              {user?.displayName || 'Clinic Staff'}
            </h2>
            <p className="text-xs text-[var(--lc-text-muted)] truncate mt-0.5">{user?.email}</p>
            <span
              className={`mt-2 inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold ${
                effectiveRole === 'admin'
                  ? 'bg-blue-500/15 text-blue-400 border border-blue-500/30'
                  : 'bg-[var(--lc-soft-bg)] text-[var(--lc-soft-text)] border border-[var(--lc-border)]'
              }`}
            >
              {effectiveRole === 'admin' ? 'Admin' : 'Staff User'}
            </span>
          </div>
        </div>
      </section>

      {/* Card 2: Theme Selection */}
      <section className="bg-[var(--lc-surface)] border border-[var(--lc-border)] rounded-2xl p-6 flex flex-col justify-between space-y-4 shadow-sm">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-base font-semibold text-[var(--lc-text)]">
            <Palette className="w-4 h-4 text-[var(--lc-accent-text)]" />
            <span>Appearance &amp; Theme</span>
          </div>
          <p className="text-xs text-[var(--lc-text-muted)] leading-relaxed">
            Choose from all four clinical themes. Changes apply immediately and sync to your profile.
          </p>
        </div>
        <div className="pt-1">
          <ThemeSelector />
        </div>
      </section>

      {/* Card 3: Global Application Zoom */}
      <section className="bg-[var(--lc-surface)] border border-[var(--lc-border)] rounded-2xl p-6 flex flex-col justify-between space-y-4 shadow-sm">
        <div className="space-y-1">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-base font-semibold text-[var(--lc-text)]">
              <ZoomIn className="w-4 h-4 text-[var(--lc-accent-text)]" />
              <span>Application Zoom</span>
            </div>
            <span className="px-2.5 py-0.5 rounded-full text-xs font-mono-tabular font-bold bg-[var(--lc-soft-bg)] text-[var(--lc-soft-text)] border border-[var(--lc-border)]">
              {zoom}%
            </span>
          </div>
          <p className="text-xs text-[var(--lc-text-muted)] leading-relaxed">
            Adjust overall text, table, and button sizing ({MIN_ZOOM}%–{MAX_ZOOM}%). Saved on this device.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            disabled={zoom <= MIN_ZOOM}
            onClick={zoomOut}
            aria-label="Zoom out"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold bg-[var(--lc-surface-alt)] hover:bg-[var(--lc-hover)] border border-[var(--lc-border-strong)] text-[var(--lc-text)] disabled:opacity-45 disabled:cursor-not-allowed transition-colors"
          >
            <Minus className="w-3.5 h-3.5" />
            Zoom Out
          </button>

          <button
            type="button"
            disabled={zoom >= MAX_ZOOM}
            onClick={zoomIn}
            aria-label="Zoom in"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold bg-[var(--lc-surface-alt)] hover:bg-[var(--lc-hover)] border border-[var(--lc-border-strong)] text-[var(--lc-text)] disabled:opacity-45 disabled:cursor-not-allowed transition-colors"
          >
            <Plus className="w-3.5 h-3.5" />
            Zoom In
          </button>

          <button
            type="button"
            disabled={zoom === DEFAULT_ZOOM}
            onClick={resetZoom}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold bg-[var(--lc-soft-bg)] hover:bg-[var(--lc-soft-hover)] border border-[var(--lc-border-strong)] text-[var(--lc-soft-text)] disabled:opacity-45 disabled:cursor-not-allowed transition-colors"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset Zoom
          </button>
        </div>
      </section>

      {/* Card 4: Notification Preferences */}
      <section className="bg-[var(--lc-surface)] border border-[var(--lc-border)] rounded-2xl p-6 flex flex-col justify-between space-y-4 shadow-sm">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-base font-semibold text-[var(--lc-text)]">
            <Bell className="w-4 h-4 text-[var(--lc-accent-text)]" />
            <span>Notification Preferences</span>
          </div>
          <p className="text-xs text-[var(--lc-text-muted)] leading-relaxed">
            Real-time in-app alerts notify you when new clinic announcements arrive while LensChoose is open.
          </p>
        </div>

        <div className="space-y-2.5">
          <label className="flex items-center justify-between gap-3 p-3 rounded-xl bg-[var(--lc-surface-alt)] border border-[var(--lc-border)] cursor-pointer">
            <span className="text-xs font-semibold text-[var(--lc-text)]">
              Notification Sound
            </span>
            <input
              type="checkbox"
              checked={preferences.sound}
              onChange={(e) => setPreferences({ sound: e.target.checked })}
              className="w-4 h-4 accent-[var(--lc-accent)]"
            />
          </label>

          <label className="flex items-center justify-between gap-3 p-3 rounded-xl bg-[var(--lc-surface-alt)] border border-[var(--lc-border)] cursor-pointer">
            <span className="text-xs font-semibold text-[var(--lc-text)]">
              Vibration Alert
            </span>
            <input
              type="checkbox"
              checked={preferences.vibration}
              onChange={(e) => setPreferences({ vibration: e.target.checked })}
              className="w-4 h-4 accent-[var(--lc-accent)]"
            />
          </label>
        </div>
      </section>

      {/* Card 5: Installed Version & Updates */}
      <section className="md:col-span-2 bg-[var(--lc-surface)] border border-[var(--lc-border)] rounded-2xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-sm">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-base font-semibold text-[var(--lc-text)]">
            <Smartphone className="w-4 h-4 text-[var(--lc-accent-text)]" />
            <span>Application Version &amp; Updates</span>
          </div>
          <p className="text-xs text-[var(--lc-text-muted)]">
            {isNative ? (
              <>
                Installed version:{' '}
                <span className="font-mono font-semibold text-[var(--lc-text)]">
                  v{currentVersion?.versionName ?? __APP_VERSION__}
                </span>{' '}
                (build {currentVersion?.versionCode ?? __APP_BUILD__})
              </>
            ) : (
              'Web / PWA edition — updates automatically when reloaded.'
            )}
          </p>
          {isNative && updateStage === 'up-to-date' && (
            <p className="text-xs font-medium text-emerald-400">
              You&apos;re using the latest version.
            </p>
          )}
          {isNative && updateStage === 'error' && updateError && (
            <p role="alert" className="text-xs font-medium text-[var(--lc-danger-text)]">
              {updateError}
            </p>
          )}
        </div>

        {isNative && (
          <div className="flex flex-col sm:items-end gap-2">
            {onCheckUpdates && (
              <CheckUpdatesButton
                isNative={isNative}
                currentVersion={currentVersion}
                stage={updateStage}
                errorMessage={updateError}
                onCheck={onCheckUpdates}
              />
            )}
            <label className="inline-flex items-center gap-2 text-xs text-[var(--lc-text-muted)] cursor-pointer select-none">
              <input
                type="checkbox"
                checked={autoDownload}
                onChange={handleToggleAutoDownload}
                className="rounded border-[var(--lc-border)] accent-[var(--lc-accent)]"
              />
              <span>Auto-download verified updates</span>
            </label>
          </div>
        )}
      </section>

      {/* Card 6: Privacy Policy & Account Deletion */}
      <section className="md:col-span-2 bg-[var(--lc-surface)] border border-[var(--lc-border)] rounded-2xl p-6 space-y-4 shadow-sm">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-base font-semibold text-[var(--lc-text)]">
              <Shield className="w-4 h-4 text-[var(--lc-accent-text)]" />
              <span>Privacy Policy &amp; Account Data</span>
            </div>
            <p className="text-xs text-[var(--lc-text-muted)]">
              Review how LensChoose handles Google Sign-In, lens pricing data, and offline caching, or request account deletion.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowPrivacyPolicy((v) => !v)}
              className="px-3.5 py-2 rounded-xl border border-[var(--lc-border)] bg-[var(--lc-surface-2)] text-xs font-medium text-[var(--lc-text)] hover:border-[var(--lc-accent)] transition-colors"
            >
              {showPrivacyPolicy ? 'Hide Privacy Policy' : 'View Privacy Policy'}
            </button>
            <button
              type="button"
              onClick={() => setDeleteDialogOpen(true)}
              disabled={!isOnline}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-rose-500/30 bg-rose-500/10 text-xs font-medium text-rose-400 hover:bg-rose-500/20 disabled:opacity-50 transition-colors"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Request Account Deletion</span>
            </button>
          </div>
        </div>

        {showPrivacyPolicy && (
          <div className="rounded-xl border border-[var(--lc-border)] bg-[var(--lc-surface-2)] p-4 text-xs text-[var(--lc-text-muted)] space-y-2 leading-relaxed">
            <p className="font-semibold text-[var(--lc-text)]">LensChoose Privacy Summary</p>
            <p>
              LensChoose collects only your Google Sign-In profile (UID, name, email, and profile photo) to verify authorized Krishna Optical staff access and store your display preferences.
            </p>
            <p>
              Authorized lens pricing, benefit images, and notifications are cached locally on your device for offline reliability. No personal data is sold or shared with third-party advertisers.
            </p>
            <p>
              You may request account deletion at any time while online; an administrator will remove your staff profile and associated access records.
            </p>
          </div>
        )}

        {deleteFeedback && (
          <p className="text-xs font-medium text-[var(--lc-accent-text)]">{deleteFeedback}</p>
        )}
      </section>

      <ConfirmDialog
        open={deleteDialogOpen}
        title="Request Account Deletion?"
        message="This submits a formal account deletion request to your LensChoose Administrator. Your staff access will be revoked once processed."
        details={[{ label: 'Account', value: user?.email || 'Current account' }]}
        confirmLabel={deleteSubmitting ? 'Submitting...' : 'Submit Request'}
        variant="danger"
        busy={deleteSubmitting}
        onConfirm={() => void handleSubmitDeletionRequest()}
        onCancel={() => {
          if (!deleteSubmitting) setDeleteDialogOpen(false);
        }}
      />
    </div>
  );
}
