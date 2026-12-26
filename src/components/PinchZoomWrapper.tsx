import { RotateCcw } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';

interface PinchZoomWrapperProps {
  children: ReactNode;
  onZoomStateChange?: (zoomed: boolean) => void;
}

const MIN_SCALE = 1;
const MAX_SCALE = 2.5;

function getTouchDistance(t1: React.Touch, t2: React.Touch): number {
  const dx = t1.clientX - t2.clientX;
  const dy = t1.clientY - t2.clientY;
  return Math.hypot(dx, dy);
}

function getTouchMidpoint(t1: React.Touch, t2: React.Touch): { x: number; y: number } {
  return {
    x: (t1.clientX + t2.clientX) / 2,
    y: (t1.clientY + t2.clientY) / 2,
  };
}

export function PinchZoomWrapper({ children, onZoomStateChange }: PinchZoomWrapperProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [scale, setScale] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });

  const gestureRef = useRef<{
    mode: 'none' | 'pinch' | 'pan';
    startDist: number;
    startScale: number;
    startPan: { x: number; y: number };
    startMid: { x: number; y: number };
    lastSingle: { x: number; y: number };
    moved: boolean;
    suppressClickUntil: number;
  }>({
    mode: 'none',
    startDist: 0,
    startScale: 1,
    startPan: { x: 0, y: 0 },
    startMid: { x: 0, y: 0 },
    lastSingle: { x: 0, y: 0 },
    moved: false,
    suppressClickUntil: 0,
  });

  const clampPan = (x: number, y: number, targetScale: number) => {
    if (targetScale <= 1.01) return { x: 0, y: 0 };
    const el = containerRef.current;
    if (!el) return { x, y };
    const rect = el.getBoundingClientRect();
    const maxX = Math.max(0, (rect.width * (targetScale - 1)) / targetScale);
    const maxY = Math.max(0, (rect.height * (targetScale - 1)) / targetScale);
    return {
      x: Math.max(-maxX, Math.min(0, x)),
      y: Math.max(-maxY, Math.min(0, y)),
    };
  };

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const onClickCapture = (ev: MouseEvent) => {
      if (Date.now() < gestureRef.current.suppressClickUntil) {
        ev.preventDefault();
        ev.stopPropagation();
      }
    };
    el.addEventListener('click', onClickCapture, true);
    return () => el.removeEventListener('click', onClickCapture, true);
  }, []);

  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    // Ignore gestures inside fullscreen dialogs/modals (they handle their own zoom & portals)
    const target = e.target as HTMLElement | null;
    if (target && target.closest('[role="dialog"], [data-no-pinch-zoom="true"]')) {
      gestureRef.current.mode = 'none';
      return;
    }
    if (e.touches.length === 2) {
      const dist = getTouchDistance(e.touches[0], e.touches[1]);
      const mid = getTouchMidpoint(e.touches[0], e.touches[1]);
      gestureRef.current.mode = 'pinch';
      gestureRef.current.startDist = dist || 1;
      gestureRef.current.startScale = scale;
      gestureRef.current.startPan = { ...pan };
      gestureRef.current.startMid = mid;
      gestureRef.current.moved = true;
    } else if (e.touches.length === 1 && scale > 1.02) {
      gestureRef.current.mode = 'pan';
      gestureRef.current.lastSingle = {
        x: e.touches[0].clientX,
        y: e.touches[0].clientY,
      };
      gestureRef.current.moved = false;
    } else {
      gestureRef.current.mode = 'none';
    }
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length === 2 && gestureRef.current.mode === 'pinch') {
      e.preventDefault();
      const dist = getTouchDistance(e.touches[0], e.touches[1]);
      const mid = getTouchMidpoint(e.touches[0], e.touches[1]);
      const ratio = dist / Math.max(1, gestureRef.current.startDist);
      const nextScale = Math.max(MIN_SCALE, Math.min(MAX_SCALE, gestureRef.current.startScale * ratio));

      if (nextScale <= 1.02) {
        setScale(1);
        setPan({ x: 0, y: 0 });
        return;
      }

      const rect = containerRef.current?.getBoundingClientRect();
      const originX = rect ? gestureRef.current.startMid.x - rect.left : gestureRef.current.startMid.x;
      const originY = rect ? gestureRef.current.startMid.y - rect.top : gestureRef.current.startMid.y;
      const scaleDiff = nextScale / gestureRef.current.startScale;
      const rawX =
        gestureRef.current.startPan.x * scaleDiff +
        originX * (1 - scaleDiff) +
        (mid.x - gestureRef.current.startMid.x);
      const rawY =
        gestureRef.current.startPan.y * scaleDiff +
        originY * (1 - scaleDiff) +
        (mid.y - gestureRef.current.startMid.y);

      setScale(nextScale);
      setPan(clampPan(rawX, rawY, nextScale));
      gestureRef.current.suppressClickUntil = Date.now() + 350;
    } else if (e.touches.length === 1 && gestureRef.current.mode === 'pan' && scale > 1.02) {
      const dx = e.touches[0].clientX - gestureRef.current.lastSingle.x;
      const dy = e.touches[0].clientY - gestureRef.current.lastSingle.y;
      if (Math.abs(dx) > 4 || Math.abs(dy) > 4) {
        gestureRef.current.moved = true;
        gestureRef.current.suppressClickUntil = Date.now() + 250;
      }
      gestureRef.current.lastSingle = {
        x: e.touches[0].clientX,
        y: e.touches[0].clientY,
      };
      setPan((prev) => clampPan(prev.x + dx, prev.y + dy, scale));
    }
  };

  const handleTouchEnd = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length < 2 && gestureRef.current.mode === 'pinch') {
      gestureRef.current.suppressClickUntil = Date.now() + 350;
      if (scale <= 1.02) {
        setScale(1);
        setPan({ x: 0, y: 0 });
      }
      gestureRef.current.mode = 'none';
    } else if (e.touches.length === 0) {
      gestureRef.current.mode = 'none';
    }
  };

  const resetPinchZoom = () => {
    setScale(1);
    setPan({ x: 0, y: 0 });
  };

  const isZoomed = scale > 1.02;

  useEffect(() => {
    onZoomStateChange?.(isZoomed);
  }, [isZoomed, onZoomStateChange]);

  return (
    <div
      ref={containerRef}
      data-lc-pinch-zoomed={isZoomed ? 'true' : 'false'}
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
      onTouchCancel={handleTouchEnd}
      style={{ touchAction: isZoomed ? 'none' : 'pan-y' }}
      className="relative flex-1 flex flex-col min-w-0"
    >
      <div
        style={{
          transform: isZoomed
            ? `translate3d(${pan.x}px, ${pan.y}px, 0) scale(${scale})`
            : undefined,
          transformOrigin: '0 0',
          transition: gestureRef.current.mode === 'none' ? 'transform 120ms ease-out' : 'none',
        }}
        className="flex-1 flex flex-col min-w-0"
      >
        {children}
      </div>

      {isZoomed && (
        <button
          type="button"
          onClick={resetPinchZoom}
          className="fixed bottom-20 right-4 z-40 inline-flex items-center gap-1.5 px-3 py-2 rounded-full bg-[var(--lc-accent)] text-white text-xs font-semibold shadow-lg hover:bg-[var(--lc-accent-hover)] transition-colors"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          <span>Reset Zoom ({scale.toFixed(1)}x)</span>
        </button>
      )}
    </div>
  );
}
