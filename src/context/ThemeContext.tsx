import React, { createContext, useContext, useEffect, useState } from 'react';
import { useAuth } from './AuthContext';

export type LensThemeId = 'dark-blue' | 'light' | 'midnight-slate' | 'ocean-teal';

export interface ThemeOption {
  id: LensThemeId;
  label: string;
  swatch: string;
  themeColor: string;
}

export const LENS_THEMES: ThemeOption[] = [
  { id: 'dark-blue', label: 'Dark Blue', swatch: '#0D1B36', themeColor: '#071124' },
  { id: 'light', label: 'Light Clinical', swatch: '#F8FAFC', themeColor: '#F8FAFC' },
  { id: 'midnight-slate', label: 'Midnight Slate', swatch: '#131C31', themeColor: '#0B1120' },
  { id: 'ocean-teal', label: 'Ocean Teal', swatch: '#0A2226', themeColor: '#051619' },
];

const STORAGE_KEY = 'lenschoose_theme';

interface ThemeContextValue {
  theme: LensThemeId;
  setTheme: (theme: LensThemeId) => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const auth = useAuth();
  const [theme, setThemeState] = useState<LensThemeId>(() => {
    try {
      const saved = window.localStorage.getItem(STORAGE_KEY) as LensThemeId | null;
      if (saved && LENS_THEMES.some((t) => t.id === saved)) {
        return saved;
      }
    } catch {
      // Ignore storage access failures
    }
    return 'light';
  });

  useEffect(() => {
    const root = document.documentElement;
    root.setAttribute('data-theme', theme);
    if (theme === 'light') {
      root.classList.remove('dark');
    } else {
      root.classList.add('dark');
    }

    const activeOpt = LENS_THEMES.find((t) => t.id === theme);
    if (activeOpt) {
      const meta = document.querySelector('meta[name="theme-color"]');
      if (meta) {
        meta.setAttribute('content', activeOpt.themeColor);
      }
    }

    try {
      window.localStorage.setItem(STORAGE_KEY, theme);
    } catch {
      // Ignore storage write failures
    }

    if (auth?.updateThemePreference) {
      void auth.updateThemePreference(theme);
    }
  }, [theme, auth]);

  return (
    <ThemeContext.Provider value={{ theme, setTheme: setThemeState }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) {
    throw new Error('useTheme must be used inside ThemeProvider');
  }
  return ctx;
}
