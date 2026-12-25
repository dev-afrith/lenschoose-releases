import type React from 'react';
import { useCallback, useRef, useState } from 'react';

interface DragState {
  activeIndex: number;
  overIndex: number;
  offsetY: number;
}

/**
 * Provides pointer/touch/mouse vertical drag-to-reorder for a list of items.
 * Attach `getHandleProps(index)` to the dedicated drag handle element and
 * `getItemProps(index)` to each list row. Commits only on drop.
 */
export function useVerticalDragReorder(
  itemCount: number,
  onReorder: (fromIndex: number, toIndex: number) => void,
  disabled = false,
) {
  const [dragState, setDragState] = useState<DragState | null>(null);
  const itemRefs = useRef<Array<HTMLElement | null>>([]);
  const sessionRef = useRef<{
    pointerId: number;
    startY: number;
    fromIndex: number;
    overIndex: number;
    centers: number[];
  } | null>(null);

  const registerItemRef = useCallback(
    (index: number) => (el: HTMLElement | null) => {
      itemRefs.current[index] = el;
    },
    [],
  );

  const measureCenters = useCallback((count: number): number[] => {
    const centers: number[] = [];
    for (let i = 0; i < count; i += 1) {
      const el = itemRefs.current[i];
      if (el) {
        const rect = el.getBoundingClientRect();
        centers.push(rect.top + rect.height / 2);
      } else {
        centers.push(i * 64);
      }
    }
    return centers;
  }, []);

  const findOverIndex = (pointerY: number, centers: number[], fallback: number): number => {
    if (centers.length === 0) return fallback;
    let bestIdx = 0;
    let bestDist = Infinity;
    for (let i = 0; i < centers.length; i += 1) {
      const dist = Math.abs(pointerY - centers[i]);
      if (dist < bestDist) {
        bestDist = dist;
        bestIdx = i;
      }
    }
    return bestIdx;
  };

  const endDrag = useCallback(
    (commit: boolean) => {
      const sess = sessionRef.current;
      sessionRef.current = null;
      setDragState(null);
      if (commit && sess && sess.fromIndex !== sess.overIndex) {
        onReorder(sess.fromIndex, sess.overIndex);
      }
    },
    [onReorder],
  );

  const getHandleProps = useCallback(
    (index: number, label: string) => ({
      role: 'button' as const,
      tabIndex: disabled ? -1 : 0,
      'aria-label': `Reorder ${label}. Use Up or Down arrow keys or drag.`,
      'data-no-tab-swipe': 'true',
      onPointerDown: (e: React.PointerEvent<HTMLElement>) => {
        if (disabled || itemCount < 2) return;
        if (e.button !== 0 && e.pointerType === 'mouse') return;
        e.stopPropagation();
        e.preventDefault();
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
          // Ignore if pointer capture is unsupported
        }
        const centers = measureCenters(itemCount);
        sessionRef.current = {
          pointerId: e.pointerId,
          startY: e.clientY,
          fromIndex: index,
          overIndex: index,
          centers,
        };
        setDragState({ activeIndex: index, overIndex: index, offsetY: 0 });
      },
      onPointerMove: (e: React.PointerEvent<HTMLElement>) => {
        const sess = sessionRef.current;
        if (!sess || sess.pointerId !== e.pointerId) return;
        e.stopPropagation();
        const overIndex = findOverIndex(e.clientY, sess.centers, sess.fromIndex);
        sess.overIndex = overIndex;
        setDragState({
          activeIndex: sess.fromIndex,
          overIndex,
          offsetY: e.clientY - sess.startY,
        });
      },
      onPointerUp: (e: React.PointerEvent<HTMLElement>) => {
        const sess = sessionRef.current;
        if (!sess || sess.pointerId !== e.pointerId) return;
        e.stopPropagation();
        try {
          e.currentTarget.releasePointerCapture(e.pointerId);
        } catch {
          // Ignore
        }
        endDrag(true);
      },
      onPointerCancel: (e: React.PointerEvent<HTMLElement>) => {
        const sess = sessionRef.current;
        if (!sess || sess.pointerId !== e.pointerId) return;
        endDrag(false);
      },
      onKeyDown: (e: React.KeyboardEvent<HTMLElement>) => {
        if (disabled || itemCount < 2) return;
        if (e.key === 'ArrowUp' && index > 0) {
          e.preventDefault();
          onReorder(index, index - 1);
        } else if (e.key === 'ArrowDown' && index < itemCount - 1) {
          e.preventDefault();
          onReorder(index, index + 1);
        }
      },
    }),
    [disabled, itemCount, measureCenters, endDrag, onReorder],
  );

  const getItemProps = useCallback(
    (index: number) => {
      const isDragging = dragState?.activeIndex === index;
      const isDropTarget =
        dragState !== null && dragState.overIndex === index && dragState.activeIndex !== index;
      return {
        ref: registerItemRef(index),
        'data-dragging': isDragging ? 'true' : undefined,
        'data-drop-target': isDropTarget ? 'true' : undefined,
        style: isDragging
          ? ({
              transform: `translate3d(0, ${dragState.offsetY}px, 0)`,
              zIndex: 20,
              position: 'relative',
            } as React.CSSProperties)
          : undefined,
      };
    },
    [dragState, registerItemRef],
  );

  return {
    isDragging: dragState !== null,
    dragActiveIndex: dragState?.activeIndex ?? null,
    dragOverIndex: dragState?.overIndex ?? null,
    getHandleProps,
    getItemProps,
  };
}
