import {
  ArrowLeft,
  Award,
  ChevronDown,
  RotateCcw,
} from 'lucide-react';
import { useState } from 'react';
import { useAuth } from '../context/AuthContext';
import {
  type Brand,
  type BrandColumnState,
  type ComputedBrandCosts,
  computeBrandCosts,
  formatCurrency,
} from '../types/lenschoose';

interface SingleResultProps {
  column: BrandColumnState;
  brand: Brand;
  onBack: () => void;
  onRequestReset: () => void;
}

export function SingleBrandResultView({
  column,
  brand,
  onBack,
  onRequestReset,
}: SingleResultProps) {
  const { activeCoatingCategories, coatingVariations } = useAuth();
  const [detailsOpen, setDetailsOpen] = useState(false);
  const costs = computeBrandCosts(
    column,
    brand.baseCost,
    activeCoatingCategories,
    coatingVariations,
  );

  return (
    <div className="max-w-2xl mx-auto space-y-4">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="font-display text-xl sm:text-2xl font-bold text-[var(--lc-text)]">
            Lens Comparison
          </h2>
          <p className="text-xs sm:text-sm text-[var(--lc-text-muted)] mt-0.5 truncate">
            1 option selected · {brand.name}
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0 no-print">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[var(--lc-text)] bg-[var(--lc-surface)] hover:bg-[var(--lc-hover)] border border-[var(--lc-border-strong)] rounded-lg transition-colors whitespace-nowrap"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Back to Sheet
          </button>
          <button
            type="button"
            onClick={onRequestReset}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[var(--lc-text)] bg-[var(--lc-surface)] hover:bg-[var(--lc-hover)] border border-[var(--lc-border-strong)] rounded-lg transition-colors whitespace-nowrap"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset
          </button>
        </div>
      </div>

      {/* Compact Price Card */}
      <div className="rounded-xl border border-[var(--lc-border-strong)] bg-[var(--lc-surface)] p-4 flex items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="font-display text-sm sm:text-base font-bold text-[var(--lc-text)] break-words">
            {brand.name}
          </div>
          <div className="text-xs text-[var(--lc-text-subtle)] mt-0.5">
            {column.dChecked ? 'After discount' : 'Total specs amount'}
          </div>
        </div>
        <div className="font-mono-tabular text-2xl font-extrabold text-[var(--lc-accent-text)] shrink-0">
          {formatCurrency(costs.finalSpecsAmount)}
        </div>
      </div>

      {/* Simplified Price Breakdown Table */}
      <div className="bg-[var(--lc-surface)] border border-[var(--lc-border)] rounded-xl overflow-hidden">
        <table className="w-full text-xs sm:text-sm border-collapse">
          <thead>
            <tr className="border-b border-[var(--lc-border)] bg-[var(--lc-surface-alt)]">
              <th scope="col" className="px-4 py-2.5 text-left font-semibold text-[var(--lc-text-muted)]">
                Details
              </th>
              <th scope="col" className="px-4 py-2.5 text-right font-semibold text-[var(--lc-text)]">
                {brand.name}
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--lc-border)]">
            <tr>
              <th scope="row" className="px-4 py-2.5 text-left font-medium text-[var(--lc-text-muted)]">
                Lens
              </th>
              <td className="px-4 py-2.5 text-right font-mono-tabular text-[var(--lc-text)]">
                {formatCurrency(costs.lensCost)}
              </td>
            </tr>
            <tr>
              <th scope="row" className="px-4 py-2.5 text-left font-medium text-[var(--lc-text-muted)]">
                Frame
              </th>
              <td className="px-4 py-2.5 text-right font-mono-tabular text-[var(--lc-text)]">
                {formatCurrency(costs.frameCost)}
              </td>
            </tr>
            <tr>
              <th scope="row" className="px-4 py-2.5 text-left font-medium text-[var(--lc-text-muted)]">
                Discount
              </th>
              <td className="px-4 py-2.5 text-right font-mono-tabular text-[var(--lc-text)]">
                {costs.discountAmount > 0 ? `−${formatCurrency(costs.discountAmount)}` : '₹0'}
              </td>
            </tr>
            <tr className="bg-[var(--lc-soft-bg)] font-bold">
              <th scope="row" className="px-4 py-3 text-left text-[var(--lc-text)]">
                Total
              </th>
              <td className="px-4 py-3 text-right font-mono-tabular text-[var(--lc-accent-text)]">
                {formatCurrency(costs.finalSpecsAmount)}
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      {/* Expandable Detailed Breakdown (collapsed by default) */}
      <div className="bg-[var(--lc-surface)] border border-[var(--lc-border)] rounded-xl overflow-hidden">
        <button
          type="button"
          onClick={() => setDetailsOpen((v) => !v)}
          aria-expanded={detailsOpen}
          className="w-full px-4 py-3 flex items-center justify-between gap-3 text-left hover:bg-[var(--lc-hover)] transition-colors"
        >
          <span className="font-display text-xs sm:text-sm font-bold text-[var(--lc-text)]">
            View Detailed Lens Breakdown
          </span>
          <ChevronDown
            className={`w-4 h-4 text-[var(--lc-text-muted)] transition-transform ${
              detailsOpen ? 'rotate-180' : ''
            }`}
          />
        </button>

        {detailsOpen && (
          <div className="px-4 pb-4 pt-2 border-t border-[var(--lc-border)] space-y-2 text-xs">
            {brand.description && (
              <p className="text-[var(--lc-text-subtle)] pb-1">{brand.description}</p>
            )}
            <div className="flex items-center justify-between py-1 border-b border-[var(--lc-border)]">
              <span className="text-[var(--lc-text-muted)]">Base Lens Cost</span>
              <span className="font-mono-tabular font-semibold text-[var(--lc-text)]">
                {formatCurrency(costs.baseCost)}
              </span>
            </div>
            {costs.appliedCoatings.map((item) => (
              <div
                key={`${item.categoryId}-${item.variationId ?? 'manual'}`}
                className="flex items-center justify-between gap-2 py-1 border-b border-[var(--lc-border)]"
              >
                <span className="text-[var(--lc-text-muted)]">
                  {item.categoryTitle}
                  {item.variationTitle && !item.isManualLegacy ? ` — ${item.variationTitle}` : ''}
                  {item.isManualLegacy && (
                    <span className="ml-1.5 inline-block px-1.5 py-0.5 rounded bg-[var(--lc-surface-alt)] border border-[var(--lc-border)] text-[10px] font-medium text-[var(--lc-text-subtle)]">
                      Manual Price
                    </span>
                  )}
                </span>
                <span className="font-mono-tabular font-semibold text-[var(--lc-text)] shrink-0">
                  {item.price === 0 ? '₹0 (Included)' : formatCurrency(item.price)}
                </span>
              </div>
            ))}
            {costs.others > 0 && (
              <div className="flex items-center justify-between py-1 border-b border-[var(--lc-border)]">
                <span className="text-[var(--lc-text-muted)]">Additional Charges (OTHERS)</span>
                <span className="font-mono-tabular font-semibold text-[var(--lc-text)]">
                  {formatCurrency(costs.others)}
                </span>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

interface MultiResultProps {
  columns: BrandColumnState[];
  brandsById: Map<string, Brand>;
  onBack: () => void;
  onRequestReset: () => void;
}

interface EvaluatedEntry {
  columnId: string;
  col: BrandColumnState;
  brand: Brand;
  displayLabel: string;
  costs: ComputedBrandCosts;
  isLowest: boolean;
  diffFromLowest: number;
}

export function MultiBrandComparisonView({
  columns,
  brandsById,
  onBack,
  onRequestReset,
}: MultiResultProps) {
  const { activeCoatingCategories, coatingVariations } = useAuth();
  const [detailsOpen, setDetailsOpen] = useState(false);

  const rawEntries = columns
    .map((col, idx) => {
      const brand = brandsById.get(col.brandId);
      if (!brand) return null;
      const costs = computeBrandCosts(
        col,
        brand.baseCost,
        activeCoatingCategories,
        coatingVariations,
      );
      return { col, brand, costs, idx };
    })
    .filter((item): item is NonNullable<typeof item> => item !== null);

  const brandCountMap = new Map<string, number>();
  rawEntries.forEach((e) => {
    brandCountMap.set(e.brand.id, (brandCountMap.get(e.brand.id) ?? 0) + 1);
  });
  const brandSeenMap = new Map<string, number>();

  const minFinal =
    rawEntries.length > 0 ? Math.min(...rawEntries.map((e) => e.costs.finalSpecsAmount)) : 0;
  const maxFinal =
    rawEntries.length > 0 ? Math.max(...rawEntries.map((e) => e.costs.finalSpecsAmount)) : 0;
  const allEqual = rawEntries.length <= 1 || maxFinal === minFinal;

  const entries: EvaluatedEntry[] = rawEntries.map((e) => {
    const totalSame = brandCountMap.get(e.brand.id) ?? 1;
    const seenIdx = (brandSeenMap.get(e.brand.id) ?? 0) + 1;
    brandSeenMap.set(e.brand.id, seenIdx);
    const displayLabel = totalSame > 1 ? `${e.brand.name} (#${seenIdx})` : e.brand.name;

    return {
      columnId: e.col.columnId,
      col: e.col,
      brand: e.brand,
      displayLabel,
      costs: e.costs,
      isLowest: !allEqual && e.costs.finalSpecsAmount === minFinal,
      diffFromLowest: Math.max(0, e.costs.finalSpecsAmount - minFinal),
    };
  });

  const maxSavings = Math.max(0, maxFinal - minFinal);

  return (
    <div className="space-y-4">
      {/* Section A — Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-xl sm:text-2xl font-bold text-[var(--lc-text)]">
            Lens Comparison
          </h2>
          <p className="text-xs sm:text-sm text-[var(--lc-text-muted)] mt-0.5">
            {entries.length} {entries.length === 1 ? 'lens option' : 'lens options'} selected
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0 no-print">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[var(--lc-text)] bg-[var(--lc-surface)] hover:bg-[var(--lc-hover)] border border-[var(--lc-border-strong)] rounded-lg transition-colors whitespace-nowrap"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Back to Sheet
          </button>
          <button
            type="button"
            onClick={onRequestReset}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[var(--lc-text)] bg-[var(--lc-surface)] hover:bg-[var(--lc-hover)] border border-[var(--lc-border-strong)] rounded-lg transition-colors whitespace-nowrap"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset
          </button>
        </div>
      </div>

      {/* Section B — Compact Price Comparison Cards */}
      <section className="space-y-2.5">
        <div
          className={`grid gap-2.5 ${
            entries.length === 1
              ? 'grid-cols-1 max-w-sm'
              : 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-4'
          }`}
        >
          {entries.map((entry) => (
            <div
              key={entry.columnId}
              className={`rounded-xl border p-3 sm:p-3.5 space-y-1.5 ${
                entry.isLowest
                  ? 'border-emerald-500/60 bg-emerald-500/5'
                  : 'border-[var(--lc-border-strong)] bg-[var(--lc-surface)]'
              }`}
            >
              <div className="flex items-start justify-between gap-1.5">
                <h3 className="font-display text-xs sm:text-sm font-bold text-[var(--lc-text)] break-words leading-snug">
                  {entry.displayLabel}
                </h3>
                {entry.isLowest && (
                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-emerald-600 text-white text-[10px] font-bold shrink-0">
                    <Award className="w-2.5 h-2.5" />
                    Lowest Price
                  </span>
                )}
              </div>

              <div
                className={`font-mono-tabular text-lg sm:text-xl font-extrabold ${
                  entry.isLowest
                    ? 'text-emerald-600 dark:text-emerald-300'
                    : 'text-[var(--lc-text)]'
                }`}
              >
                {formatCurrency(entry.costs.finalSpecsAmount)}
              </div>

              <div className="text-[11px] text-[var(--lc-text-subtle)]">
                {allEqual
                  ? entries.length > 1
                    ? 'Same total'
                    : 'Final specs amount'
                  : entry.isLowest
                    ? 'Lowest total'
                    : `+${formatCurrency(entry.diffFromLowest)} vs lowest`}
              </div>
            </div>
          ))}
        </div>

        {!allEqual && maxSavings > 0 && (
          <div className="px-3.5 py-2 rounded-lg bg-[var(--lc-surface-alt)] border border-[var(--lc-border)] text-xs text-[var(--lc-text-muted)] flex flex-wrap items-center justify-between gap-2">
            <span>Maximum savings across selected options</span>
            <span className="font-mono-tabular font-bold text-emerald-600 dark:text-emerald-300">
              {formatCurrency(maxSavings)}
            </span>
          </div>
        )}
      </section>

      {/* Section C — Simplified Price Breakdown Table */}
      <section className="bg-[var(--lc-surface)] border border-[var(--lc-border)] rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-xs sm:text-sm border-collapse">
            <thead>
              <tr className="border-b border-[var(--lc-border)] bg-[var(--lc-surface-alt)]">
                <th
                  scope="col"
                  className="sticky left-0 z-10 bg-[var(--lc-surface-alt)] border-r border-[var(--lc-border)] px-3.5 py-2.5 text-left font-semibold text-[var(--lc-text-muted)] min-w-[92px]"
                >
                  Details
                </th>
                {entries.map((entry) => (
                  <th
                    key={entry.columnId}
                    scope="col"
                    className="px-3.5 py-2.5 text-right font-semibold text-[var(--lc-text)] min-w-[120px] break-words"
                  >
                    {entry.displayLabel}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--lc-border)]">
              <tr>
                <th
                  scope="row"
                  className="sticky left-0 z-10 bg-[var(--lc-surface)] border-r border-[var(--lc-border)] px-3.5 py-2.5 text-left font-medium text-[var(--lc-text-muted)]"
                >
                  Lens
                </th>
                {entries.map((entry) => (
                  <td
                    key={entry.columnId}
                    className="px-3.5 py-2.5 text-right font-mono-tabular text-[var(--lc-text)]"
                  >
                    {formatCurrency(entry.costs.lensCost)}
                  </td>
                ))}
              </tr>
              <tr>
                <th
                  scope="row"
                  className="sticky left-0 z-10 bg-[var(--lc-surface)] border-r border-[var(--lc-border)] px-3.5 py-2.5 text-left font-medium text-[var(--lc-text-muted)]"
                >
                  Frame
                </th>
                {entries.map((entry) => (
                  <td
                    key={entry.columnId}
                    className="px-3.5 py-2.5 text-right font-mono-tabular text-[var(--lc-text)]"
                  >
                    {formatCurrency(entry.costs.frameCost)}
                  </td>
                ))}
              </tr>
              <tr>
                <th
                  scope="row"
                  className="sticky left-0 z-10 bg-[var(--lc-surface)] border-r border-[var(--lc-border)] px-3.5 py-2.5 text-left font-medium text-[var(--lc-text-muted)]"
                >
                  Discount
                </th>
                {entries.map((entry) => (
                  <td
                    key={entry.columnId}
                    className="px-3.5 py-2.5 text-right font-mono-tabular text-[var(--lc-text)]"
                  >
                    {entry.costs.discountAmount > 0
                      ? `−${formatCurrency(entry.costs.discountAmount)}`
                      : '₹0'}
                  </td>
                ))}
              </tr>
              <tr className="bg-[var(--lc-soft-bg)] font-bold">
                <th
                  scope="row"
                  className="sticky left-0 z-10 bg-[var(--lc-soft-bg)] border-r border-[var(--lc-border)] px-3.5 py-3 text-left text-[var(--lc-text)]"
                >
                  Total
                </th>
                {entries.map((entry) => (
                  <td
                    key={entry.columnId}
                    className={`px-3.5 py-3 text-right font-mono-tabular ${
                      entry.isLowest
                        ? 'text-emerald-600 dark:text-emerald-300'
                        : 'text-[var(--lc-text)]'
                    }`}
                  >
                    {formatCurrency(entry.costs.finalSpecsAmount)}
                  </td>
                ))}
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      {/* Section D — Single Expandable Detailed Breakdown (collapsed by default) */}
      <section className="bg-[var(--lc-surface)] border border-[var(--lc-border)] rounded-xl overflow-hidden">
        <button
          type="button"
          onClick={() => setDetailsOpen((v) => !v)}
          aria-expanded={detailsOpen}
          className="w-full px-4 py-3 flex items-center justify-between gap-3 text-left hover:bg-[var(--lc-hover)] transition-colors"
        >
          <span className="font-display text-xs sm:text-sm font-bold text-[var(--lc-text)]">
            View Detailed Lens Breakdown
          </span>
          <ChevronDown
            className={`w-4 h-4 text-[var(--lc-text-muted)] transition-transform ${
              detailsOpen ? 'rotate-180' : ''
            }`}
          />
        </button>

        {detailsOpen && (
          <div className="p-4 pt-2 border-t border-[var(--lc-border)] divide-y divide-[var(--lc-border)] space-y-4">
            {entries.map((entry) => (
              <div key={entry.columnId} className="pt-3 first:pt-1 space-y-2 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-display text-sm font-bold text-[var(--lc-text)]">
                    {entry.displayLabel}
                  </span>
                  <span className="font-mono-tabular font-bold text-[var(--lc-text)]">
                    {formatCurrency(entry.costs.finalSpecsAmount)}
                  </span>
                </div>

                {entry.brand.description && (
                  <p className="text-[var(--lc-text-subtle)]">{entry.brand.description}</p>
                )}

                <div className="flex items-center justify-between py-0.5">
                  <span className="text-[var(--lc-text-muted)]">Base Lens Cost</span>
                  <span className="font-mono-tabular font-semibold text-[var(--lc-text)]">
                    {formatCurrency(entry.costs.baseCost)}
                  </span>
                </div>

                {entry.costs.appliedCoatings.map((c) => (
                  <div
                    key={`${c.categoryId}-${c.variationId ?? 'manual'}`}
                    className="flex items-center justify-between gap-2 py-0.5"
                  >
                    <span className="text-[var(--lc-text-muted)]">
                      {c.categoryTitle}
                      {c.variationTitle && !c.isManualLegacy ? ` — ${c.variationTitle}` : ''}
                      {c.isManualLegacy && (
                        <span className="ml-1.5 inline-block px-1.5 py-0.5 rounded bg-[var(--lc-surface-alt)] border border-[var(--lc-border)] text-[10px] font-medium text-[var(--lc-text-subtle)]">
                          Manual Price
                        </span>
                      )}
                    </span>
                    <span className="font-mono-tabular font-semibold text-[var(--lc-text)] shrink-0">
                      {c.price === 0 ? '₹0 (Included)' : formatCurrency(c.price)}
                    </span>
                  </div>
                ))}

                {entry.costs.others > 0 && (
                  <div className="flex items-center justify-between py-0.5">
                    <span className="text-[var(--lc-text-muted)]">Additional Charges (OTHERS)</span>
                    <span className="font-mono-tabular font-semibold text-[var(--lc-text)]">
                      {formatCurrency(entry.costs.others)}
                    </span>
                  </div>
                )}

                <div className="pt-1 border-t border-[var(--lc-border)] grid grid-cols-3 gap-2 text-[11px]">
                  <div>
                    <span className="text-[var(--lc-text-subtle)]">Lens: </span>
                    <span className="font-mono-tabular font-semibold text-[var(--lc-text)]">
                      {formatCurrency(entry.costs.lensCost)}
                    </span>
                  </div>
                  <div className="text-center">
                    <span className="text-[var(--lc-text-subtle)]">Frame: </span>
                    <span className="font-mono-tabular font-semibold text-[var(--lc-text)]">
                      {formatCurrency(entry.costs.frameCost)}
                    </span>
                  </div>
                  <div className="text-right">
                    <span className="text-[var(--lc-text-subtle)]">Discount: </span>
                    <span className="font-mono-tabular font-semibold text-[var(--lc-text)]">
                      {entry.costs.discountAmount > 0
                        ? `−${formatCurrency(entry.costs.discountAmount)}`
                        : '₹0'}
                    </span>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
