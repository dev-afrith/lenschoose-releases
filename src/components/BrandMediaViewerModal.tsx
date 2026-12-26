import { App as CapApp } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  Film,
  Image as ImageIcon,
  Loader2,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  formatMediaBytes,
  resolveBrandMediaSource,
  type ResolvedMediaSource,
} from '../lib/brandMediaStorage';
import type { BrandMediaItem, BrandMediaType } from '../types/lenschoose';

interface BrandMediaViewerModalProps {
  brandName: string;
  mode: BrandMediaType;
  items: BrandMediaItem[];
  onClose: () => void;
}

const MIN_ZOOM = 1;
const MAX_IMG_ZOOM = 4;
const MAX_VIDEO_ZOOM = 3;

function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${s < 10 ? '0' : ''}${s}`;
}

function ViewerStripThumb({ item, mode }: { item: BrandMediaItem; mode: BrandMediaType }) {
  const [thumbUrl, setThumbUrl] = useState<string | null>(null);
  useEffect(() => {
    if (mode !== 'image') return;
    let active = true;
    let cleanup = () => {};
    void resolveBrandMediaSource(item)
      .then((res) => {
        if (!active) {
          res.revoke();
          return;
        }
        cleanup = res.revoke;
        setThumbUrl(res.url);
      })
      .catch(() => {});
    return () => {
      active = false;
      cleanup();
    };
  }, [item.id, item.storagePath, mode]);

  if (mode === 'image' && thumbUrl) {
    return <img src={thumbUrl} alt="" className="w-6 h-6 rounded object-cover shrink-0 bg-slate-800" />;
  }
  return mode === 'image' ? (
    <ImageIcon className="w-3.5 h-3.5 shrink-0" />
  ) : (
    <Film className="w-3.5 h-3.5 shrink-0" />
  );
}

export function BrandMediaViewerModal({
  brandName,
  mode,
  items,
  onClose,
}: BrandMediaViewerModalProps) {
  const [selectedId, setSelectedId] = useState<string | null>(items[0]?.id ?? null);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [controlsVisible, setControlsVisible] = useState(true);

  // Resolved URL state (released strictly on item change/unmount)
  const [resolvedUrl, setResolvedUrl] = useState<string | null>(null);
  const [imageReady, setImageReady] = useState(false);
  const [loadingSource, setLoadingSource] = useState(false);
  const [sourceError, setSourceError] = useState<string | null>(null);
  const [retrySeq, setRetrySeq] = useState(0);
  const activeSourceRef = useRef<ResolvedMediaSource | null>(null);
  const swipeNavStartRef = useRef<{ x: number; y: number } | null>(null);
  const selectorStripRef = useRef<HTMLDivElement | null>(null);
  const itemBtnRefs = useRef<Map<string, HTMLButtonElement>>(new Map());

  // Zoom / Pan state (shared pattern for both image & video)
  const [scale, setScale] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const pinchStartDistRef = useRef<number | null>(null);
  const pinchStartScaleRef = useRef<number>(1);
  const dragStartRef = useRef<{ x: number; y: number; ox: number; oy: number } | null>(null);
  const lastTapRef = useRef<number>(0);

  // Video playback state (NEVER autoplay, NEVER muted by default)
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [isBuffering, setIsBuffering] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [videoEnded, setVideoEnded] = useState(false);
  const renewalCountRef = useRef(0);
  const renewingRef = useRef(false);
  const pendingRestoreRef = useRef<{
    time: number;
    shouldPlay: boolean;
    muted: boolean;
    volume: number;
  } | null>(null);
  const expiresAtMsRef = useRef<number | null>(null);

  const selectedIndex = items.findIndex((i) => i.id === selectedId);
  const safeIndex = selectedIndex >= 0 ? selectedIndex : 0;
  const selectedItem = items[safeIndex] ?? null;
  const maxZoom = mode === 'image' ? MAX_IMG_ZOOM : MAX_VIDEO_ZOOM;

  const goPrev = useCallback(() => {
    if (items.length <= 1) return;
    const prevIdx = (safeIndex - 1 + items.length) % items.length;
    setSelectedId(items[prevIdx].id);
  }, [items, safeIndex]);

  const goNext = useCallback(() => {
    if (items.length <= 1) return;
    const nextIdx = (safeIndex + 1) % items.length;
    setSelectedId(items[nextIdx].id);
  }, [items, safeIndex]);

  // Auto-scroll selected item into view in bottom horizontal selector bar
  useEffect(() => {
    if (!selectedItem) return;
    const btn = itemBtnRefs.current.get(selectedItem.id);
    if (btn) {
      btn.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
    }
  }, [selectedItem?.id]);

  // Keep selectedId valid if items update in real time while staff views
  useEffect(() => {
    if (items.length === 0) {
      setSelectedId(null);
    } else if (!selectedId || !items.some((i) => i.id === selectedId)) {
      setSelectedId(items[0].id);
    }
  }, [items, selectedId]);

  const stopAndReleaseVideo = useCallback(() => {
    const vid = videoRef.current;
    if (!vid) return;
    try {
      vid.pause();
      vid.currentTime = 0;
      vid.removeAttribute('src');
      vid.load();
    } catch {
      // ignore
    }
    setIsPlaying(false);
    setIsBuffering(false);
    setCurrentTime(0);
    setDuration(0);
    setVideoEnded(false);
  }, []);

  const releaseActiveSource = useCallback(() => {
    if (activeSourceRef.current) {
      try {
        activeSourceRef.current.revoke();
      } catch {
        // ignore
      }
      activeSourceRef.current = null;
    }
  }, []);

  // Resolve media URL whenever selected item or retry counter changes
  useEffect(() => {
    let cancelled = false;
    stopAndReleaseVideo();
    releaseActiveSource();
    setResolvedUrl(null);
    setImageReady(false);
    setSourceError(null);
    setScale(1);
    setOffset({ x: 0, y: 0 });

    if (!selectedItem) {
      setLoadingSource(false);
      return;
    }

    setLoadingSource(true);
    renewalCountRef.current = 0;
    renewingRef.current = false;
    pendingRestoreRef.current = null;
    expiresAtMsRef.current = null;
    void resolveBrandMediaSource(selectedItem)
      .then((res) => {
        if (cancelled) {
          res.revoke();
          return;
        }
        activeSourceRef.current = res;
        expiresAtMsRef.current = res.expiresAtMs ?? null;
        setResolvedUrl(res.url);
        setLoadingSource(false);
      })
      .catch((err) => {
        if (cancelled) return;
        setSourceError(
          err instanceof Error ? err.message : 'Unable to load media. Please try again.',
        );
        setLoadingSource(false);
      });

    return () => {
      cancelled = true;
      stopAndReleaseVideo();
      releaseActiveSource();
    };
  }, [selectedItem?.id, selectedItem?.storagePath, retrySeq, stopAndReleaseVideo, releaseActiveSource]);

  // Pause video immediately when app moves to background or tab hides
  useEffect(() => {
    if (mode !== 'video') return;
    const pauseVideo = () => {
      const vid = videoRef.current;
      if (vid && !vid.paused) {
        vid.pause();
        setIsPlaying(false);
      }
    };
    const handleVisibility = () => {
      if (document.hidden) pauseVideo();
    };
    document.addEventListener('visibilitychange', handleVisibility);

    let appStateHandle: { remove: () => Promise<void> } | null = null;
    if (Capacitor.isNativePlatform()) {
      void CapApp.addListener('appStateChange', ({ isActive }) => {
        if (!isActive) pauseVideo();
      }).then((h) => {
        appStateHandle = h;
      });
    }

    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      if (appStateHandle) {
        void appStateHandle.remove();
      }
    };
  }, [mode]);

  // Lock body scroll while modal is open & handle Escape key
  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (isFullscreen) {
          setIsFullscreen(false);
        } else {
          stopAndReleaseVideo();
          releaseActiveSource();
          onClose();
        }
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleKey);
    };
  }, [isFullscreen, onClose, stopAndReleaseVideo, releaseActiveSource]);

  const handleClose = () => {
    stopAndReleaseVideo();
    releaseActiveSource();
    onClose();
  };

  const clampOffset = (x: number, y: number, targetScale: number) => {
    if (!Number.isFinite(targetScale) || targetScale <= 1.01) {
      return { x: 0, y: 0 };
    }
    const maxX = Math.max(0, ((window.innerWidth || 360) * (targetScale - 1)) / 2);
    const maxY = Math.max(0, ((window.innerHeight || 640) * (targetScale - 1)) / 2);
    return {
      x: Number.isFinite(x) ? Math.max(-maxX, Math.min(maxX, x)) : 0,
      y: Number.isFinite(y) ? Math.max(-maxY, Math.min(maxY, y)) : 0,
    };
  };

  const applyScale = (next: number) => {
    if (!Number.isFinite(next)) return;
    const clamped = Math.max(MIN_ZOOM, Math.min(maxZoom, Number(next.toFixed(2))));
    setScale(clamped);
    if (clamped <= 1) {
      setOffset({ x: 0, y: 0 });
    } else {
      setOffset((prev) => clampOffset(prev.x, prev.y, clamped));
    }
  };

  const resetZoom = () => {
    setScale(1);
    setOffset({ x: 0, y: 0 });
  };

  const getTouchDistance = (touches: React.TouchList) => {
    if (touches.length < 2) return 0;
    const dx = touches[0].clientX - touches[1].clientX;
    const dy = touches[0].clientY - touches[1].clientY;
    const dist = Math.hypot(dx, dy);
    return Number.isFinite(dist) ? dist : 0;
  };

  const handleTouchStart = (e: React.TouchEvent) => {
    e.stopPropagation();
    if (e.touches.length === 2) {
      const dist = getTouchDistance(e.touches);
      pinchStartDistRef.current = dist >= 1 ? dist : null;
      pinchStartScaleRef.current = Number.isFinite(scale) ? scale : 1;
      dragStartRef.current = null;
    } else if (e.touches.length === 1) {
      const now = Date.now();
      if (now - lastTapRef.current < 280) {
        if (scale > 1.05) resetZoom();
        else applyScale(mode === 'image' ? 2.5 : 2);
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
        swipeNavStartRef.current = null;
      } else if (items.length > 1) {
        swipeNavStartRef.current = {
          x: e.touches[0].clientX,
          y: e.touches[0].clientY,
        };
      }
    }
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    e.stopPropagation();
    if (e.touches.length === 2 && pinchStartDistRef.current && pinchStartDistRef.current >= 1) {
      e.preventDefault();
      const dist = getTouchDistance(e.touches);
      if (dist >= 1) {
        applyScale(pinchStartScaleRef.current * (dist / pinchStartDistRef.current));
      }
    } else if (e.touches.length === 1 && dragStartRef.current && scale > 1) {
      e.preventDefault();
      const dx = e.touches[0].clientX - dragStartRef.current.x;
      const dy = e.touches[0].clientY - dragStartRef.current.y;
      setOffset(clampOffset(dragStartRef.current.ox + dx, dragStartRef.current.oy + dy, scale));
    }
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    e.stopPropagation();
    if (e.touches.length < 2) pinchStartDistRef.current = null;
    if (e.touches.length === 0) {
      if (swipeNavStartRef.current && scale <= 1.05 && items.length > 1) {
        const endTouch = e.changedTouches[0];
        if (endTouch) {
          const dx = endTouch.clientX - swipeNavStartRef.current.x;
          const dy = endTouch.clientY - swipeNavStartRef.current.y;
          if (Math.abs(dx) > 55 && Math.abs(dx) > Math.abs(dy) * 1.4) {
            if (dx < 0) goNext();
            else goPrev();
          }
        }
      }
      swipeNavStartRef.current = null;
      dragStartRef.current = null;
    } else if (e.touches.length === 1 && scale > 1) {
      swipeNavStartRef.current = null;
      dragStartRef.current = {
        x: e.touches[0].clientX,
        y: e.touches[0].clientY,
        ox: offset.x,
        oy: offset.y,
      };
    }
  };

  const handleMouseDown = (e: React.MouseEvent) => {
    if (scale <= 1) return;
    dragStartRef.current = { x: e.clientX, y: e.clientY, ox: offset.x, oy: offset.y };
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    if (!dragStartRef.current || scale <= 1) return;
    setOffset({
      x: dragStartRef.current.ox + (e.clientX - dragStartRef.current.x),
      y: dragStartRef.current.oy + (e.clientY - dragStartRef.current.y),
    });
  };

  const handleMouseUp = () => {
    dragStartRef.current = null;
  };

  const renewVideoUrl = useCallback(
    async (reason: 'proactive' | 'error'): Promise<boolean> => {
      if (mode !== 'video' || !selectedItem) return false;
      if (renewingRef.current) return false;
      // Cap automatic renewals to prevent infinite retry loops or excessive Firebase reads
      if (reason === 'error' && renewalCountRef.current >= 2) return false;
      if (reason === 'proactive' && renewalCountRef.current >= 6) return false;

      renewingRef.current = true;
      renewalCountRef.current += 1;

      const vid = videoRef.current;
      const snapshot = {
        time: vid && Number.isFinite(vid.currentTime) ? vid.currentTime : currentTime,
        shouldPlay: vid ? !vid.paused && !vid.ended : isPlaying,
        muted: vid ? vid.muted : isMuted,
        volume: vid && Number.isFinite(vid.volume) ? vid.volume : 1,
      };

      try {
        const nextSource = await resolveBrandMediaSource(selectedItem);
        releaseActiveSource();
        activeSourceRef.current = nextSource;
        expiresAtMsRef.current = nextSource.expiresAtMs ?? null;
        pendingRestoreRef.current = snapshot;
        setSourceError(null);
        setResolvedUrl(nextSource.url);
        return true;
      } catch (err) {
        if (reason === 'error') {
          setSourceError(
            err instanceof Error
              ? err.message
              : 'Access expired or revoked. Please retry or check staff permissions.',
          );
        }
        return false;
      } finally {
        renewingRef.current = false;
      }
    },
    [mode, selectedItem, currentTime, isPlaying, isMuted, releaseActiveSource],
  );

  // Proactively renew signed video URL 30s before expiration when playback is active
  useEffect(() => {
    if (mode !== 'video' || !resolvedUrl) return;
    const checkExpiry = () => {
      const exp = expiresAtMsRef.current;
      if (!exp || renewingRef.current) return;
      if (Date.now() >= exp - 30_000) {
        void renewVideoUrl('proactive');
      }
    };
    const timer = window.setInterval(checkExpiry, 15_000);
    return () => window.clearInterval(timer);
  }, [mode, resolvedUrl, renewVideoUrl]);

  const togglePlay = async () => {
    const vid = videoRef.current;
    if (!vid || !resolvedUrl) return;
    if (vid.paused || vid.ended) {
      if (vid.ended) {
        vid.currentTime = 0;
        setVideoEnded(false);
      }
      try {
        await vid.play();
        setIsPlaying(true);
      } catch {
        setSourceError('Unable to play this video. Tap Retry to try again.');
      }
    } else {
      vid.pause();
      setIsPlaying(false);
    }
  };

  const seekBy = (deltaSeconds: number) => {
    const vid = videoRef.current;
    if (!vid || !Number.isFinite(vid.duration)) return;
    vid.currentTime = Math.max(0, Math.min(vid.duration, vid.currentTime + deltaSeconds));
    setCurrentTime(vid.currentTime);
    setVideoEnded(false);
  };

  const handleReplay = async () => {
    const vid = videoRef.current;
    if (!vid) return;
    vid.currentTime = 0;
    setVideoEnded(false);
    try {
      await vid.play();
      setIsPlaying(true);
    } catch {
      setIsPlaying(false);
    }
  };

  const toggleMute = () => {
    const vid = videoRef.current;
    const next = !isMuted;
    setIsMuted(next);
    if (vid) vid.muted = next;
  };

  const titleLabel = mode === 'image' ? 'Images' : 'Videos';

  const modalContent = (
    <div
      data-no-tab-swipe="true"
      data-no-pinch-zoom="true"
      className="fixed inset-0 z-50 bg-black/95 flex flex-col select-none touch-none"
      role="dialog"
      aria-modal="true"
      aria-label={`${brandName} ${titleLabel}`}
      onClick={(e) => e.stopPropagation()}
      onTouchStart={(e) => e.stopPropagation()}
      onTouchMove={(e) => e.stopPropagation()}
      onTouchEnd={(e) => e.stopPropagation()}
      onTouchCancel={(e) => e.stopPropagation()}
    >
      {/* Top Bar */}
      {controlsVisible && (
      <div className="flex items-center justify-between gap-2 px-3 py-2.5 sm:px-5 border-b border-slate-800 bg-slate-950/90 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          {mode === 'image' ? (
            <ImageIcon className="w-4 h-4 text-sky-400 shrink-0" />
          ) : (
            <Film className="w-4 h-4 text-sky-400 shrink-0" />
          )}
          <div className="min-w-0">
            <div className="text-xs sm:text-sm font-semibold text-white truncate">
              {brandName} — {titleLabel} ({items.length})
            </div>
            {selectedItem && (
              <div className="text-[10px] sm:text-xs text-slate-400 truncate">
                {selectedItem.title} · {formatMediaBytes(selectedItem.sizeBytes)}
              </div>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {selectedItem && (
            <div className="hidden sm:inline-flex items-center gap-1 bg-slate-900 border border-slate-700 rounded-lg p-0.5">
              <button
                type="button"
                disabled={scale <= MIN_ZOOM}
                onClick={() => applyScale(scale - 0.5)}
                aria-label="Zoom out"
                className="p-1.5 rounded text-white hover:bg-slate-800 disabled:opacity-40"
              >
                <ZoomOut className="w-4 h-4" />
              </button>
              <span className="px-1.5 text-[11px] font-mono text-slate-200 min-w-[42px] text-center">
                {Math.round(scale * 100)}%
              </span>
              <button
                type="button"
                disabled={scale >= maxZoom}
                onClick={() => applyScale(scale + 0.5)}
                aria-label="Zoom in"
                className="p-1.5 rounded text-white hover:bg-slate-800 disabled:opacity-40"
              >
                <ZoomIn className="w-4 h-4" />
              </button>
              <button
                type="button"
                disabled={scale === 1}
                onClick={resetZoom}
                aria-label="Reset zoom"
                className="p-1.5 rounded text-white hover:bg-slate-800 disabled:opacity-40"
              >
                <RotateCcw className="w-4 h-4" />
              </button>
            </div>
          )}

          {selectedItem && (
            <button
              type="button"
              onClick={() => setIsFullscreen((v) => !v)}
              aria-label={isFullscreen ? 'Exit full screen' : 'Enter full screen'}
              className="p-2 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-white"
            >
              {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
            </button>
          )}

          <button
            type="button"
            onClick={handleClose}
            aria-label="Close media viewer"
            className="inline-flex items-center gap-1 px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-600 text-xs font-semibold text-white"
          >
            <X className="w-4 h-4" />
            <span className="hidden sm:inline">Close</span>
          </button>
        </div>
      </div>
      )}

      {/* Main Viewport */}
      <div
        className="flex-1 min-h-0 flex items-center justify-center overflow-hidden touch-none relative bg-black"
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onMouseLeave={handleMouseUp}
        onDoubleClick={() =>
          scale > 1.05 ? resetZoom() : applyScale(mode === 'image' ? 2.5 : 2)
        }
        onClick={() => {
          if (mode === 'image' && scale <= 1.05) {
            setControlsVisible((v) => !v);
          }
        }}
      >
        {items.length === 0 ? (
          <div className="text-center p-8 space-y-2 max-w-sm">
            {mode === 'image' ? (
              <ImageIcon className="w-10 h-10 text-slate-500 mx-auto" />
            ) : (
              <Film className="w-10 h-10 text-slate-500 mx-auto" />
            )}
            <p className="text-sm font-semibold text-slate-200">
              No {titleLabel.toLowerCase()} assigned to {brandName}.
            </p>
            <p className="text-xs text-slate-400">
              Admins can add {titleLabel.toLowerCase()} in Settings &gt; Brand Management.
            </p>
          </div>
        ) : loadingSource ? (
          <div className="flex flex-col items-center gap-2 text-slate-300">
            <Loader2 className="w-7 h-7 animate-spin text-sky-400" />
            <span className="text-xs">Loading {mode}...</span>
          </div>
        ) : sourceError ? (
          <div className="text-center p-6 max-w-sm space-y-3">
            <AlertTriangle className="w-8 h-8 text-amber-400 mx-auto" />
            <p className="text-xs sm:text-sm text-slate-200">{sourceError}</p>
            <button
              type="button"
              onClick={() => setRetrySeq((n) => n + 1)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-sky-600 hover:bg-sky-500 text-xs font-semibold text-white"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Retry
            </button>
          </div>
        ) : mode === 'image' && resolvedUrl && selectedItem ? (
          <div className="w-full h-full flex items-center justify-center relative overflow-hidden">
            {!imageReady && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-slate-300 z-10 pointer-events-none">
                <Loader2 className="w-7 h-7 animate-spin text-sky-400" />
                <span className="text-xs">Loading image...</span>
              </div>
            )}
            <img
              src={resolvedUrl}
              alt={selectedItem.title}
              draggable={false}
              onLoad={(e) => {
                const imgEl = e.currentTarget;
                if (typeof imgEl.decode === 'function') {
                  void imgEl.decode().then(
                    () => setImageReady(true),
                    () => setImageReady(true),
                  );
                } else {
                  setImageReady(true);
                }
              }}
              onError={() => {
                setImageReady(false);
                setSourceError('Failed to display image. It may be corrupted or unsupported.');
              }}
              style={{
                transform: `translate3d(${offset.x}px, ${offset.y}px, 0) scale(${scale})`,
                transformOrigin: 'center center',
                willChange: 'transform',
                transition:
                  dragStartRef.current || pinchStartDistRef.current
                    ? 'none'
                    : 'transform 160ms ease-out, opacity 150ms ease-out',
              }}
              className={`max-w-full max-h-full object-contain ${
                imageReady ? 'opacity-100' : 'opacity-0'
              } ${scale > 1 ? 'cursor-grab active:cursor-grabbing' : 'cursor-zoom-in'}`}
            />
            {items.length > 1 && (
              <>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    goPrev();
                  }}
                  aria-label="Previous image"
                  className="absolute left-2 sm:left-4 top-1/2 -translate-y-1/2 p-2 rounded-full bg-slate-900/80 hover:bg-slate-800 border border-slate-700 text-white z-20"
                >
                  <ChevronLeft className="w-5 h-5" />
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    goNext();
                  }}
                  aria-label="Next image"
                  className="absolute right-2 sm:right-4 top-1/2 -translate-y-1/2 p-2 rounded-full bg-slate-900/80 hover:bg-slate-800 border border-slate-700 text-white z-20"
                >
                  <ChevronRight className="w-5 h-5" />
                </button>
                <div className="absolute bottom-2 left-1/2 -translate-x-1/2 px-2.5 py-0.5 rounded-full bg-slate-900/80 border border-slate-700 text-[11px] font-mono text-slate-200 z-20 pointer-events-none">
                  {safeIndex + 1} / {items.length}
                </div>
              </>
            )}
          </div>
        ) : mode === 'video' && resolvedUrl ? (
          <div className="w-full h-full flex items-center justify-center overflow-hidden relative">
            <video
              ref={videoRef}
              src={resolvedUrl}
              playsInline
              preload="metadata"
              muted={isMuted}
              onClick={() => {
                if (scale <= 1) void togglePlay();
              }}
              onPlay={() => {
                setIsPlaying(true);
                setVideoEnded(false);
              }}
              onPause={() => setIsPlaying(false)}
              onWaiting={() => setIsBuffering(true)}
              onCanPlay={() => setIsBuffering(false)}
              onLoadedMetadata={(e) => {
                const el = e.currentTarget;
                setDuration(Number.isFinite(el.duration) ? el.duration : 0);
                setIsBuffering(false);
                if (pendingRestoreRef.current) {
                  const snap = pendingRestoreRef.current;
                  pendingRestoreRef.current = null;
                  el.volume = Math.max(0, Math.min(1, snap.volume));
                  el.muted = snap.muted;
                  if (snap.time > 0 && Number.isFinite(el.duration)) {
                    el.currentTime = Math.min(snap.time, el.duration);
                  }
                  if (snap.shouldPlay) {
                    void el.play().then(
                      () => setIsPlaying(true),
                      () => setIsPlaying(false),
                    );
                  }
                }
              }}
              onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
              onEnded={() => {
                setIsPlaying(false);
                setVideoEnded(true);
              }}
              onError={() => {
                setIsBuffering(false);
                const exp = expiresAtMsRef.current;
                const nearOrPastExpiry = Boolean(exp && Date.now() >= exp - 15_000);
                if (nearOrPastExpiry && renewalCountRef.current < 2) {
                  void renewVideoUrl('error');
                  return;
                }
                setIsPlaying(false);
                setSourceError('Playback error. Ensure video uses MP4 (H.264 / AAC-LC) format.');
              }}
              style={{
                transform: `translate3d(${offset.x}px, ${offset.y}px, 0) scale(${scale})`,
                transition:
                  dragStartRef.current || pinchStartDistRef.current
                    ? 'none'
                    : 'transform 160ms ease-out',
              }}
              className="max-w-full max-h-full object-contain"
            />
            {isBuffering && (
              <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                <Loader2 className="w-9 h-9 animate-spin text-sky-400 drop-shadow" />
              </div>
            )}
          </div>
        ) : null}
      </div>

      {/* Video Controls Bar (always accessible outside transformed video container) */}
      {mode === 'video' && resolvedUrl && !sourceError && selectedItem && (
        <div className="px-3 py-2.5 sm:px-5 bg-slate-950/95 border-t border-slate-800 space-y-2 shrink-0">
          <div className="flex items-center gap-2">
            <span className="text-[11px] font-mono text-slate-300 w-10 text-right shrink-0">
              {formatTime(currentTime)}
            </span>
            <input
              type="range"
              aria-label="Seek video"
              min={0}
              max={duration > 0 ? duration : 1}
              step={0.1}
              value={Math.min(currentTime, duration > 0 ? duration : 1)}
              onChange={(e) => {
                const t = Number(e.target.value);
                if (videoRef.current) videoRef.current.currentTime = t;
                setCurrentTime(t);
              }}
              className="flex-1 accent-sky-500 h-1.5"
            />
            <span className="text-[11px] font-mono text-slate-300 w-10 shrink-0">
              {formatTime(duration)}
            </span>
          </div>

          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => void togglePlay()}
                aria-label={isPlaying ? 'Pause video' : 'Play video'}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-xs font-semibold text-white"
              >
                {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
                <span>{videoEnded ? 'Replay' : isPlaying ? 'Pause' : 'Play'}</span>
              </button>
              <button
                type="button"
                onClick={() => seekBy(-10)}
                aria-label="Seek backward 10 seconds"
                className="p-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-white"
              >
                <SkipBack className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => seekBy(10)}
                aria-label="Seek forward 10 seconds"
                className="p-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-white"
              >
                <SkipForward className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => void handleReplay()}
                aria-label="Replay video"
                className="p-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-white"
              >
                <RotateCcw className="w-4 h-4" />
              </button>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={toggleMute}
                aria-label={isMuted ? 'Unmute video' : 'Mute video'}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-white"
              >
                {isMuted ? (
                  <VolumeX className="w-4 h-4 text-amber-400" />
                ) : (
                  <Volume2 className="w-4 h-4 text-emerald-400" />
                )}
                <span className="hidden sm:inline">{isMuted ? 'Muted' : 'Sound On'}</span>
              </button>
              {scale > 1 && (
                <button
                  type="button"
                  onClick={resetZoom}
                  className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-[11px] font-semibold text-white"
                >
                  Reset Zoom
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Mobile Zoom Strip */}
      {selectedItem && (
        <div className="flex sm:hidden items-center justify-center gap-2 py-1.5 bg-slate-950 border-t border-slate-800 shrink-0">
          <button
            type="button"
            disabled={scale <= MIN_ZOOM}
            onClick={() => applyScale(scale - 0.5)}
            className="p-1.5 rounded bg-slate-900 text-white disabled:opacity-40"
            aria-label="Zoom out"
          >
            <ZoomOut className="w-4 h-4" />
          </button>
          <span className="text-[11px] font-mono text-slate-200 min-w-[44px] text-center">
            {Math.round(scale * 100)}%
          </span>
          <button
            type="button"
            disabled={scale >= maxZoom}
            onClick={() => applyScale(scale + 0.5)}
            className="p-1.5 rounded bg-slate-900 text-white disabled:opacity-40"
            aria-label="Zoom in"
          >
            <ZoomIn className="w-4 h-4" />
          </button>
          <button
            type="button"
            disabled={scale === 1}
            onClick={resetZoom}
            className="p-1.5 rounded bg-slate-900 text-white disabled:opacity-40"
            aria-label="Reset zoom"
          >
            <RotateCcw className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Item Selector Strip (explicitly touch-pan-x so horizontal scroll works on Android WebView!) */}
      {controlsVisible && !isFullscreen && items.length > 1 && (
        <div
          ref={selectorStripRef}
          onTouchStart={(e) => e.stopPropagation()}
          onTouchMove={(e) => e.stopPropagation()}
          onTouchEnd={(e) => e.stopPropagation()}
          onTouchCancel={(e) => e.stopPropagation()}
          style={{ touchAction: 'pan-x', WebkitOverflowScrolling: 'touch' }}
          className="flex items-center gap-2 px-3 py-2 bg-slate-950 border-t border-slate-800 overflow-x-auto overflow-y-hidden touch-pan-x shrink-0"
        >
          {items.map((item, idx) => {
            const active = item.id === selectedItem?.id;
            return (
              <button
                key={item.id}
                ref={(el) => {
                  if (el) itemBtnRefs.current.set(item.id, el);
                  else itemBtnRefs.current.delete(item.id);
                }}
                type="button"
                onClick={() => setSelectedId(item.id)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                  active
                    ? 'bg-sky-600/20 border-sky-400 text-white'
                    : 'bg-slate-900 border-slate-700 text-slate-300 hover:bg-slate-800'
                }`}
              >
                {
                  <ViewerStripThumb item={item} mode={mode} />
                }
                <span className="max-w-[160px] truncate">{item.title || `${titleLabel} ${idx + 1}`}</span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modalContent, document.body) : modalContent;
}
