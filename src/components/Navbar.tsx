import {
  Bell,
  Calculator,
  Check,
  Glasses,
  Layers,
  RefreshCw,
  Settings,
  WifiOff,
  X,
} from 'lucide-react';
import { useRef, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { useNotifications } from '../context/NotificationContext';
import type { AppSection } from '../types/lenschoose';

interface TopHeaderProps {
  activeSection: AppSection;
  onOpenNotifications: () => void;
}

export function TopHeader({ activeSection, onOpenNotifications }: TopHeaderProps) {
  const { refreshData } = useAuth();
  const { unreadCount } = useNotifications();
  const [refreshing, setRefreshing] = useState(false);
  const [refreshToast, setRefreshToast] = useState<{
    type: 'success' | 'offline' | 'error';
    title: string;
    subtitle?: string;
  } | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const showToast = (next: {
    type: 'success' | 'offline' | 'error';
    title: string;
    subtitle?: string;
  }) => {
    setRefreshToast(next);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(
      () => setRefreshToast(null),
      next.type === 'error' ? 6000 : 2600,
    );
  };

  const handleRefresh = async () => {
    if (refreshing) return;
    setRefreshing(true);
    try {
      const outcome = await refreshData();
      if (outcome === 'offline') {
        showToast({
          type: 'offline',
          title: "You're offline. Showing saved data.",
        });
      } else {
        showToast({
          type: 'success',
          title: 'Refreshed successfully',
        });
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to sync right now.';
      showToast({
        type: 'error',
        title: 'Sync unavailable',
        subtitle: msg,
      });
    } finally {
      setRefreshing(false);
    }
  };

  return (
    <header className="shrink-0 z-40 bg-[var(--lc-nav)] backdrop-blur-md border-b border-[var(--lc-border)] pt-[env(safe-area-inset-top)] no-print">
      <div className="max-w-[1400px] mx-auto px-3 sm:px-6 h-14 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <img
            src="/krishna-logo.png"
            alt="Krishna Eye Care"
            className="h-9 w-auto rounded-lg object-contain bg-white px-1 py-0.5 border border-[var(--lc-border)] shrink-0"
          />
          <span className="font-display font-bold text-[17px] tracking-tight text-[var(--lc-text)] truncate">
            LensChoose
          </span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => void handleRefresh()}
            disabled={refreshing}
            aria-label="Refresh lens data"
            title="Refresh"
            className="inline-flex items-center justify-center w-10 h-10 rounded-full text-[var(--lc-text-muted)] hover:text-[var(--lc-text)] hover:bg-[var(--lc-hover)] disabled:opacity-60 transition-colors"
          >
            <RefreshCw className={`w-[19px] h-[19px] ${refreshing ? 'animate-spin text-[var(--lc-accent-text)]' : ''}`} />
          </button>

          <button
            type="button"
            onClick={onOpenNotifications}
            aria-label="Notifications"
            title="Notifications"
            className={`relative inline-flex items-center justify-center w-10 h-10 rounded-full transition-colors ${
              activeSection === 'notifications'
                ? 'bg-[var(--lc-soft-bg)] text-[var(--lc-accent-text)]'
                : 'text-[var(--lc-text-muted)] hover:text-[var(--lc-text)] hover:bg-[var(--lc-hover)]'
            }`}
          >
            <Bell className="w-[19px] h-[19px]" />
            {unreadCount > 0 && (
              <span className="absolute top-1.5 right-1.5 min-w-[16px] h-[16px] px-1 rounded-full bg-rose-500 text-white text-[9px] font-bold flex items-center justify-center leading-none">
                {unreadCount > 99 ? '99+' : unreadCount}
              </span>
            )}
          </button>
        </div>
      </div>

      {refreshToast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed top-[calc(env(safe-area-inset-top)+4rem)] right-3 sm:right-6 z-50 max-w-xs rounded-xl bg-[var(--lc-surface)] border border-[var(--lc-border-strong)] px-3.5 py-2.5 shadow-lg flex items-center gap-2.5"
        >
          {refreshToast.type === 'success' ? (
            <Check className="w-4 h-4 text-emerald-500 shrink-0" />
          ) : refreshToast.type === 'offline' ? (
            <WifiOff className="w-4 h-4 text-amber-500 shrink-0" />
          ) : (
            <X className="w-4 h-4 text-rose-500 shrink-0" />
          )}
          <div className="min-w-0">
            <div className="text-xs font-semibold text-[var(--lc-text)]">{refreshToast.title}</div>
            {refreshToast.subtitle && (
              <div className="text-[11px] text-[var(--lc-text-muted)] truncate">
                {refreshToast.subtitle}
              </div>
            )}
          </div>
        </div>
      )}
    </header>
  );
}

export type RootTab = 'calculate' | 'coating-benefits' | 'design-benefits' | 'admin-settings';

interface BottomNavProps {
  activeTab: RootTab;
  onSelectTab: (tab: RootTab) => void;
}

const BOTTOM_TABS: {
  id: RootTab;
  label: string;
  icon: typeof Calculator;
}[] = [
  { id: 'calculate', label: 'Calculate', icon: Calculator },
  { id: 'coating-benefits', label: 'Coating', icon: Layers },
  { id: 'design-benefits', label: 'Design', icon: Glasses },
  { id: 'admin-settings', label: 'Settings', icon: Settings },
];

export function BottomNav({ activeTab, onSelectTab }: BottomNavProps) {
  return (
    <nav
      aria-label="Primary navigation"
      className="shrink-0 z-40 bg-[var(--lc-nav)] backdrop-blur-md border-t border-[var(--lc-border)] pb-[env(safe-area-inset-bottom)] no-print"
    >
      <div className="max-w-[1400px] mx-auto grid grid-cols-4 h-16">
        {BOTTOM_TABS.map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => onSelectTab(tab.id)}
              aria-current={active ? 'page' : undefined}
              className={`relative flex flex-col items-center justify-center gap-1 text-[11px] font-semibold transition-colors ${
                active
                  ? 'text-[var(--lc-accent-text)]'
                  : 'text-[var(--lc-text-muted)] hover:text-[var(--lc-text)]'
              }`}
            >
              {active && (
                <span className="absolute top-0 left-1/2 -translate-x-1/2 w-10 h-0.5 rounded-full bg-[var(--lc-accent)]" />
              )}
              <Icon className="w-5 h-5" />
              <span className="leading-none">{tab.label}</span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
