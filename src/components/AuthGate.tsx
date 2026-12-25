import { Calculator, Layers, Loader2, RotateCcw, Table2 } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { PWAInstallButton } from './PWAInstallButton';
import { ThemeSelector } from './ThemeSelector';

export function AuthGate() {
  const { signInWithGoogle, signingIn, authError, clearAuthError } = useAuth();

  return (
    <div className="min-h-[100dvh] flex flex-col bg-[var(--lc-canvas)] text-[var(--lc-text)] overflow-x-hidden">
      {/* Minimal Header */}
      <header className="border-b border-[var(--lc-border)] bg-[var(--lc-surface)] shrink-0">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 py-3 flex items-center justify-between gap-4">
          <div className="inline-flex items-center gap-2 whitespace-nowrap">
            <span className="bg-white rounded-lg px-1.5 py-0.5 border border-black/10 shadow-xs shrink-0">
              <img
                src="/krishna-logo.png"
                alt="Krishna Eye Care"
                className="h-6 w-auto object-contain"
              />
            </span>
            <span className="font-display text-lg font-bold tracking-tight text-[var(--lc-text)]">
              LensChoose
            </span>
          </div>
          <div className="flex items-center gap-3">
            <ThemeSelector compact />
            <PWAInstallButton />
          </div>
        </div>
      </header>

      {/* Main Dynamically Centered Layout */}
      <main className="flex-1 flex flex-col items-center justify-center px-4 py-4 sm:py-6 my-auto">
        <div className="w-full max-w-[560px] my-auto space-y-5 sm:space-y-6">
          {/* Welcome & Google Sign-In Card (+25% size) */}
          <div className="bg-[var(--lc-surface)] border border-[var(--lc-border)] rounded-2xl p-6 sm:p-9 shadow-md space-y-5">
            <div className="flex justify-center">
              <div className="bg-white rounded-xl p-3 border border-slate-200/80 shadow-sm">
                <img
                  src="/krishna-logo.png"
                  alt="Krishna Eye Care Optometry Clinic & Opticals"
                  className="h-14 sm:h-16 w-auto max-w-[260px] sm:max-w-[300px] object-contain"
                />
              </div>
            </div>

            <div className="text-center space-y-2">
              <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-[var(--lc-text)]">
                Welcome to LensChoose
              </h1>
              <p className="text-sm sm:text-base text-[var(--lc-text-muted)] leading-relaxed">
                Compare lens brands, calculate pricing, and find the right optical solutions.
              </p>
            </div>

            {authError && (
              <div
                role="alert"
                className="p-3.5 rounded-xl bg-[var(--lc-danger-bg)] border border-[var(--lc-danger-border)] text-xs sm:text-sm text-[var(--lc-danger-text)] flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <span className="leading-relaxed">{authError}</span>
                <button
                  type="button"
                  disabled={signingIn}
                  onClick={() => {
                    clearAuthError();
                    void signInWithGoogle();
                  }}
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-[var(--lc-surface)] text-[var(--lc-text)] border border-[var(--lc-border-strong)] hover:bg-[var(--lc-hover)] disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Try Again
                </button>
              </div>
            )}

            {/* Prominent Google Sign-In Button */}
            <button
              type="button"
              disabled={signingIn}
              aria-busy={signingIn}
              onClick={() => void signInWithGoogle()}
              className="w-full min-h-[54px] flex items-center justify-center gap-3 px-5 py-4 text-base font-semibold text-white bg-[var(--lc-accent)] hover:bg-[var(--lc-accent-hover)] disabled:opacity-70 disabled:cursor-not-allowed rounded-xl transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--lc-accent)] shadow-sm active:scale-[0.99]"
            >
              {signingIn ? (
                <>
                  <Loader2 className="w-5 h-5 shrink-0 animate-spin" />
                  Signing in with Google...
                </>
              ) : (
                <>
                  <svg className="w-5 h-5 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                    <path
                      fill="currentColor"
                      d="M21.35 11.1h-9.17v2.73h6.51c-.33 3.81-3.5 5.44-6.5 5.44C8.36 19.27 5 16.25 5 12c0-4.1 3.2-7.27 7.2-7.27c3.09 0 4.9 1.97 4.9 1.97L19 4.72S16.56 2 12.1 2C6.42 2 2.03 6.8 2.03 12c0 5.05 4.13 10 10.22 10c5.35 0 9.25-3.67 9.25-9.09c0-1.15-.15-1.81-.15-1.81Z"
                    />
                  </svg>
                  Continue with Google
                </>
              )}
            </button>
          </div>

          {/* Feature Cards Below Sign-In (+25% size) */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
            <div className="bg-[var(--lc-surface)] border border-[var(--lc-border)] rounded-xl p-4 sm:p-5 text-center sm:text-left space-y-1.5 shadow-sm">
              <div className="flex items-center justify-center sm:justify-start gap-2 text-[var(--lc-text)] font-semibold text-xs sm:text-sm">
                <Table2 className="w-4 h-4 text-[var(--lc-accent-text)] shrink-0" />
                <span>Multi-Brand Comparison</span>
              </div>
              <p className="text-[11px] sm:text-xs text-[var(--lc-text-muted)] leading-relaxed">
                Compare multiple lens brands side-by-side.
              </p>
            </div>

            <div className="bg-[var(--lc-surface)] border border-[var(--lc-border)] rounded-xl p-4 sm:p-5 text-center sm:text-left space-y-1.5 shadow-sm">
              <div className="flex items-center justify-center sm:justify-start gap-2 text-[var(--lc-text)] font-semibold text-xs sm:text-sm">
                <Calculator className="w-4 h-4 text-[var(--lc-accent-text)] shrink-0" />
                <span>Instant Calculations</span>
              </div>
              <p className="text-[11px] sm:text-xs text-[var(--lc-text-muted)] leading-relaxed">
                Automated base costs and totals.
              </p>
            </div>

            <div className="bg-[var(--lc-surface)] border border-[var(--lc-border)] rounded-xl p-4 sm:p-5 text-center sm:text-left space-y-1.5 shadow-sm">
              <div className="flex items-center justify-center sm:justify-start gap-2 text-[var(--lc-text)] font-semibold text-xs sm:text-sm">
                <Layers className="w-4 h-4 text-[var(--lc-accent-text)] shrink-0" />
                <span>Coating Benefits</span>
              </div>
              <p className="text-[11px] sm:text-xs text-[var(--lc-text-muted)] leading-relaxed">
                Visual guides for lens coatings.
              </p>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
