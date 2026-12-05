import {
  Bell,
  Calculator,
  Check,
  Layers,
  LogOut,
  Megaphone,
  Menu,
  MessageSquarePlus,
  RefreshCw,
  Settings,
  Sparkles,
  Tag,
  WifiOff,
  X,
} from 'lucide-react';
import { useRef, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { useNotifications } from '../context/NotificationContext';
import type { AppSection } from '../types/lenschoose';
import { ConfirmDialog } from './ConfirmDialog';
import { UserAvatar } from './UserAvatar';

interface NavbarProps {
  activeSection: AppSection;
  onNavigate: (section: AppSection) => void;
  menuOpen: boolean;
  setMenuOpen: (open: boolean) => void;
  onRequestSignOut: () => void;
}

export function Navbar({
  activeSection,
  onNavigate,
  menuOpen,
  setMenuOpen,
  onRequestSignOut,
}: NavbarProps) {
  const { user, effectiveRole, refreshData } = useAuth();
  const { unreadCount } = useNotifications();
  const [refreshing, setRefreshing] = useState(false);
  const [refreshToast, setRefreshToast] = useState<{
    type: 'success' | 'offline' | 'error';
    title: string;
    subtitle?: string;
  } | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const navItems: {
    id: AppSection;
    label: string;
    description: string;
    icon: typeof Calculator;
    adminOnly?: boolean;
  }[] = [
    {
      id: 'calculate',
      label: 'Calculate',
      description: 'Lens pricing & comparison',
      icon: Calculator,
    },
    {
      id: 'coating-benefits',
      label: 'Coating Benefits',
      description: 'ARC, Blucut & Photochromic',
      icon: Layers,
    },
    {
      id: 'design-benefits',
      label: 'Design Benefits',
      description: 'Aspheric & progressive',
      icon: Sparkles,
    },
    {
      id: 'brands',
      label: 'Brands',
      description: 'Brands & pricing',
      icon: Tag,
      adminOnly: true,
    },
    {
      id: 'manage-notifications',
      label: 'Manage Notifications',
      description: 'Send alerts & receipts',
      icon: Megaphone,
      adminOnly: true,
    },
    {
      id: 'help-improve',
      label: 'Help Us Improve',
      description: 'Feedback & complaints',
      icon: MessageSquarePlus,
    },
    {
      id: 'admin-settings',
      label: 'Settings',
      description:
        effectiveRole === 'admin'
          ? 'Preferences & administration'
          : 'Profile, theme, zoom & updates',
      icon: Settings,
    },
  ];

  const visibleNavItems = navItems.filter(
    (item) => !item.adminOnly || effectiveRole === 'admin',
  );

  const handleNav = (id: AppSection) => {
    onNavigate(id);
    setMenuOpen(false);
  };

  const showToast = (next: { type: 'success' | 'offline' | 'error'; title: string; subtitle?: string }) => {
    setRefreshToast(next);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setRefreshToast(null), 3000);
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
          subtitle: 'Your data is up to date.',
        });
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to sync right now.';
      showToast({
        type: 'error',
        title: 'Refresh failed',
        subtitle: msg.length > 90 ? 'Unable to reach Firebase. Showing saved data.' : msg,
      });
    } finally {
      setRefreshing(false);
    }
  };

  return (
    <>
      {!menuOpen && (
        <header className="sticky top-0 z-30 bg-[var(--lc-surface)]/95 backdrop-blur-md border-b border-[var(--lc-border)]">
          <div className="max-w-[1400px] mx-auto px-3 sm:px-6 h-16 flex items-center justify-between gap-3">
            {/* Left: Krishna Optical logo + LensChoose name */}
            <button
              type="button"
              onClick={() => handleNav('calculate')}
              className="inline-flex items-center gap-2 font-display text-lg sm:text-xl font-bold tracking-tight text-[var(--lc-text)] whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--lc-accent)]"
            >
              <span className="bg-white rounded-lg px-1.5 py-0.5 border border-black/10 shadow-xs shrink-0">
                <img
                  src="/krishna-logo.png"
                  alt="Krishna Eye Care"
                  className="h-5 sm:h-6 w-auto object-contain"
                />
              </span>
              <span>LensChoose</span>
            </button>

            {/* Flexible empty space in middle (desktop xl+ links) */}
            <nav className="hidden xl:flex items-center gap-5 ml-4">
              {visibleNavItems.map((item) => {
                const isActive = activeSection === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleNav(item.id)}
                    className={`py-1.5 text-sm font-medium whitespace-nowrap shrink-0 border-b-2 transition-colors ${
                      isActive
                        ? 'text-[var(--lc-accent-text)] border-[var(--lc-accent-text)]'
                        : 'text-[var(--lc-text-muted)] border-transparent hover:text-[var(--lc-text)] hover:border-[var(--lc-border-strong)]'
                    }`}
                  >
                    {item.label}
                  </button>
                );
              })}
            </nav>

            <div className="flex-1" />

            {/* Right: Refresh, Notification Bell, Hamburger Menu — in that exact order */}
            <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
              <button
                type="button"
                onClick={() => void handleRefresh()}
                disabled={refreshing}
                aria-label="Sync latest data"
                title="Refresh data without clearing current calculations"
                className="p-2.5 rounded-xl text-[var(--lc-text-muted)] hover:text-[var(--lc-text)] hover:bg-[var(--lc-hover)] disabled:opacity-60 transition-colors"
              >
                <RefreshCw
                  className={`w-5 h-5 ${refreshing ? 'animate-spin text-[var(--lc-accent-text)]' : ''}`}
                />
              </button>

              <button
                type="button"
                onClick={() => handleNav('notifications')}
                aria-label={`Notifications${unreadCount > 0 ? ` (${unreadCount} unread)` : ''}`}
                title="Notifications"
                className={`relative p-2.5 rounded-xl transition-colors ${
                  activeSection === 'notifications'
                    ? 'bg-[var(--lc-soft-bg)] text-[var(--lc-accent-text)]'
                    : 'text-[var(--lc-text-muted)] hover:text-[var(--lc-text)] hover:bg-[var(--lc-hover)]'
                }`}
              >
                <Bell className="w-5 h-5" />
                {unreadCount > 0 && (
                  <span className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-red-600 text-white text-[10px] font-bold flex items-center justify-center shadow-sm">
                    {unreadCount > 99 ? '99+' : unreadCount}
                  </span>
                )}
              </button>

              <button
                type="button"
                aria-label="Open navigation menu"
                onClick={() => setMenuOpen(true)}
                className="p-2.5 rounded-xl text-[var(--lc-text)] hover:bg-[var(--lc-hover)] transition-colors"
              >
                <Menu className="w-5 h-5" />
              </button>
            </div>
          </div>
        </header>
      )}

      {/* Full-Screen Premium Navigation Overlay */}
      {menuOpen && (
        <div
          className="fixed inset-0 z-50 bg-[var(--lc-canvas)]/96 backdrop-blur-xl overflow-y-auto flex flex-col animate-[fadeIn_0.18s_ease-out]"
          role="dialog"
          aria-modal="true"
          aria-label="Navigation menu"
        >
          <div className="max-w-2xl w-full mx-auto px-4 sm:px-6 py-5 flex-1 flex flex-col gap-5">
            {/* Top User Profile Card + Close X */}
            <div className="flex items-center justify-between gap-4 p-4 rounded-2xl bg-[var(--lc-surface)]/85 backdrop-blur-md border border-[var(--lc-border-strong)] shadow-md">
              <div className="flex items-center gap-3 min-w-0">
                <UserAvatar
                  src={user?.photoURL}
                  name={user?.displayName || user?.email}
                  sizeClass="w-12 h-12"
                  textClass="text-base"
                />
                <div className="min-w-0">
                  <div className="font-display text-base font-bold text-[var(--lc-text)] truncate">
                    {user?.displayName || user?.email || 'Clinic Staff'}
                  </div>
                  <div className="flex items-center gap-2 mt-0.5">
                    <span className="text-xs text-[var(--lc-text-muted)] truncate">
                      {user?.email}
                    </span>
                    <span
                      className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider shrink-0 ${
                        effectiveRole === 'admin'
                          ? 'bg-blue-500/15 text-blue-400 border border-blue-500/30'
                          : 'bg-[var(--lc-soft-bg)] text-[var(--lc-soft-text)] border border-[var(--lc-border)]'
                      }`}
                    >
                      {effectiveRole === 'admin' ? 'Admin' : 'User'}
                    </span>
                  </div>
                </div>
              </div>

              <button
                type="button"
                aria-label="Close navigation menu"
                onClick={() => setMenuOpen(false)}
                className="p-2.5 rounded-xl bg-[var(--lc-surface-alt)] hover:bg-[var(--lc-hover)] border border-[var(--lc-border-strong)] text-[var(--lc-text)] shrink-0 transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Navigation Cards */}
            <nav className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {visibleNavItems.map((item) => {
                const Icon = item.icon;
                const isActive = activeSection === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleNav(item.id)}
                    className={`w-full text-left p-4 rounded-2xl border backdrop-blur-md transition-all flex items-center gap-3.5 shadow-sm ${
                      isActive
                        ? 'bg-[var(--lc-soft-bg)]/95 border-[var(--lc-accent)] ring-1 ring-[var(--lc-accent)]/40'
                        : 'bg-[var(--lc-surface)]/80 border-[var(--lc-border)] hover:bg-[var(--lc-hover)] hover:border-[var(--lc-border-strong)]'
                    }`}
                  >
                    <div
                      className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                        isActive
                          ? 'bg-[var(--lc-accent)] text-white'
                          : 'bg-[var(--lc-surface-alt)] text-[var(--lc-accent-text)] border border-[var(--lc-border)]'
                      }`}
                    >
                      <Icon className="w-5 h-5" />
                    </div>
                    <div className="min-w-0">
                      <div className="font-display text-sm font-bold text-[var(--lc-text)]">
                        {item.label}
                      </div>
                      <div className="text-xs text-[var(--lc-text-muted)] truncate mt-0.5">
                        {item.description}
                      </div>
                    </div>
                  </button>
                );
              })}

              {/* Sign Out Card */}
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  onRequestSignOut();
                }}
                className="w-full text-left p-4 rounded-2xl border border-[var(--lc-danger-border)] bg-[var(--lc-danger-bg)]/70 hover:opacity-95 backdrop-blur-md transition-all flex items-center gap-3.5 shadow-sm sm:col-span-2"
              >
                <div className="w-10 h-10 rounded-xl bg-red-600/20 border border-red-500/30 text-red-400 flex items-center justify-center shrink-0">
                  <LogOut className="w-5 h-5" />
                </div>
                <div>
                  <div className="font-display text-sm font-bold text-[var(--lc-danger-text)]">
                    Sign Out
                  </div>
                  <div className="text-xs text-[var(--lc-danger-text)]/80 mt-0.5">
                    Sign out of your LensChoose session
                  </div>
                </div>
              </button>
            </nav>
          </div>
        </div>
      )}

      {/* Bottom Refresh Snackbar */}
      {refreshToast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-4 left-1/2 -translate-x-1/2 z-50 w-[calc(100%-2rem)] max-w-md pointer-events-none"
        >
          <div
            className={`pointer-events-auto flex items-center gap-3 px-4 py-3 rounded-2xl shadow-xl border text-white ${
              refreshToast.type === 'success'
                ? 'bg-emerald-600 border-emerald-500'
                : refreshToast.type === 'offline'
                  ? 'bg-amber-600 border-amber-500'
                  : 'bg-rose-600 border-rose-500'
            }`}
          >
            <div className="w-7 h-7 rounded-full bg-white/20 flex items-center justify-center shrink-0">
              {refreshToast.type === 'success' ? (
                <Check className="w-4 h-4 text-white" />
              ) : refreshToast.type === 'offline' ? (
                <WifiOff className="w-4 h-4 text-white" />
              ) : (
                <X className="w-4 h-4 text-white" />
              )}
            </div>
            <div className="min-w-0">
              <div className="text-sm font-semibold leading-tight">{refreshToast.title}</div>
              {refreshToast.subtitle && (
                <div className="text-xs text-white/90 mt-0.5 truncate">{refreshToast.subtitle}</div>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}

export function SignOutConfirmDialog({
  open,
  busy,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  busy: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <ConfirmDialog
      open={open}
      title="Sign Out?"
      message="Are you sure you want to sign out of LensChoose?"
      confirmLabel="Sign Out"
      cancelLabel="Cancel"
      variant="danger"
      busy={busy}
      onConfirm={onConfirm}
      onCancel={onCancel}
    />
  );
}
