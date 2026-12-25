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
  calculatorStage?: CalculatorStage;
  onBackToEntry?: () => void;
  isConfirmOpen?: boolean;
  dismissConfirm?: () => void;
  tutorialOpen?: boolean;
  closeTutorial?: () => void;
  onTryNestedBack?: () => Promise<boolean>;
  onNavigateBackHistory?: () => boolean;
  onRequestExit?: () => void;
}

export function useCapacitorNative({
  theme,
  activeSection,
  calculatorStage,
  onBackToEntry,
  isConfirmOpen,
  dismissConfirm,
  tutorialOpen,
  closeTutorial,
  onTryNestedBack,
  onNavigateBackHistory,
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

  // Handle Android Hardware Back Button with full nested navigation stack priority
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;

    const handler = CapApp.addListener('backButton', () => {
      void (async () => {
        // 1. Dismiss open global confirmation dialog
        if (isConfirmOpen && dismissConfirm) {
          dismissConfirm();
          return;
        }

        // 2. Close open tutorial overlay
        if (tutorialOpen && closeTutorial) {
          closeTutorial();
          return;
        }

        // 3. Nested screen / enlarged image / edit form / subpage handler
        if (onTryNestedBack && (await onTryNestedBack())) {
          return;
        }

        // 4. Calculation Results -> return to Calculation Sheet with preserved values
        if (
          activeSection === 'calculate' &&
          (calculatorStage === 'single-result' || calculatorStage === 'comparison-result')
        ) {
          if (onBackToEntry) {
            onBackToEntry();
            return;
          }
        }

        // 5. Pop meaningful navigation history (Settings -> Brand Management -> Variations, etc.)
        if (onNavigateBackHistory && onNavigateBackHistory()) {
          return;
        }

        // 6. Root screen with no history -> confirm Exit without signing out
        if (onRequestExit) {
          onRequestExit();
        } else {
          void CapApp.exitApp();
        }
      })();
    });

    return () => {
      void handler.then((h) => h.remove());
    };
  }, [
    activeSection,
    calculatorStage,
    onBackToEntry,
    isConfirmOpen,
    dismissConfirm,
    tutorialOpen,
    closeTutorial,
    onTryNestedBack,
    onNavigateBackHistory,
    onRequestExit,
  ]);
}
