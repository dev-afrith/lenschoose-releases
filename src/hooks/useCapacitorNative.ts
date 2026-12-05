import { useEffect } from 'react';
import { Capacitor } from '@capacitor/core';
import { App as CapApp } from '@capacitor/app';
import { StatusBar, Style } from '@capacitor/status-bar';
import type { AppSection, CalculatorStage } from '../types/lenschoose';
import type { LensThemeId } from '../context/ThemeContext';

interface WindowWithSystemBars extends Window {
  LensChooseSystemBars?: {
    setTheme: (hexColor: string, isLight: boolean) => void;
  };
}

interface UseCapacitorNativeProps {
  theme: LensThemeId;
  activeSection: AppSection;
  setActiveSection: (section: AppSection) => void;
  menuOpen?: boolean;
  setMenuOpen?: (open: boolean) => void;
  calculatorStage?: CalculatorStage;
  onBackToEntry?: () => void;
  isConfirmOpen?: boolean;
  dismissConfirm?: () => void;
  tutorialOpen?: boolean;
  closeTutorial?: () => void;
  onRequestExit?: () => void;
}

export function useCapacitorNative({
  theme,
  activeSection,
  setActiveSection,
  menuOpen,
  setMenuOpen,
  calculatorStage,
  onBackToEntry,
  isConfirmOpen,
  dismissConfirm,
  tutorialOpen,
  closeTutorial,
  onRequestExit,
}: UseCapacitorNativeProps) {
  // Configure Native Status Bar colors according to current LensChoose theme
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;

    const setupStatusBar = async () => {
      try {
        const isLight = theme === 'light';
        const barColor = isLight
          ? '#f8fafc'
          : theme === 'ocean-teal'
            ? '#051619'
            : theme === 'midnight-slate'
              ? '#0b1120'
              : '#071124';

        (window as WindowWithSystemBars).LensChooseSystemBars?.setTheme(barColor, isLight);
        await StatusBar.setStyle({ style: isLight ? Style.Light : Style.Dark });
        await StatusBar.setBackgroundColor({ color: barColor });
      } catch (e) {
        console.warn('Status bar configuration error:', e);
      }
    };

    void setupStatusBar();
  }, [theme]);

  // Handle Android Hardware Back Button
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;

    const handler = CapApp.addListener('backButton', ({ canGoBack }) => {
      // If a global confirmation dialog is open, dismiss it first
      if (isConfirmOpen && dismissConfirm) {
        dismissConfirm();
        return;
      }

      // If tutorial overlay is open, close it
      if (tutorialOpen && closeTutorial) {
        closeTutorial();
        return;
      }

      // If full-screen navigation menu is open, close it first
      if (menuOpen && setMenuOpen) {
        setMenuOpen(false);
        return;
      }

      // If user is currently viewing results, back returns to sheet/entry
      if (calculatorStage === 'single-result' || calculatorStage === 'comparison-result') {
        if (onBackToEntry) {
          onBackToEntry();
          return;
        }
      }

      // If user is in a sub-section (Benefits, Brands, Notifications, Settings), back returns to Calculator
      if (activeSection !== 'calculate') {
        setActiveSection('calculate');
        return;
      }

      // At root, check if browser history allows back, otherwise confirm app exit
      if (canGoBack) {
        window.history.back();
      } else if (onRequestExit) {
        onRequestExit();
      } else {
        void CapApp.exitApp();
      }
    });

    return () => {
      void handler.then((h) => h.remove());
    };
  }, [
    activeSection,
    setActiveSection,
    menuOpen,
    setMenuOpen,
    calculatorStage,
    onBackToEntry,
    isConfirmOpen,
    dismissConfirm,
    tutorialOpen,
    closeTutorial,
    onRequestExit,
  ]);
}
