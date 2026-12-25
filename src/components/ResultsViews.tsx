import {
  ArrowLeft,
  Award,
  BarChart3,
  ChevronDown,
  RotateCcw,
  TrendingDown,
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
  const costs = computeBrandCosts(
    column,
    brand.baseCost,
    activeCoatingCategories,
    coatingVariations,
  );

  return (
    <div className="max-w-2xl mx-auto space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-2xl font-bold text-[var(--lc-text)]">
            Lens Comparison
          </h2>
          <p className="text-sm font-semibold text-[var(--lc-text-muted)] mt-0.5">{brand.name}</p>
        </div>

        <div className="flex items-center gap-2 shrink-0 no-print">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[var(--lc-text)] bg-[var(--lc-surface)] hover:bg-[var(--lc-hover)] border border-[var(--lc-border-strong)] rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Back to Sheet
          </button>
          <button
            type="button"
            onClick={onRequestReset}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[var(--lc-text)] bg-[var(--lc-surface)] hover:bg-[var(--lc-hover)] border border-[var(--lc-border-strong)] rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset
          </button>
        </div>
      </div>

      <div className="bg-[var(--lc-surface)] border border-emerald-500/40 rounded-2xl overflow-hidden divide-y divide-[var(--lc-border)] shadow-sm">
        <div className="bg-emerald-600 text-white px-5 py-4 flex items-center justify-between gap-3">
          <div>
            <span className="text-[11px] font-semibold uppercase tracking-wider text-emerald-100">
              {column.dChecked ? 'After Discount' : 'Total Specs Cost'}
            </span>
            <h3 className="font-display text-lg font-bold">Final Specs Amount</h3>
          </div>
          <span className="font-mono-tabular text-2xl sm:text-3xl font-bold">
            {formatCurrency(costs.finalSpecsAmount)}
          </span>
        </div>

        <div className="px-5 py-3.5 flex items-center justify-between text-sm">
          <span className="font-semibold text-[var(--lc-text-muted)]">Lens Cost</span>
          <span className="font-mono-tabular font-bold text-teal-600 dark:text-teal-300">
            {formatCurrency(costs.lensCost)}
          </span>
        </div>

        <div className="px-5 py-3.5 flex items-center justify-between text-sm">
          <span className="font-semibold text-[var(--lc-text-muted)]">Frame Cost</span>
          <span className="font-mono-tabular font-bold text-amber-600 dark:text-amber-300">
            {formatCurrency(costs.frameCost)}
          </span>
        </div>

        {column.dChecked && (
          <div className="px-5 py-3.5 flex items-center justify-between text-sm bg-[var(--lc-surface-alt)]">
            <span className="font-semibold text-[var(--lc-text-muted)]">Discount</span>
            <span className="font-mono-tabular font-bold text-emerald-600 dark:text-emerald-300">
              -{formatCurrency(costs.discountAmount)}
            </span>
          </div>
        )}
      </div>

      <div className="bg-[var(--lc-surface)] border border-[var(--lc-border)] rounded-2xl p-5 space-y-3 shadow-xs">
        <h3 className="font-display text-sm font-bold text-[var(--lc-text)]">
          Detailed Cost Breakdown
        </h3>

        <div className="space-y-2 text-xs">
          <div className="flex items-center justify-between py-1.5 border-b border-[var(--lc-border)]">
            <span className="text-[var(--lc-text-muted)]">Base Lens Cost</span>
            <span className="font-mono-tabular font-semibold text-[var(--lc-text)]">
              {formatCurrency(costs.baseCost)}
            </span>
          </div>

          {costs.appliedCoatings.map((item) => (
            <div
              key={`${item.categoryId}-${item.variationId ?? 'manual'}`}
              className="flex items-center justify-between gap-2 py-1.5 border-b border-[var(--lc-border)]"
            >
              <span className="text-[var(--lc-text-muted)]">
                {item.categoryTitle}
                {item.variationTitle ? ` — ${item.variationTitle}` : ''}
              </span>
              <span className="font-mono-tabular font-semibold text-[var(--lc-accent-text)] shrink-0">
                {item.price === 0 ? '₹0 (Included)' : formatCurrency(item.price)}
              </span>
            </div>
          ))}

          {costs.others > 0 && (
            <div className="flex items-center justify-between py-1.5 border-b border-[var(--lc-border)]">
              <span className="text-[var(--lc-text-muted)]">Additional Charges (OTHERS)</span>
              <span className="font-mono-tabular font-semibold text-[var(--lc-text)]">
                {formatCurrency(costs.others)}
              </span>
            </div>
          )}
        </div>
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

type PriceTier = 'lowest' | 'middle' | 'highest' | 'equal';

interface EvaluatedEntry {
  columnId: string;
  col: BrandColumnState;
  brand: Brand;
  displayLabel: string;
  costs: ComputedBrandCosts;
  tier: PriceTier;
  diffFromLowest: number;
}

function getTierStyles(tier: PriceTier) {
  switch (tier) {
    case 'lowest':
      return {
        card: 'border-emerald-500/60 bg-emerald-500/10',
        badge: 'bg-emerald-600 text-white',
        price: 'text-emerald-600 dark:text-emerald-300',
        bar: 'bg-emerald-500',
        accentBorder: 'border-l-4 border-l-emerald-500',
      };
    case 'highest':
      return {
        card: 'border-amber-500/50 bg-amber-500/10',
        badge: 'bg-amber-500/20 text-amber-700 dark:text-amber-300',
        price: 'text-amber-600 dark:text-amber-300',
        bar: 'bg-amber-500',
        accentBorder: 'border-l-4 border-l-amber-500',
      };
    case 'middle':
      return {
        card: 'border-sky-500/50 bg-sky-500/10',
        badge: 'bg-sky-500/20 text-sky-700 dark:text-sky-300',
        price: 'text-sky-600 dark:text-sky-300',
        bar: 'bg-sky-500',
        accentBorder: 'border-l-4 border-l-sky-500',
      };
    case 'equal':
      return {
        card: 'border-[var(--lc-border-strong)] bg-[var(--lc-surface)]',
        badge: 'bg-[var(--lc-soft-bg)] text-[var(--lc-soft-text)]',
        price: 'text-[var(--lc-text)]',
        bar: 'bg-[var(--lc-accent)]',
        accentBorder: 'border-l-4 border-l-[var(--lc-accent)]',
      };
  }
}

export function MultiBrandComparisonView({
  columns,
  brandsById,
  onBack,
  onRequestReset,
}: MultiResultProps) {
  const { activeCoatingCategories, coatingVariations } = useAuth();
  const [frameChartOpen, setFrameChartOpen] = useState(false);

  // Evaluate entries from active calculation snapshot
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

  // Disambiguate duplicate brand selections cleanly (e.g. Comfort (#1), Comfort (#2))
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

    let tier: PriceTier = 'equal';
    if (!allEqual) {
      if (e.costs.finalSpecsAmount === minFinal) tier = 'lowest';
      else if (e.costs.finalSpecsAmount === maxFinal) tier = 'highest';
      else tier = 'middle';
    }

    return {
      columnId: e.col.columnId,
      col: e.col,
      brand: e.brand,
      displayLabel,
      costs: e.costs,
      tier,
      diffFromLowest: Math.max(0, e.costs.finalSpecsAmount - minFinal),
    };
  });

  const sortedByPrice = [...entries].sort(
    (a, b) => a.costs.finalSpecsAmount - b.costs.finalSpecsAmount,
  );
  const lowestEntries = entries.filter((e) => e.costs.finalSpecsAmount === minFinal);
  const maxSavings = Math.max(0, maxFinal - minFinal);
  const savingsPct = maxFinal > 0 ? (maxSavings / maxFinal) * 100 : 0;

  const [expandedBreakdownIds, setExpandedBreakdownIds] = useState<Record<string, boolean>>(() => {
    const initial: Record<string, boolean> = {};
    if (sortedByPrice[0]) {
      initial[sortedByPrice[0].columnId] = true;
    }
    return initial;
  });

  const toggleBreakdown = (columnId: string) => {
    setExpandedBreakdownIds((prev) => ({ ...prev, [columnId]: !prev[columnId] }));
  };

  // Group into sets of up to 3 for side-by-side comparison without horizontal scrolling
  const tableGroups: EvaluatedEntry[][] = [];
  for (let i = 0; i < entries.length; i += 3) {
    tableGroups.push(entries.slice(i, i + 3));
  }

  return (
    <div className="space-y-6">
      {/* 1. Page Title and Actions */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-display text-2xl font-bold text-[var(--lc-text)]">
          Lens Comparison
        </h2>

        <div className="flex items-center gap-2 shrink-0 no-print">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[var(--lc-text)] bg-[var(--lc-surface)] hover:bg-[var(--lc-hover)] border border-[var(--lc-border-strong)] rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Back to Sheet
          </button>
          <button
            type="button"
            onClick={onRequestReset}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[var(--lc-text)] bg-[var(--lc-surface)] hover:bg-[var(--lc-hover)] border border-[var(--lc-border-strong)] rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset
          </button>
        </div>
      </div>

      {/* 2. Final Price Comparison Cards */}
      <section className="space-y-2.5">
        <div
          className={`grid gap-3 ${
            entries.length === 1
              ? 'grid-cols-1 max-w-md'
              : entries.length === 2
                ? 'grid-cols-1 sm:grid-cols-2'
                : 'grid-cols-1 sm:grid-cols-3'
          }`}
        >
          {entries.map((entry) => {
            const st = getTierStyles(entry.tier);
            return (
              <div
                key={entry.columnId}
                className={`rounded-2xl border p-4 space-y-2 transition-colors ${st.card}`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="font-display text-sm font-bold text-[var(--lc-text)] break-words">
                      {entry.displayLabel}
                    </h3>
                    {entry.brand.description && (
                      <p className="text-[11px] text-[var(--lc-text-subtle)] line-clamp-1">
                        {entry.brand.description}
                      </p>
                    )}
                  </div>
                  {entry.tier === 'lowest' && (
                    <span
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold shrink-0 ${st.badge}`}
                    >
                      <Award className="w-3 h-3" />
                      Lowest Price
                    </span>
                  )}
                </div>

                <div className={`font-mono-tabular text-2xl font-extrabold ${st.price}`}>
                  {formatCurrency(entry.costs.finalSpecsAmount)}
                </div>

                <div className="text-xs font-semibold">
                  {entry.tier === 'lowest' ? (
                    <span className="text-emerald-600 dark:text-emerald-300">
                      Most Affordable Option
                    </span>
                  ) : allEqual ? (
                    <span className="text-[var(--lc-text-muted)]">
                      {entries.length > 1 ? 'Equal Final Price' : 'Calculated Total'}
                    </span>
                  ) : (
                    <span className="text-[var(--lc-text-muted)]">
                      +{formatCurrency(entry.diffFromLowest)} vs lowest
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* 3. Compact Savings Summary */}
      {entries.length > 1 && (
        <section className="bg-[var(--lc-surface)] border border-[var(--lc-border-strong)] rounded-2xl p-4 shadow-xs">
          {allEqual ? (
            <div className="flex items-center justify-between gap-3 text-xs sm:text-sm">
              <span className="font-semibold text-[var(--lc-text-muted)]">Price Comparison</span>
              <span className="font-bold text-[var(--lc-text)]">
                All {entries.length} options have the same final price ({formatCurrency(minFinal)})
              </span>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-center">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-emerald-500/15 text-emerald-500 flex items-center justify-center shrink-0">
                  <TrendingDown className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <div className="text-[11px] font-semibold uppercase tracking-wide text-[var(--lc-text-subtle)]">
                    Lowest Price
                  </div>
                  <div className="text-xs sm:text-sm font-bold text-emerald-600 dark:text-emerald-300 truncate">
                    {lowestEntries.map((l) => l.displayLabel).join(' & ')} — {formatCurrency(minFinal)}
                  </div>
                </div>
              </div>

              <div>
                <div className="text-[11px] font-semibold uppercase tracking-wide text-[var(--lc-text-subtle)]">
                  Maximum Savings
                </div>
                <div className="font-mono-tabular text-sm sm:text-base font-bold text-[var(--lc-text)]">
                  {formatCurrency(maxSavings)}
                </div>
              </div>

              <div>
                <div className="text-[11px] font-semibold uppercase tracking-wide text-[var(--lc-text-subtle)]">
                  Savings vs Highest
                </div>
                <div className="font-mono-tabular text-sm sm:text-base font-bold text-emerald-600 dark:text-emerald-300">
                  {savingsPct.toFixed(1)}%
                </div>
              </div>
            </div>
          )}
        </section>
      )}

      {/* 4. Responsive Price Breakdown Table (no sticky overlap, no horizontal scroll) */}
      <section className="space-y-3">
        <h3 className="font-display text-sm font-bold text-[var(--lc-text)]">
          Price Breakdown
        </h3>

        {tableGroups.map((group, gIdx) => {
          const isThree = group.length === 3;
          const labelCol = isThree ? 'w-[28%] sm:w-[25%]' : group.length === 2 ? 'w-[34%] sm:w-[28%]' : 'w-[40%]';
          return (
            <div
              key={`pb-group-${gIdx}`}
              className="bg-[var(--lc-surface)] border border-[var(--lc-border-strong)] rounded-2xl overflow-hidden shadow-xs"
            >
              <table className="w-full table-fixed border-collapse text-xs sm:text-sm">
                <thead>
                  <tr className="bg-[var(--lc-header)] border-b border-[var(--lc-border-strong)]">
                    <th
                      scope="col"
                      className={`${labelCol} px-2.5 sm:px-3.5 py-2.5 text-left font-bold text-[var(--lc-text)] border-r border-[var(--lc-border)]`}
                    >
                      Details
                    </th>
                    {group.map((entry) => {
                      const st = getTierStyles(entry.tier);
                      return (
                        <th
                          key={entry.columnId}
                          scope="col"
                          className="px-2 sm:px-3 py-2.5 text-right font-bold text-[var(--lc-text)] border-r border-[var(--lc-border)] last:border-r-0 break-words align-top"
                        >
                          <div className="leading-snug">{entry.displayLabel}</div>
                          {entry.tier === 'lowest' && (
                            <span className={`inline-block mt-1 px-1.5 py-0.5 rounded text-[9px] font-bold ${st.badge}`}>
                              Lowest
                            </span>
                          )}
                        </th>
                      );
                    })}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--lc-border)]">
                  <tr>
                    <th scope="row" className="px-2.5 sm:px-3.5 py-2.5 text-left font-medium text-[var(--lc-text-muted)] border-r border-[var(--lc-border)]">
                      Lens Cost
                    </th>
                    {group.map((entry) => (
                      <td key={entry.columnId} className="px-2 sm:px-3 py-2.5 text-right font-mono-tabular font-semibold text-teal-600 dark:text-teal-300 border-r border-[var(--lc-border)] last:border-r-0">
                        {formatCurrency(entry.costs.lensCost)}
                      </td>
                    ))}
                  </tr>
                  <tr className="bg-[var(--lc-surface-alt)]/60">
                    <th scope="row" className="px-2.5 sm:px-3.5 py-2.5 text-left font-medium text-[var(--lc-text-muted)] border-r border-[var(--lc-border)]">
                      Frame Cost
                    </th>
                    {group.map((entry) => (
                      <td key={entry.columnId} className="px-2 sm:px-3 py-2.5 text-right font-mono-tabular font-semibold text-amber-600 dark:text-amber-300 border-r border-[var(--lc-border)] last:border-r-0">
                        {formatCurrency(entry.costs.frameCost)}
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <th scope="row" className="px-2.5 sm:px-3.5 py-2.5 text-left font-medium text-[var(--lc-text-muted)] border-r border-[var(--lc-border)]">
                      Discount
                    </th>
                    {group.map((entry) => (
                      <td key={entry.columnId} className="px-2 sm:px-3 py-2.5 text-right font-mono-tabular font-semibold text-emerald-600 dark:text-emerald-300 border-r border-[var(--lc-border)] last:border-r-0">
                        {entry.costs.discountAmount > 0
                          ? `-${formatCurrency(entry.costs.discountAmount)}`
                          : '₹0'}
                      </td>
                    ))}
                  </tr>
                  <tr className="bg-[var(--lc-header)] border-t-2 border-[var(--lc-border-strong)]">
                    <th scope="row" className="px-2.5 sm:px-3.5 py-3 text-left font-bold text-[var(--lc-text)] border-r border-[var(--lc-border)]">
                      Final Price
                    </th>
                    {group.map((entry) => {
                      const st = getTierStyles(entry.tier);
                      return (
                        <td
                          key={entry.columnId}
                          className={`px-2 sm:px-3 py-3 text-right font-mono-tabular font-extrabold border-r border-[var(--lc-border)] last:border-r-0 ${st.price}`}
                        >
                          {formatCurrency(entry.costs.finalSpecsAmount)}
                        </td>
                      );
                    })}
                  </tr>
                </tbody>
              </table>
            </div>
          );
        })}
      </section>

      {/* 5. Final Price Comparison Graph (sorted lowest to highest) */}
      <section className="bg-[var(--lc-surface)] border border-[var(--lc-border)] rounded-2xl p-5 space-y-4 shadow-xs">
        <div className="flex items-center gap-2">
          <BarChart3 className="w-4 h-4 text-[var(--lc-accent-text)]" />
          <h3 className="font-display text-sm font-bold text-[var(--lc-text)]">
            Final Price Comparison
          </h3>
        </div>

        <div className="space-y-3.5">
          {sortedByPrice.map((entry) => {
            const st = getTierStyles(entry.tier);
            const pct =
              maxFinal > 0
                ? Math.max(4, (entry.costs.finalSpecsAmount / maxFinal) * 100)
                : 100;
            return (
              <div key={entry.columnId} className="space-y-1.5">
                <div className="flex flex-wrap items-baseline justify-between gap-2 text-xs">
                  <span className="font-bold text-[var(--lc-text)] break-words">
                    {entry.displayLabel}
                  </span>
                  <div className="flex items-center gap-2 font-mono-tabular shrink-0">
                    <span className={`font-extrabold ${st.price}`}>
                      {formatCurrency(entry.costs.finalSpecsAmount)}
                    </span>
                    <span className="text-[11px] text-[var(--lc-text-subtle)]">
                      {entry.tier === 'lowest'
                        ? '— Lowest Price'
                        : allEqual
                          ? ''
                          : `— +${formatCurrency(entry.diffFromLowest)}`}
                    </span>
                  </div>
                </div>
                <div className="w-full h-3 rounded-full bg-[var(--lc-surface-alt)] border border-[var(--lc-border)] overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all duration-300 ${st.bar}`}
                    style={{ width: `${pct}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* 6. Expandable Detailed Cost Breakdowns */}
      <section className="space-y-3">
        <h3 className="font-display text-sm font-bold text-[var(--lc-text)]">
          Detailed Cost Breakdown
        </h3>

        <div className="space-y-2.5">
          {sortedByPrice.map((entry) => {
            const st = getTierStyles(entry.tier);
            const isExpanded = Boolean(expandedBreakdownIds[entry.columnId]);
            return (
              <div
                key={entry.columnId}
                className={`bg-[var(--lc-surface)] border border-[var(--lc-border)] rounded-2xl overflow-hidden ${st.accentBorder}`}
              >
                <button
                  type="button"
                  onClick={() => toggleBreakdown(entry.columnId)}
                  aria-expanded={isExpanded}
                  className="w-full px-4 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-[var(--lc-hover)] transition-colors"
                >
                  <div className="flex flex-wrap items-center gap-2 min-w-0">
                    <span className="font-display text-sm font-bold text-[var(--lc-text)] break-words">
                      {entry.displayLabel}
                    </span>
                    {entry.tier === 'lowest' && (
                      <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${st.badge}`}>
                        Lowest Price
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-2.5 shrink-0">
                    <span className={`font-mono-tabular text-sm font-extrabold ${st.price}`}>
                      {formatCurrency(entry.costs.finalSpecsAmount)}
                    </span>
                    <ChevronDown
                      className={`w-4 h-4 text-[var(--lc-text-muted)] transition-transform ${
                        isExpanded ? 'rotate-180' : ''
                      }`}
                    />
                  </div>
                </button>

                {isExpanded && (
                  <div className="px-4 pb-4 pt-2 border-t border-[var(--lc-border)] space-y-3 text-xs">
                    <div>
                      <div className="text-[10px] font-bold uppercase tracking-wider text-[var(--lc-text-subtle)] mb-1.5">
                        Lens Details
                      </div>
                      <div className="flex items-center justify-between py-1">
                        <span className="text-[var(--lc-text-muted)]">Base Lens Cost</span>
                        <span className="font-mono-tabular font-semibold text-[var(--lc-text)]">
                          {formatCurrency(entry.costs.baseCost)}
                        </span>
                      </div>
                    </div>

                    {entry.costs.appliedCoatings.length > 0 && (
                      <div className="pt-2 border-t border-[var(--lc-border)]">
                        <div className="text-[10px] font-bold uppercase tracking-wider text-[var(--lc-text-subtle)] mb-1.5">
                          Selected Coatings
                        </div>
                        <div className="space-y-1">
                          {entry.costs.appliedCoatings.map((c) => (
                            <div
                              key={`${c.categoryId}-${c.variationId ?? 'manual'}`}
                              className="flex items-center justify-between gap-2 py-0.5"
                            >
                              <span className="text-[var(--lc-text-muted)]">
                                {c.categoryTitle}
                                {c.variationTitle ? ` — ${c.variationTitle}` : ''}
                              </span>
                              <span className="font-mono-tabular font-semibold text-[var(--lc-accent-text)] shrink-0">
                                {c.price === 0 ? '₹0 (Included)' : formatCurrency(c.price)}
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {entry.costs.others > 0 && (
                      <div className="pt-2 border-t border-[var(--lc-border)]">
                        <div className="text-[10px] font-bold uppercase tracking-wider text-[var(--lc-text-subtle)] mb-1.5">
                          Additional Charges
                        </div>
                        <div className="flex items-center justify-between py-0.5">
                          <span className="text-[var(--lc-text-muted)]">OTHERS</span>
                          <span className="font-mono-tabular font-semibold text-[var(--lc-text)]">
                            {formatCurrency(entry.costs.others)}
                          </span>
                        </div>
                      </div>
                    )}

                    <div className="pt-2 border-t border-[var(--lc-border)] flex items-center justify-between font-bold">
                      <span className="text-teal-600 dark:text-teal-300">Lens Cost</span>
                      <span className="font-mono-tabular text-teal-600 dark:text-teal-300">
                        {formatCurrency(entry.costs.lensCost)}
                      </span>
                    </div>

                    <div className="pt-2 border-t border-[var(--lc-border)]">
                      <div className="text-[10px] font-bold uppercase tracking-wider text-[var(--lc-text-subtle)] mb-1">
                        Frame Details
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-[var(--lc-text-muted)]">Frame Cost</span>
                        <span className="font-mono-tabular font-bold text-amber-600 dark:text-amber-300">
                          {formatCurrency(entry.costs.frameCost)}
                        </span>
                      </div>
                    </div>

                    <div className="pt-2 border-t border-[var(--lc-border)]">
                      <div className="text-[10px] font-bold uppercase tracking-wider text-[var(--lc-text-subtle)] mb-1">
                        Discount Details
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-[var(--lc-text-muted)]">Discount</span>
                        <span className="font-mono-tabular font-bold text-emerald-600 dark:text-emerald-300">
                          {entry.costs.discountAmount > 0
                            ? `-${formatCurrency(entry.costs.discountAmount)}`
                            : '₹0'}
                        </span>
                      </div>
                    </div>

                    <div className="pt-2.5 border-t-2 border-[var(--lc-border-strong)] flex items-center justify-between text-sm font-extrabold">
                      <span className="text-[var(--lc-text)]">Final Specs Amount</span>
                      <span className={`font-mono-tabular ${st.price}`}>
                        {formatCurrency(entry.costs.finalSpecsAmount)}
                      </span>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* 7. Expandable Frame vs Lens Cost Chart (collapsed by default) */}
      <section className="bg-[var(--lc-surface)] border border-[var(--lc-border)] rounded-2xl overflow-hidden">
        <button
          type="button"
          onClick={() => setFrameChartOpen((v) => !v)}
          aria-expanded={frameChartOpen}
          className="w-full px-5 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-[var(--lc-hover)] transition-colors"
        >
          <span className="font-display text-sm font-bold text-[var(--lc-text)]">
            Frame vs Lens Cost
          </span>
          <ChevronDown
            className={`w-4 h-4 text-[var(--lc-text-muted)] transition-transform ${
              frameChartOpen ? 'rotate-180' : ''
            }`}
          />
        </button>

        {frameChartOpen && (
          <div className="px-5 pb-5 pt-2 border-t border-[var(--lc-border)] space-y-4">
            <div className="flex flex-wrap items-center gap-4 text-[11px] font-semibold">
              <span className="inline-flex items-center gap-1.5 text-teal-600 dark:text-teal-300">
                <span className="w-3 h-3 rounded bg-teal-500 inline-block" />
                Lens Cost
              </span>
              <span className="inline-flex items-center gap-1.5 text-amber-600 dark:text-amber-300">
                <span className="w-3 h-3 rounded bg-amber-500 inline-block" />
                Frame Cost
              </span>
              <span className="text-[var(--lc-text-subtle)]">
                Gross = Lens + Frame (before discount)
              </span>
            </div>

            {entries.map((entry) => {
              const gross = entry.costs.grossSpecsCost;
              const lensPct = gross > 0 ? (entry.costs.lensCost / gross) * 100 : 0;
              const framePct = gross > 0 ? (entry.costs.frameCost / gross) * 100 : 0;
              return (
                <div key={entry.columnId} className="space-y-1.5">
                  <div className="font-display text-xs font-bold text-[var(--lc-text)]">
                    {entry.displayLabel}
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                    <span className="font-mono-tabular font-semibold text-teal-600 dark:text-teal-300">
                      Lens: {formatCurrency(entry.costs.lensCost)}
                    </span>
                    <span className="font-mono-tabular font-semibold text-amber-600 dark:text-amber-300">
                      Frame: {formatCurrency(entry.costs.frameCost)}
                    </span>
                    <span className="font-mono-tabular text-[var(--lc-text-subtle)]">
                      Gross: {formatCurrency(gross)}
                    </span>
                  </div>
                  <div className="w-full h-3 rounded-full bg-[var(--lc-surface-alt)] border border-[var(--lc-border)] overflow-hidden flex">
                    {lensPct > 0 && (
                      <div className="h-full bg-teal-500" style={{ width: `${lensPct}%` }} />
                    )}
                    {framePct > 0 && (
                      <div className="h-full bg-amber-500" style={{ width: `${framePct}%` }} />
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
