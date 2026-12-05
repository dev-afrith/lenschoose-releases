import { Loader2 } from 'lucide-react';
import { useEffect, useState } from 'react';

interface WelcomeSplashProps {
  fadingOut: boolean;
  showLoader: boolean;
}

export function WelcomeSplash({ fadingOut, showLoader }: WelcomeSplashProps) {
  const [entered, setEntered] = useState(false);

  useEffect(() => {
    const id = window.requestAnimationFrame(() => setEntered(true));
    return () => window.cancelAnimationFrame(id);
  }, []);

  return (
    <div
      className={`min-h-[100dvh] w-full bg-[var(--lc-canvas)] text-[var(--lc-text)] flex flex-col items-center justify-center px-6 py-8 transition-opacity duration-350 ease-out ${
        fadingOut ? 'opacity-0' : 'opacity-100'
      }`}
    >
      <div
        className={`w-full max-w-md flex flex-col items-center text-center space-y-6 transition-all duration-700 ease-out ${
          entered ? 'opacity-100 scale-100 translate-y-0' : 'opacity-0 scale-95 translate-y-2'
        }`}
      >
        <div className="bg-white rounded-2xl p-4 sm:p-5 shadow-lg border border-black/10">
          <img
            src="/krishna-logo.png"
            alt="Krishna Eye Care Optometry Clinic & Opticals"
            className="h-20 sm:h-24 w-auto max-w-[280px] sm:max-w-[340px] object-contain"
          />
        </div>

        <div className="space-y-2">
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-[var(--lc-text)]">
            Welcome to LensChoose
          </h1>
          <p className="text-sm sm:text-base font-medium text-[var(--lc-text-muted)]">
            Clarity in every choice.
          </p>
        </div>

        <div className="h-6 flex items-center justify-center">
          {showLoader && (
            <div className="inline-flex items-center gap-2 text-xs font-medium text-[var(--lc-text-muted)]">
              <Loader2 className="w-4 h-4 animate-spin text-[var(--lc-accent-text)]" />
              <span>Restoring session...</span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
