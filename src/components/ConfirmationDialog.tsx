import {
  AlertTriangle,
  CheckCircle2,
  Download,
  Loader2,
  LogOut,
  Pencil,
  PowerOff,
  Save,
  Send,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import { useEffect } from 'react';

export type ConfirmationIconType =
  | 'delete'
  | 'edit'
  | 'warning'
  | 'approve'
  | 'send'
  | 'logout'
  | 'exit'
  | 'update'
  | 'shield'
  | 'save';

export interface ConfirmationDialogProps {
  open: boolean;
  title: string;
  message: string;
  details?: { label: string; value: string }[];
  confirmLabel?: string;
  cancelLabel?: string;
  variant?: 'default' | 'danger' | 'success' | 'warning';
  icon?: ConfirmationIconType;
  busy?: boolean;
  errorMessage?: string | null;
  onConfirm: () => void;
  onCancel: () => void;
}

function renderIcon(icon: ConfirmationIconType | undefined, variant: ConfirmationDialogProps['variant']) {
  const cls = 'w-5 h-5';
  switch (icon) {
    case 'delete':
      return <Trash2 className={cls} />;
    case 'edit':
      return <Pencil className={cls} />;
    case 'approve':
      return <CheckCircle2 className={cls} />;
    case 'send':
      return <Send className={cls} />;
    case 'logout':
      return <LogOut className={cls} />;
    case 'exit':
      return <PowerOff className={cls} />;
    case 'update':
      return <Download className={cls} />;
    case 'shield':
      return <ShieldCheck className={cls} />;
    case 'save':
      return <Save className={cls} />;
    case 'warning':
    default:
      return variant === 'danger' ? <Trash2 className={cls} /> : <AlertTriangle className={cls} />;
  }
}

export function ConfirmationDialog({
  open,
  title,
  message,
  details,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  variant = 'default',
  icon,
  busy = false,
  errorMessage = null,
  onConfirm,
  onCancel,
}: ConfirmationDialogProps) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) {
        onCancel();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, busy, onCancel]);

  if (!open) return null;

  const confirmBtnClass =
    variant === 'danger'
      ? 'bg-red-600 hover:bg-red-500 text-white'
      : variant === 'success'
        ? 'bg-emerald-600 hover:bg-emerald-500 text-white'
        : 'bg-[var(--lc-accent)] hover:bg-[var(--lc-accent-hover)] text-white';

  const iconBadgeClass =
    variant === 'danger'
      ? 'bg-[var(--lc-danger-bg)] text-[var(--lc-danger-text)] border-[var(--lc-danger-border)]'
      : variant === 'warning'
        ? 'bg-[var(--lc-warn-bg)] text-[var(--lc-warn-text)] border-[var(--lc-warn-border)]'
        : variant === 'success'
          ? 'bg-emerald-500/15 text-emerald-500 border-emerald-500/30'
          : 'bg-[var(--lc-soft-bg)] text-[var(--lc-accent-text)] border-[var(--lc-border-strong)]';

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/65 backdrop-blur-xs p-4 animate-[fadeIn_0.15s_ease-out]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="global-confirm-title"
      onClick={() => {
        if (!busy) onCancel();
      }}
    >
      <div
        className="w-full max-w-md rounded-2xl bg-[var(--lc-surface)] border border-[var(--lc-border-strong)] p-5 sm:p-6 shadow-2xl space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
            <div className={`w-10 h-10 rounded-xl border flex items-center justify-center shrink-0 ${iconBadgeClass}`}>
              {renderIcon(icon, variant)}
            </div>
            <div className="min-w-0">
              <h2
                id="global-confirm-title"
                className="font-display text-base sm:text-lg font-bold text-[var(--lc-text)] leading-snug"
              >
                {title}
              </h2>
              <p className="text-xs sm:text-sm text-[var(--lc-text-muted)] leading-relaxed mt-1">
                {message}
              </p>
            </div>
          </div>

          {!busy && (
            <button
              type="button"
              onClick={onCancel}
              aria-label="Close confirmation"
              className="p-1.5 rounded-lg text-[var(--lc-text-muted)] hover:bg-[var(--lc-hover)] shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {details && details.length > 0 && (
          <div className="rounded-xl bg-[var(--lc-surface-alt)] border border-[var(--lc-border)] divide-y divide-[var(--lc-border)] text-xs">
            {details.map((item) => (
              <div key={item.label} className="px-3.5 py-2.5 flex items-center justify-between gap-3">
                <span className="text-[var(--lc-text-subtle)] shrink-0">{item.label}</span>
                <span className="font-semibold text-[var(--lc-text)] text-right break-all">
                  {item.value}
                </span>
              </div>
            ))}
          </div>
        )}

        {errorMessage && (
          <div
            role="alert"
            className="p-3 rounded-xl bg-[var(--lc-danger-bg)] border border-[var(--lc-danger-border)] text-xs font-medium text-[var(--lc-danger-text)]"
          >
            {errorMessage}
          </div>
        )}

        <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2.5 pt-1">
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            className="w-full sm:w-auto px-4 py-2.5 rounded-xl text-xs font-semibold text-[var(--lc-text)] bg-[var(--lc-surface-alt)] hover:bg-[var(--lc-hover)] border border-[var(--lc-border-strong)] disabled:opacity-50 transition-colors"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={onConfirm}
            className={`w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl text-xs font-semibold disabled:opacity-60 transition-colors ${confirmBtnClass}`}
          >
            {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            <span>{confirmLabel}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
