import React, { createContext, useCallback, useContext, useRef, useState } from 'react';
import {
  ConfirmationDialog,
  type ConfirmationIconType,
} from '../components/ConfirmationDialog';

export interface ConfirmOptions {
  title: string;
  message: string;
  details?: { label: string; value: string }[];
  confirmLabel?: string;
  cancelLabel?: string;
  variant?: 'default' | 'danger' | 'success' | 'warning';
  icon?: ConfirmationIconType;
}

export interface ConfirmAsyncOptions extends ConfirmOptions {
  onConfirm: () => Promise<void>;
}

interface ConfirmationState {
  options: ConfirmOptions;
  asyncHandler?: () => Promise<void>;
  resolve: (confirmed: boolean) => void;
}

interface ConfirmationContextValue {
  confirm: (options: ConfirmOptions) => Promise<boolean>;
  confirmAsync: (options: ConfirmAsyncOptions) => Promise<boolean>;
  isConfirmOpen: boolean;
  dismissConfirm: () => void;
}

const ConfirmationContext = createContext<ConfirmationContextValue | null>(null);

export function ConfirmationProvider({ children }: { children: React.ReactNode }) {
  const [current, setCurrent] = useState<ConfirmationState | null>(null);
  const [busy, setBusy] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const activeRef = useRef(false);

  const confirm = useCallback((options: ConfirmOptions): Promise<boolean> => {
    if (activeRef.current) {
      return Promise.resolve(false);
    }
    activeRef.current = true;
    setBusy(false);
    setErrorMessage(null);
    return new Promise((resolve) => {
      setCurrent({ options, resolve });
    });
  }, []);

  const confirmAsync = useCallback((options: ConfirmAsyncOptions): Promise<boolean> => {
    if (activeRef.current) {
      return Promise.resolve(false);
    }
    activeRef.current = true;
    setBusy(false);
    setErrorMessage(null);
    return new Promise((resolve) => {
      const { onConfirm, ...rest } = options;
      setCurrent({ options: rest, asyncHandler: onConfirm, resolve });
    });
  }, []);

  const dismissConfirm = useCallback(() => {
    if (busy || !current) return;
    const { resolve } = current;
    activeRef.current = false;
    setCurrent(null);
    setErrorMessage(null);
    resolve(false);
  }, [busy, current]);

  const handleConfirm = useCallback(async () => {
    if (!current || busy) return;
    if (!current.asyncHandler) {
      const { resolve } = current;
      activeRef.current = false;
      setCurrent(null);
      resolve(true);
      return;
    }

    setBusy(true);
    setErrorMessage(null);
    try {
      await current.asyncHandler();
      const { resolve } = current;
      activeRef.current = false;
      setCurrent(null);
      setBusy(false);
      resolve(true);
    } catch (err) {
      setBusy(false);
      setErrorMessage(
        err instanceof Error ? err.message : 'Action failed. Please try again.',
      );
    }
  }, [current, busy]);

  return (
    <ConfirmationContext.Provider
      value={{
        confirm,
        confirmAsync,
        isConfirmOpen: Boolean(current),
        dismissConfirm,
      }}
    >
      {children}
      {current && (
        <ConfirmationDialog
          open
          title={current.options.title}
          message={current.options.message}
          details={current.options.details}
          confirmLabel={current.options.confirmLabel}
          cancelLabel={current.options.cancelLabel}
          variant={current.options.variant}
          icon={current.options.icon}
          busy={busy}
          errorMessage={errorMessage}
          onConfirm={() => void handleConfirm()}
          onCancel={dismissConfirm}
        />
      )}
    </ConfirmationContext.Provider>
  );
}

export function useConfirm(): ConfirmationContextValue {
  const ctx = useContext(ConfirmationContext);
  if (!ctx) {
    throw new Error('useConfirm must be used inside ConfirmationProvider');
  }
  return ctx;
}
