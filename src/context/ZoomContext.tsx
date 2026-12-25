import React, { createContext, useContext, useEffect, useState } from 'react';

const STORAGE_KEY = 'lenschoose_zoom';
export const MIN_ZOOM = 80;
export const MAX_ZOOM = 150;
export const ZOOM_STEP = 10;
export const DEFAULT_ZOOM = 100;

interface ZoomContextValue {
  zoom: number;
  setZoom: (zoom: number) => void;
  zoomIn: () => void;
  zoomOut: () => void;
  resetZoom: () => void;
}

const ZoomContext = createContext<ZoomContextValue | null>(null);

function clampZoom(value: number): number {
  const snapped = Math.round(value / ZOOM_STEP) * ZOOM_STEP;
  return Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, snapped));
}

export function ZoomProvider({ children }: { children: React.ReactNode }) {
  const [zoom, setZoomState] = useState<number>(() => {
    try {
      const saved = window.localStorage.getItem(STORAGE_KEY);
      if (saved) {
        const parsed = Number(saved);
        if (Number.isFinite(parsed)) {
          return clampZoom(parsed);
        }
      }
    } catch {
      // Ignore storage read errors
    }
    return DEFAULT_ZOOM;
  });

  useEffect(() => {
    const scale = zoom / 100;
    document.documentElement.style.setProperty('--lc-zoom', String(scale));
    // Keep root html font-size at 16px so fixed top header and bottom navigation never scale out of bounds.
    document.documentElement.style.fontSize = '16px';
    try {
      window.localStorage.setItem(STORAGE_KEY, String(zoom));
    } catch {
      // Ignore storage write errors
    }
  }, [zoom]);

  const setZoom = (next: number) => setZoomState(clampZoom(next));
  const zoomIn = () => setZoomState((prev) => clampZoom(prev + ZOOM_STEP));
  const zoomOut = () => setZoomState((prev) => clampZoom(prev - ZOOM_STEP));
  const resetZoom = () => setZoomState(DEFAULT_ZOOM);

  return (
    <ZoomContext.Provider value={{ zoom, setZoom, zoomIn, zoomOut, resetZoom }}>
      {children}
    </ZoomContext.Provider>
  );
}

export function useZoom(): ZoomContextValue {
  const ctx = useContext(ZoomContext);
  if (!ctx) {
    throw new Error('useZoom must be used inside ZoomProvider');
  }
  return ctx;
}
