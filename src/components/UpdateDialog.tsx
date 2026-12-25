import { Download, Loader2, ShieldCheck, X } from 'lucide-react';
import { useConfirm } from '../context/ConfirmationContext';
import type { RemoteReleaseInfo, UpdateStage } from '../hooks/useAppUpdate';
import type { AppVersionInfo } from '../lib/appUpdater';

interface UpdateDialogProps {
  open: boolean;
  currentVersion: AppVersionInfo | null;
  release: RemoteReleaseInfo | null;
  stage: UpdateStage;
  progress: number;
  errorMessage: string | null;
  onUpdateNow: () => void;
  onRetryInstall: () => void;
  onLater: () => void;
}

export function UpdateDialog({
  open,
  currentVersion,
  release,
  stage,
  progress,
  errorMessage,
  onUpdateNow,
  onRetryInstall,
  onLater,
}: UpdateDialogProps) {
  const { confirm } = useConfirm();
  if (!open || !release) return null;

  const isBusy = stage === 'downloading' || stage === 'verifying';

  const handleConfirmDownload = async () => {
    const ok = await confirm({
      title: 'Download Application Update?',
      message: `Download and verify LensChoose v${release.versionName} from GitHub Releases?`,
      details: [{ label: 'New Version', value: `v${release.versionName} (Build ${release.versionCode})` }],
      confirmLabel: 'Download',
      icon: 'update',
    });
    if (ok) onUpdateNow();
  };

  const handleConfirmInstall = async () => {
    const ok = await confirm({
      title: 'Install Application Update?',
      message: 'Open the Android installer to install the verified update?',
      details: [{ label: 'Version', value: `v${release.versionName}` }],
      confirmLabel: 'Install',
      icon: 'update',
    });
    if (ok) onRetryInstall();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="update-dialog-title"
    >
      <div className="w-full max-w-md rounded-2xl bg-[var(--lc-surface)] border border-[var(--lc-border-strong)] p-6 shadow-2xl space-y-5">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-xl bg-[var(--lc-soft-bg)] border border-[var(--lc-border-strong)] flex items-center justify-center shrink-0">
              <Download className="w-5 h-5 text-[var(--lc-accent-text)]" />
            </div>
            <div>
              <h2
                id="update-dialog-title"
                className="font-display text-lg font-bold text-[var(--lc-text)]"
              >
                Update Available
              </h2>
              <p className="text-xs text-[var(--lc-text-muted)]">
                v{release.versionName}
                {currentVersion ? ` (Current: v${currentVersion.versionName})` : ''}
              </p>
            </div>
          </div>

          {!isBusy && (
            <button
              type="button"
              onClick={onLater}
              aria-label="Close update dialog"
              className="p-1.5 rounded-lg text-[var(--lc-text-muted)] hover:bg-[var(--lc-hover)] hover:text-[var(--lc-text)]"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {release.releaseNotes && (
          <div className="p-3.5 rounded-xl bg-[var(--lc-surface-alt)] border border-[var(--lc-border)] text-xs text-[var(--lc-text-muted)] whitespace-pre-line leading-relaxed max-h-40 overflow-y-auto">
            {release.releaseNotes}
          </div>
        )}

        {(stage === 'downloading' || stage === 'verifying') && (
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs text-[var(--lc-text-muted)]">
              <span className="inline-flex items-center gap-1.5 font-medium text-[var(--lc-text)]">
                <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--lc-accent-text)]" />
                {stage === 'verifying'
                  ? 'Verifying APK checksum & signature...'
                  : 'Downloading verified APK...'}
              </span>
              <span className="font-mono-tabular">{progress}%</span>
            </div>
            <div className="w-full h-2.5 rounded-full bg-[var(--lc-surface-alt)] border border-[var(--lc-border)] overflow-hidden">
              <div
                className="h-full bg-[var(--lc-accent)] transition-all duration-200"
                style={{ width: `${Math.max(4, progress)}%` }}
              />
            </div>
          </div>
        )}

        {stage === 'needs-permission' && (
          <div className="p-3.5 rounded-xl bg-[var(--lc-warn-bg)] border border-[var(--lc-warn-border)] text-xs text-[var(--lc-warn-text)] space-y-2 leading-relaxed">
            <p>
              Please allow <strong>Install unknown apps</strong> for LensChoose in Android Settings,
              then tap <strong>Install Update</strong> below.
            </p>
          </div>
        )}

        {stage === 'ready' && (
          <div className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-400 flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 shrink-0" />
            <span>APK verified. Confirm installation in the Android prompt.</span>
          </div>
        )}

        {errorMessage && (
          <div
            role="alert"
            className="p-3.5 rounded-xl bg-[var(--lc-danger-bg)] border border-[var(--lc-danger-border)] text-xs text-[var(--lc-danger-text)] leading-relaxed"
          >
            {errorMessage}
          </div>
        )}

        <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2.5 pt-1">
          {!isBusy && (
            <button
              type="button"
              onClick={onLater}
              className="px-4 py-2.5 rounded-xl text-xs font-semibold text-[var(--lc-text)] bg-[var(--lc-soft-bg)] hover:bg-[var(--lc-soft-hover)] border border-[var(--lc-border-strong)] transition-colors"
            >
              Later
            </button>
          )}

          {stage === 'needs-permission' || stage === 'ready' ? (
            <button
              type="button"
              onClick={() => void handleConfirmInstall()}
              className="px-5 py-2.5 rounded-xl text-xs font-semibold text-white bg-[var(--lc-accent)] hover:bg-[var(--lc-accent-hover)] transition-colors shadow-sm"
            >
              Install Update
            </button>
          ) : (
            <button
              type="button"
              disabled={isBusy}
              onClick={() => void handleConfirmDownload()}
              className="px-5 py-2.5 rounded-xl text-xs font-semibold text-white bg-[var(--lc-accent)] hover:bg-[var(--lc-accent-hover)] disabled:opacity-60 disabled:cursor-not-allowed transition-colors shadow-sm"
            >
              {isBusy ? 'Updating...' : 'Update Now'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
