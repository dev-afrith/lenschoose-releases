import { AlertCircle, CheckCircle2, RefreshCw } from 'lucide-react';
import type { UpdateStage } from '../hooks/useAppUpdate';
import type { AppVersionInfo } from '../lib/appUpdater';

interface CheckUpdatesButtonProps {
  isNative: boolean;
  currentVersion: AppVersionInfo | null;
  stage: UpdateStage;
  errorMessage: string | null;
  onCheck: () => void;
  compact?: boolean;
}

export function CheckUpdatesButton({
  isNative,
  currentVersion,
  stage,
  errorMessage,
  onCheck,
  compact = false,
}: CheckUpdatesButtonProps) {
  if (!isNative) return null;

  const isChecking = stage === 'checking';
  const versionLabel = currentVersion?.versionName ?? '1.1.2';
  const statusText = isChecking
    ? 'Checking...'
    : stage === 'up-to-date'
      ? "You're using the latest version"
      : `v${versionLabel} · Check Updates`;

  return (
    <div className="inline-flex flex-wrap items-center justify-end gap-2">
      <button
        type="button"
        disabled={isChecking}
        onClick={onCheck}
        title={errorMessage || statusText}
        aria-label={statusText}
        className={`inline-flex items-center gap-1.5 h-8 rounded-lg text-xs font-semibold border border-[var(--lc-border-strong)] bg-[var(--lc-surface)] text-[var(--lc-text)] hover:bg-[var(--lc-hover)] disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 ${
          compact ? 'px-2 sm:px-3' : 'px-3'
        }`}
      >
        {stage === 'error' ? (
          <AlertCircle className="w-3.5 h-3.5 text-[var(--lc-danger-text)] shrink-0" />
        ) : stage === 'up-to-date' ? (
          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
        ) : (
          <RefreshCw
            className={`w-3.5 h-3.5 text-[var(--lc-accent-text)] shrink-0 ${isChecking ? 'animate-spin' : ''}`}
          />
        )}
        <span className={compact ? 'hidden lg:inline' : ''}>{statusText}</span>
      </button>

      {!compact && stage === 'error' && errorMessage && (
        <span
          role="alert"
          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-medium bg-[var(--lc-danger-bg)] border border-[var(--lc-danger-border)] text-[var(--lc-danger-text)]"
        >
          <AlertCircle className="w-3.5 h-3.5 shrink-0" />
          <span>{errorMessage}</span>
        </span>
      )}
    </div>
  );
}
