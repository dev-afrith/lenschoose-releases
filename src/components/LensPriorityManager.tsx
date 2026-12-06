import { doc, serverTimestamp, writeBatch } from 'firebase/firestore';
import { GripVertical, ListOrdered, Loader2 } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { useConfirm } from '../context/ConfirmationContext';
import { useVerticalDragReorder } from '../hooks/useVerticalDragReorder';
import { db } from '../lib/firebase';
import type { Brand } from '../types/lenschoose';

export function LensPriorityManager({ onClose }: { onClose?: () => void } = {}) {
  const { activeBrands } = useAuth();
  const { confirm, confirmAsync } = useConfirm();
  const [orderedBrands, setOrderedBrands] = useState<Brand[]>(activeBrands);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null,
  );

  useEffect(() => {
    if (!dirty) {
      setOrderedBrands(activeBrands);
    }
  }, [activeBrands, dirty]);

  const moveItem = useCallback(
    (fromIndex: number, toIndex: number) => {
      if (toIndex < 0 || toIndex >= orderedBrands.length || fromIndex === toIndex) return;
      setOrderedBrands((prev) => {
        const next = [...prev];
        const [moved] = next.splice(fromIndex, 1);
        next.splice(toIndex, 0, moved);
        return next;
      });
      setDirty(true);
      setStatusMsg(null);
    },
    [orderedBrands.length],
  );

  const { isDragging, dragActiveIndex, dragOverIndex, getHandleProps, getItemProps } =
    useVerticalDragReorder(orderedBrands.length, moveItem, saving);

  const handleCancel = async () => {
    if (dirty) {
      const ok = await confirm({
        title: 'Discard Priority Changes?',
        message: 'You have unsaved brand priority changes. Are you sure you want to discard them?',
        confirmLabel: 'Discard',
        variant: 'danger',
        icon: 'warning',
      });
      if (!ok) return;
    }
    setOrderedBrands(activeBrands);
    setDirty(false);
    setStatusMsg(null);
    onClose?.();
  };

  const handleSaveOrder = async () => {
    if (saving || orderedBrands.length === 0) return;
    await confirmAsync({
      title: 'Update Lens Priority?',
      message: 'Save this brand display priority order across all clinic devices?',
      confirmLabel: 'Save Order',
      icon: 'save',
      onConfirm: async () => {
        setSaving(true);
        setStatusMsg(null);
        try {
          const batch = writeBatch(db);
          const now = serverTimestamp();
          orderedBrands.forEach((brand, idx) => {
            batch.update(doc(db, 'brands', brand.id), {
              priorityOrder: idx + 1,
              updatedAt: now,
            });
          });
          await batch.commit();
          setDirty(false);
          setStatusMsg({
            type: 'success',
            text: 'Lens display priority saved and synced to all devices.',
          });
        } finally {
          setSaving(false);
        }
      },
    });
  };

  return (
    <section className="bg-[var(--lc-surface)] border border-[var(--lc-border)] rounded-2xl p-6 space-y-5 shadow-sm">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <ListOrdered className="w-5 h-5 text-[var(--lc-accent-text)]" />
            <h2 className="font-display text-lg font-bold text-[var(--lc-text)]">
              Manage Lens Priority
            </h2>
          </div>
          <p className="text-xs text-[var(--lc-text-muted)] mt-1">
            Drag the grip handle to reorder active lens brands (or use Up/Down arrow keys when focused on a handle). Changes sync in real time across all clinic devices without affecting prices or saved selections.
          </p>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            disabled={!dirty || saving}
            onClick={() => void handleCancel()}
            className="px-3.5 py-2 rounded-xl text-xs font-semibold text-[var(--lc-text)] bg-[var(--lc-surface-alt)] hover:bg-[var(--lc-hover)] border border-[var(--lc-border-strong)] disabled:opacity-45 disabled:cursor-not-allowed transition-colors"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={!dirty || saving}
            onClick={() => void handleSaveOrder()}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold text-white bg-[var(--lc-accent)] hover:bg-[var(--lc-accent-hover)] disabled:opacity-45 disabled:cursor-not-allowed transition-colors shadow-sm"
          >
            {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            {saving ? 'Saving...' : 'Save Order'}
          </button>
        </div>
      </div>

      {statusMsg && (
        <div
          role={statusMsg.type === 'error' ? 'alert' : 'status'}
          className={`p-3 rounded-xl border text-xs font-medium ${
            statusMsg.type === 'success'
              ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400'
              : 'bg-[var(--lc-danger-bg)] border-[var(--lc-danger-border)] text-[var(--lc-danger-text)]'
          }`}
        >
          {statusMsg.text}
        </div>
      )}

      {orderedBrands.length === 0 ? (
        <div className="p-6 text-center text-xs text-[var(--lc-text-muted)] bg-[var(--lc-surface-alt)] rounded-xl border border-dashed border-[var(--lc-border)]">
          No active lens brands available to order.
        </div>
      ) : (
        <div className="space-y-2" data-drag-reordering={isDragging ? 'true' : undefined}>
          {orderedBrands.map((brand, idx) => {
            const itemProps = getItemProps(idx);
            const isActive = dragActiveIndex === idx;
            const isOver = dragOverIndex === idx && dragActiveIndex !== idx;
            return (
              <div
                key={brand.id}
                {...itemProps}
                className={`flex items-center justify-between gap-3 p-3 rounded-xl border transition-colors ${
                  isActive
                    ? 'bg-[var(--lc-soft-bg)] border-[var(--lc-accent)] shadow-md'
                    : isOver
                      ? 'bg-[var(--lc-hover)] border-[var(--lc-accent)] border-dashed'
                      : 'bg-[var(--lc-surface-alt)] border-[var(--lc-border)] hover:border-[var(--lc-border-strong)]'
                }`}
              >
                <div className="flex items-center gap-3 min-w-0 flex-1">
                  <button
                    type="button"
                    {...getHandleProps(idx, brand.name)}
                    disabled={saving}
                    className="touch-none p-2 -ml-1 rounded-lg text-[var(--lc-text-subtle)] hover:text-[var(--lc-text)] hover:bg-[var(--lc-hover)] cursor-grab active:cursor-grabbing shrink-0 focus:outline-none focus:ring-2 focus:ring-[var(--lc-accent)]"
                  >
                    <GripVertical className="w-4 h-4" />
                  </button>
                  <span className="w-7 h-7 rounded-lg bg-[var(--lc-soft-bg)] text-[var(--lc-soft-text)] font-mono-tabular text-xs font-bold flex items-center justify-center border border-[var(--lc-border)] shrink-0">
                    #{idx + 1}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-semibold text-[var(--lc-text)] break-words">
                      {brand.name}
                    </div>
                    <div className="text-[11px] text-[var(--lc-text-subtle)] font-mono-tabular">
                      Base ₹{brand.baseCost.toLocaleString('en-IN')}
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
