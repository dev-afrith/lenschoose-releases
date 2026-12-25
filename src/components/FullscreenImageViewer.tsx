import { RotateCcw, X, ZoomIn, ZoomOut } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

interface FullscreenImageViewerProps {
  title: string;
  subtitle?: string;
  imageUrl: string;
  onClose: () => void;
}

const MIN_IMG_ZOOM = 1;
const MAX_IMG_ZOOM = 4;

export function FullscreenImageViewer({
  title,
  subtitle,
  imageUrl,
  onClose,
}: FullscreenImageViewerProps) {
  const [scale, setScale] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const pinchStartDistRef = useRef<number | null>(null);
  const pinchStartScaleRef = useRef<number>(1);
  const dragStartRef = useRef<{ x: number; y: number; ox: number; oy: number } | null>(null);
  const lastTapRef = useRef<number>(0);

  // Reset zoom whenever image changes
  useEffect(() => {
    setScale(1);
    setOffset({ x: 0, y: 0 });
  }, [imageUrl]);

  // Prevent background scrolling while viewer is open
  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [onClose]);

  const applyScale = (next: number) => {
    const clamped = Math.max(MIN_IMG_ZOOM, Math.min(MAX_IMG_ZOOM, Number(next.toFixed(2))));
    setScale(clamped);
    if (clamped <= 1) {
      setOffset({ x: 0, y: 0 });
    }
  };

  const resetZoom = () => {
    setScale(1);
    setOffset({ x: 0, y: 0 });
  };

  const getTouchDistance = (touches: React.TouchList) => {
    const dx = touches[0].clientX - touches[1].clientX;
    const dy = touches[0].clientY - touches[1].clientY;
    return Math.hypot(dx, dy);
  };

  const handleTouchStart = (e: React.TouchEvent) => {
    if (e.touches.length === 2) {
      pinchStartDistRef.current = getTouchDistance(e.touches);
      pinchStartScaleRef.current = scale;
      dragStartRef.current = null;
    } else if (e.touches.length === 1) {
      const now = Date.now();
      if (now - lastTapRef.current < 280) {
        // Double-tap zoom toggle
        if (scale > 1.05) {
          resetZoom();
        } else {
          applyScale(2.5);
        }
        lastTapRef.current = 0;
        return;
      }
      lastTapRef.current = now;

      if (scale > 1) {
        dragStartRef.current = {
          x: e.touches[0].clientX,
          y: e.touches[0].clientY,
          ox: offset.x,
          oy: offset.y,
        };
      }
    }
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    if (e.touches.length === 2 && pinchStartDistRef.current) {
      e.preventDefault();
      const dist = getTouchDistance(e.touches);
      const next = pinchStartScaleRef.current * (dist / pinchStartDistRef.current);
      applyScale(next);
    } else if (e.touches.length === 1 && dragStartRef.current && scale > 1) {
      e.preventDefault();
      const dx = e.touches[0].clientX - dragStartRef.current.x;
      const dy = e.touches[0].clientY - dragStartRef.current.y;
      setOffset({ x: dragStartRef.current.ox + dx, y: dragStartRef.current.oy + dy });
    }
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    if (e.touches.length < 2) {
      pinchStartDistRef.current = null;
    }
    if (e.touches.length === 0) {
      dragStartRef.current = null;
    }
  };

  const handleMouseDown = (e: React.MouseEvent) => {
    if (scale <= 1) return;
    dragStartRef.current = { x: e.clientX, y: e.clientY, ox: offset.x, oy: offset.y };
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    if (!dragStartRef.current || scale <= 1) return;
    const dx = e.clientX - dragStartRef.current.x;
    const dy = e.clientY - dragStartRef.current.y;
    setOffset({ x: dragStartRef.current.ox + dx, y: dragStartRef.current.oy + dy });
  };

  const handleMouseUp = () => {
    dragStartRef.current = null;
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/95 flex flex-col justify-between p-3 sm:p-6 select-none"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={onClose}
    >
      {/* Top Bar: Zoom Controls + Close */}
      <div
        className="flex items-center justify-between gap-2 z-50"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="inline-flex items-center gap-1.5 bg-slate-900/90 border border-slate-700 rounded-xl p-1">
          <button
            type="button"
            disabled={scale <= MIN_IMG_ZOOM}
            onClick={() => applyScale(scale - 0.5)}
            aria-label="Zoom out image"
            className="p-2 rounded-lg text-white hover:bg-slate-800 disabled:opacity-40"
          >
            <ZoomOut className="w-4 h-4" />
          </button>
          <span className="px-2 text-xs font-mono text-slate-200 min-w-[48px] text-center">
            {Math.round(scale * 100)}%
          </span>
          <button
            type="button"
            disabled={scale >= MAX_IMG_ZOOM}
            onClick={() => applyScale(scale + 0.5)}
            aria-label="Zoom in image"
            className="p-2 rounded-lg text-white hover:bg-slate-800 disabled:opacity-40"
          >
            <ZoomIn className="w-4 h-4" />
          </button>
          <button
            type="button"
            disabled={scale === 1}
            onClick={resetZoom}
            aria-label="Reset image zoom"
            className="p-2 rounded-lg text-white hover:bg-slate-800 disabled:opacity-40"
          >
            <RotateCcw className="w-4 h-4" />
          </button>
        </div>

        <button
          type="button"
          onClick={onClose}
          aria-label="Close full screen image"
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-900/90 hover:bg-slate-800 border border-slate-700 text-xs font-semibold text-white transition-colors"
        >
          <X className="w-4 h-4" />
          Close
        </button>
      </div>

      {/* Image Canvas */}
      <div
        className="flex-1 flex items-center justify-center overflow-hidden touch-none my-2"
        onClick={(e) => e.stopPropagation()}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onMouseLeave={handleMouseUp}
        onDoubleClick={() => (scale > 1.05 ? resetZoom() : applyScale(2.5))}
      >
        <img
          src={imageUrl}
          alt={title}
          referrerPolicy="no-referrer"
          draggable={false}
          style={{
            transform: `translate3d(${offset.x}px, ${offset.y}px, 0) scale(${scale})`,
            transition: dragStartRef.current || pinchStartDistRef.current ? 'none' : 'transform 160ms ease-out',
          }}
          className={`max-w-full max-h-full object-contain rounded-lg ${
            scale > 1 ? 'cursor-grab active:cursor-grabbing' : 'cursor-zoom-in'
          }`}
        />
      </div>

      {/* Caption */}
      <div className="text-center max-w-2xl mx-auto z-50" onClick={(e) => e.stopPropagation()}>
        <h2 className="font-display text-base sm:text-lg font-semibold text-white">{title}</h2>
        {subtitle && <p className="mt-0.5 text-xs sm:text-sm text-slate-300">{subtitle}</p>}
      </div>
    </div>
  );
}
