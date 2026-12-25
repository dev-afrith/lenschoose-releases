import { AlertTriangle } from 'lucide-react';

interface ResetConfirmModalProps {
  isOpen: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ResetConfirmModal({
  isOpen,
  onConfirm,
  onCancel,
}: ResetConfirmModalProps) {
  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="reset-dialog-title"
    >
      <div className="max-w-md w-full bg-[var(--lc-surface)] border border-[var(--lc-border-strong)] rounded-xl p-6 shadow-xl">
        <div className="flex items-start gap-3">
          <div className="p-2 rounded-lg bg-[var(--lc-warn-bg)] text-[var(--lc-warn-text)] shrink-0">
            <AlertTriangle className="w-5 h-5" />
          </div>
          <div>
            <h3
              id="reset-dialog-title"
              className="font-display text-lg font-semibold text-[var(--lc-text)]"
            >
              Reset All Calculation Entries?
            </h3>
            <p className="mt-1.5 text-sm text-[var(--lc-text-muted)] leading-relaxed">
              This will clear all selected brands, entered amounts, checkbox selections, D values, and calculated totals, and return you to the brand count screen.
            </p>
          </div>
        </div>

        <div className="mt-6 flex items-center justify-end gap-3">
          <button
            type="button"
            onClick={onCancel}
            className="px-4 py-2 text-sm font-medium text-[var(--lc-text)] bg-[var(--lc-soft-bg)] hover:bg-[var(--lc-soft-hover)] border border-[var(--lc-border-strong)] rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className="px-4 py-2 text-sm font-semibold text-white bg-red-600 hover:bg-red-500 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            Confirm Reset
          </button>
        </div>
      </div>
    </div>
  );
}
