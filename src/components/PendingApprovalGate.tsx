import { Clock, LogOut, RefreshCw, ShieldAlert } from 'lucide-react';
import { useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { ThemeSelector } from './ThemeSelector';
import { UserAvatar } from './UserAvatar';

export function PendingApprovalGate() {
  const { user, approvalStatus, authError, retryProfileSync, logout } = useAuth();
  const [retrying, setRetrying] = useState(false);
  const isDenied = approvalStatus === 'rejected' || approvalStatus === 'revoked';

  const handleRetry = async () => {
    setRetrying(true);
    try {
      await retryProfileSync();
    } finally {
      setRetrying(false);
    }
  };

  return (
    <div className="min-h-[100dvh] flex flex-col bg-[var(--lc-canvas)] text-[var(--lc-text)] overflow-x-hidden">
      <header className="border-b border-[var(--lc-border)] bg-[var(--lc-surface)] shrink-0">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 py-3 flex items-center justify-between gap-4">
          <span className="font-display text-lg font-bold tracking-tight text-[var(--lc-text)] whitespace-nowrap">
            LensChoose
          </span>
          <ThemeSelector />
        </div>
      </header>

      <main className="flex-1 flex flex-col items-center justify-center px-4 py-6 my-auto">
        <div className="w-full max-w-[520px] bg-[var(--lc-surface)] border border-[var(--lc-border)] rounded-2xl p-6 sm:p-8 shadow-md space-y-5 text-center">
          <div className="mx-auto w-12 h-12 rounded-full flex items-center justify-center bg-[var(--lc-soft-bg)] border border-[var(--lc-border-strong)]">
            {isDenied ? (
              <ShieldAlert className="w-6 h-6 text-[var(--lc-danger-text)]" />
            ) : (
              <Clock className="w-6 h-6 text-[var(--lc-accent-text)]" />
            )}
          </div>

          <div className="space-y-2">
            <h1 className="font-display text-2xl font-bold tracking-tight text-[var(--lc-text)]">
              {isDenied ? 'Access Not Authorized' : 'Awaiting Admin Approval'}
            </h1>
            <p className="text-sm text-[var(--lc-text-muted)] leading-relaxed">
              {isDenied
                ? 'Your clinic access request has been declined or revoked by an administrator. Please contact your clinic admin if you need access.'
                : 'Your Google account is signed in and your access request has been sent. An administrator must approve your account in Settings before you can view lens pricing and clinic data.'}
            </p>
          </div>

          {authError && (
            <div
              role="alert"
              className="p-3.5 rounded-xl bg-[var(--lc-danger-bg)] border border-[var(--lc-danger-border)] text-xs text-[var(--lc-danger-text)] space-y-2 text-left"
            >
              <p>{authError}</p>
              <button
                type="button"
                disabled={retrying}
                onClick={() => void handleRetry()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-[var(--lc-surface)] text-[var(--lc-text)] border border-[var(--lc-border-strong)] hover:bg-[var(--lc-hover)] disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${retrying ? 'animate-spin' : ''}`} />
                {retrying ? 'Retrying...' : 'Retry Registration'}
              </button>
            </div>
          )}

          {user && (
            <div className="p-3.5 rounded-xl bg-[var(--lc-surface-alt)] border border-[var(--lc-border)] text-xs text-[var(--lc-text-muted)] flex items-center gap-3 text-left">
              <UserAvatar src={user.photoURL} name={user.displayName || user.email} sizeClass="w-10 h-10" />
              <div className="min-w-0">
                <div className="font-semibold text-[var(--lc-text)] truncate">
                  {user.displayName || 'Clinic Staff'}
                </div>
                <div className="truncate">{user.email}</div>
              </div>
            </div>
          )}

          <button
            type="button"
            onClick={() => void logout()}
            className="w-full min-h-[48px] inline-flex items-center justify-center gap-2 px-5 py-3 text-sm font-semibold text-[var(--lc-text)] bg-[var(--lc-soft-bg)] hover:bg-[var(--lc-soft-hover)] border border-[var(--lc-border-strong)] rounded-xl transition-colors"
          >
            <LogOut className="w-4 h-4" />
            Sign Out / Switch Account
          </button>
        </div>
      </main>
    </div>
  );
}
