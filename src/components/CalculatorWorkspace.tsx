import { ArrowRight, Calculator, Layers } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { useConfirm } from '../context/ConfirmationContext';
import { clearCalculationDraft, saveCalculationDraft } from '../lib/offlineCache';
import {
  type Brand,
  type BrandColumnState,
  type CalculatorStage,
  createEmptyBrandColumn,
} from '../types/lenschoose';
import { ExcelMultiBrandSheet } from './ExcelMultiBrandSheet';
import { MultiBrandComparisonView, SingleBrandResultView } from './ResultsViews';
import { SingleBrandForm } from './SingleBrandForm';

export interface CalculatorSessionState {
  stage: CalculatorStage;
  requestedCount: string;
  columns: BrandColumnState[];
  nextColSeq: number;
  priceSnapshotByBrandId?: Record<string, number>;
}

interface CalculatorWorkspaceProps {
  session: CalculatorSessionState;
  setSession: React.Dispatch<React.SetStateAction<CalculatorSessionState>>;
  onOpenBenefits: (tab: 'coating-benefits' | 'design-benefits') => void;
  registerBackHandler?: (handler: (() => Promise<boolean>) | null) => void;
}

export function CalculatorWorkspace({
  session,
  setSession,
  onOpenBenefits,
  registerBackHandler,
}: CalculatorWorkspaceProps) {
  const { user, activeBrands, brands, dataLoading } = useAuth();
  const { confirm } = useConfirm();
  const [countError, setCountError] = useState<string | null>(null);
  const saveTimerRef = useRef<number | null>(null);

  // Save unfinished calculation draft automatically per authenticated user
  useEffect(() => {
    if (!user) return;
    if (session.stage === 'count' && session.columns.length === 0) return;
    if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    saveTimerRef.current = window.setTimeout(() => {
      saveCalculationDraft(user.uid, session);
    }, 250);
    return () => {
      if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    };
  }, [user, session]);

  const brandsById = new Map<string, Brand>();
  brands.forEach((b) => {
    const snapPrice = session.priceSnapshotByBrandId?.[b.id];
    brandsById.set(
      b.id,
      typeof snapPrice === 'number' && Number.isFinite(snapPrice)
        ? { ...b, baseCost: snapPrice }
        : b,
    );
  });

  const buildPriceSnapshot = (): Record<string, number> => {
    const snap: Record<string, number> = {};
    brands.forEach((b) => {
      snap[b.id] = b.baseCost;
    });
    return snap;
  };

  const startWithCount = (countVal?: number) => {
    const parsed = countVal ?? Number(session.requestedCount);
    if (!Number.isInteger(parsed) || parsed < 1 || parsed > 10) {
      setCountError('Please enter a whole number between 1 and 10.');
      return;
    }
    setCountError(null);

    let seq = session.nextColSeq;
    const cols: BrandColumnState[] = [];
    for (let i = 0; i < parsed; i++) {
      const colId = `col_${seq++}`;
      cols.push(createEmptyBrandColumn(colId));
    }

    setSession({
      stage: 'entry',
      requestedCount: String(parsed),
      columns: cols,
      nextColSeq: seq,
      priceSnapshotByBrandId: buildPriceSnapshot(),
    });
  };

  const handleUpdateColumn = (
    columnId: string,
    updater: (prev: BrandColumnState) => BrandColumnState,
  ) => {
    setSession((prev) => ({
      ...prev,
      columns: prev.columns.map((c) => (c.columnId === columnId ? updater(c) : c)),
    }));
  };

  const handleAddColumn = () => {
    setSession((prev) => {
      if (prev.columns.length >= 10) return prev;
      const colId = `col_${prev.nextColSeq}`;
      return {
        ...prev,
        columns: [...prev.columns, createEmptyBrandColumn(colId)],
        nextColSeq: prev.nextColSeq + 1,
      };
    });
  };

  const handleRemoveColumn = async (columnId: string) => {
    if (session.columns.length <= 1) return;
    const target = session.columns.find((c) => c.columnId === columnId);
    const brandName = target?.brandId ? brandsById.get(target.brandId)?.name : undefined;
    const ok = await confirm({
      title: 'Remove Brand Column?',
      message: 'Are you sure you want to remove this brand column and its entered values?',
      details: brandName ? [{ label: 'Brand', value: brandName }] : undefined,
      confirmLabel: 'Remove',
      variant: 'danger',
      icon: 'delete',
    });
    if (!ok) return;
    setSession((prev) => {
      if (prev.columns.length <= 1) return prev;
      return {
        ...prev,
        columns: prev.columns.filter((c) => c.columnId !== columnId),
      };
    });
  };

  const handleRequestReset = async () => {
    const ok = await confirm({
      title: 'Reset Calculation?',
      message: 'This will clear all selected brands, entered values, and calculated totals.',
      confirmLabel: 'Reset',
      variant: 'danger',
      icon: 'warning',
    });
    if (!ok) return;
    setCountError(null);
    if (user) {
      clearCalculationDraft(user.uid);
    }
    setSession((prev) => ({
      stage: 'count',
      requestedCount: '2',
      columns: [],
      nextColSeq: prev.nextColSeq + 1,
      priceSnapshotByBrandId: undefined,
    }));
  };

  if (dataLoading) {
    return (
      <div className="bg-[var(--lc-surface)] border border-[var(--lc-border)] rounded-xl p-8 space-y-4 animate-pulse">
        <div className="h-7 w-56 bg-[var(--lc-header)] rounded" />
        <div className="h-4 w-80 bg-[var(--lc-surface-alt)] rounded" />
        <div className="h-44 w-full bg-[var(--lc-surface-alt)] rounded-lg" />
      </div>
    );
  }

  return (
    <div>
      {session.stage === 'count' && (
        <div className="max-w-3xl mx-auto space-y-6">
          <div className="bg-[var(--lc-surface)] border border-[var(--lc-border)] rounded-xl p-6 sm:p-8 space-y-6">
            <div>
              <h1 className="font-display text-2xl sm:text-3xl font-bold text-[var(--lc-text)]">
                Lens &amp; Specs Cost Calculator
              </h1>
            </div>

            {activeBrands.length === 0 ? (
              <div className="p-4 rounded-lg bg-[var(--lc-warn-bg)] border border-[var(--lc-warn-border)] text-sm text-[var(--lc-warn-text)]">
                No active lens brands are currently available. Please ask an Admin to add or activate brands in Brand Management.
              </div>
            ) : (
              <div className="space-y-5">
                <div>
                  <label
                    htmlFor="brand-count-input"
                    className="block text-sm font-semibold text-[var(--lc-text)] mb-2"
                  >
                    Number of Brands (1 – 10)
                  </label>

                  <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
                    <input
                      id="brand-count-input"
                      type="number"
                      min={1}
                      max={10}
                      value={session.requestedCount}
                      onChange={(e) => {
                        setCountError(null);
                        setSession((prev) => ({
                          ...prev,
                          requestedCount: e.target.value,
                        }));
                      }}
                      className="w-full sm:w-36 h-11 px-3.5 rounded-lg border border-[var(--lc-border-strong)] bg-[var(--lc-input)] text-base font-mono-tabular font-semibold text-[var(--lc-text)] focus:outline-none focus:ring-2 focus:ring-[var(--lc-accent)] focus:border-[var(--lc-accent)]"
                    />
                    <button
                      type="button"
                      onClick={() => startWithCount()}
                      className="inline-flex items-center justify-center gap-2 h-11 px-6 text-sm font-semibold text-white bg-[var(--lc-accent)] hover:bg-[var(--lc-accent-hover)] rounded-lg transition-colors whitespace-nowrap shrink-0"
                    >
                      <Calculator className="w-4 h-4" />
                      Start Calculation
                      <ArrowRight className="w-4 h-4" />
                    </button>
                  </div>

                  {countError && (
                    <p className="mt-2 text-xs font-medium text-red-600 dark:text-red-400">{countError}</p>
                  )}
                </div>

                {/* Quick 1-10 Count Buttons */}
                <div className="pt-2 border-t border-[var(--lc-border)]">
                  <p className="text-xs font-medium text-[var(--lc-text-subtle)] mb-2.5">
                    Quick select brand count:
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((num) => (
                      <button
                        key={num}
                        type="button"
                        onClick={() => startWithCount(num)}
                        className={`h-10 min-w-[44px] px-3 rounded-lg border text-sm font-mono-tabular font-semibold transition-colors ${
                          Number(session.requestedCount) === num
                            ? 'bg-[var(--lc-soft-bg)] border-[var(--lc-accent)] text-[var(--lc-soft-text)]'
                            : 'bg-[var(--lc-input)] border-[var(--lc-border-strong)] text-[var(--lc-text)] hover:bg-[var(--lc-hover)]'
                        }`}
                      >
                        {num}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Quick Links to Coating & Design Benefits */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <button
              type="button"
              onClick={() => onOpenBenefits('coating-benefits')}
              className="text-left bg-[var(--lc-surface)] border border-[var(--lc-border)] hover:border-[var(--lc-accent)] rounded-xl p-5 transition-colors"
            >
              <div className="flex items-center gap-2 text-sm font-semibold text-[var(--lc-text)]">
                <Layers className="w-4 h-4 text-[var(--lc-accent-text)]" />
                Coating Benefits Guide
              </div>
              <p className="mt-1 text-xs text-[var(--lc-text-muted)]">
                Inspect ARC, Blucut, UV, and Photochromic visual references.
              </p>
            </button>
            <button
              type="button"
              onClick={() => onOpenBenefits('design-benefits')}
              className="text-left bg-[var(--lc-surface)] border border-[var(--lc-border)] hover:border-[var(--lc-accent)] rounded-xl p-5 transition-colors"
            >
              <div className="flex items-center gap-2 text-sm font-semibold text-[var(--lc-text)]">
                <Layers className="w-4 h-4 text-[var(--lc-accent-text)]" />
                Design Benefits Guide
              </div>
              <p className="mt-1 text-xs text-[var(--lc-text-muted)]">
                Compare aspheric thin profiles and freeform progressive corridors.
              </p>
            </button>
          </div>
        </div>
      )}

      {session.stage === 'entry' && session.columns.length === 1 && (
        <SingleBrandForm
          column={session.columns[0]}
          brandsById={brandsById}
          activeBrands={activeBrands}
          onUpdateColumn={handleUpdateColumn}
          onAddSecondBrand={handleAddColumn}
          onCalculate={() =>
            setSession((prev) => ({ ...prev, stage: 'single-result' }))
          }
          onRequestReset={() => void handleRequestReset()}
        />
      )}

      {session.stage === 'entry' && session.columns.length >= 2 && (
        <ExcelMultiBrandSheet
          columns={session.columns}
          brandsById={brandsById}
          activeBrands={activeBrands}
          onUpdateColumn={handleUpdateColumn}
          onAddColumn={handleAddColumn}
          onRemoveColumn={(colId) => void handleRemoveColumn(colId)}
          onCompare={() =>
            setSession((prev) => ({ ...prev, stage: 'comparison-result' }))
          }
          onRequestReset={() => void handleRequestReset()}
          registerBackHandler={registerBackHandler}
        />
      )}

      {session.stage === 'single-result' && session.columns.length >= 1 && (() => {
        const col = session.columns[0];
        const brand = brandsById.get(col.brandId);
        if (!brand || !brand.isActive) {
          return (
            <div className="bg-[var(--lc-warn-bg)] border border-[var(--lc-warn-border)] rounded-xl p-6 text-sm text-[var(--lc-warn-text)] space-y-3">
              <p>The selected brand is no longer active. Please return to select another valid brand.</p>
              <button
                type="button"
                onClick={() => setSession((prev) => ({ ...prev, stage: 'entry' }))}
                className="px-4 py-2 text-xs font-semibold text-white bg-[var(--lc-accent)] hover:bg-[var(--lc-accent-hover)] rounded-lg"
              >
                Return to Calculation
              </button>
            </div>
          );
        }
        return (
          <SingleBrandResultView
            column={col}
            brand={brand}
            onBack={() => setSession((prev) => ({ ...prev, stage: 'entry' }))}
            onRequestReset={() => void handleRequestReset()}
          />
        );
      })()}

      {session.stage === 'comparison-result' && session.columns.length >= 2 && (
        <MultiBrandComparisonView
          columns={session.columns}
          brandsById={brandsById}
          onBack={() => setSession((prev) => ({ ...prev, stage: 'entry' }))}
          onRequestReset={() => void handleRequestReset()}
        />
      )}
    </div>
  );
}
