import { ArrowLeft, Award, BarChart3, Info, RotateCcw, Sparkles, TrendingDown } from 'lucide-react';
import {
  type Brand,
  type BrandColumnState,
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
  const costs = computeBrandCosts(column, brand.baseCost);

  return (
    <div className="max-w-2xl mx-auto space-y-6">
      <div className="flex items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-2xl font-bold text-[var(--lc-text)]">
            Lens Comparison
          </h2>
          <p className="text-sm text-[var(--lc-text-muted)] mt-1">
            Brand: <span className="font-semibold text-[var(--lc-text)]">{brand.name}</span>
          </p>
        </div>

        <div className="flex items-center gap-2.5 shrink-0 no-print">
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

      <div className="bg-[var(--lc-surface)] border border-[var(--lc-border-strong)] rounded-2xl overflow-hidden divide-y divide-[var(--lc-border)] shadow-sm">
        {/* Final Specs Amount */}
        <div className="bg-emerald-600 text-white px-6 py-5 flex items-center justify-between">
          <div>
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold uppercase tracking-wider text-emerald-100">
                {column.dChecked ? 'After Discount Deduction' : 'Total Specs Cost'}
              </span>
              <span className="px-2 py-0.5 text-[10px] font-bold bg-white/20 rounded-full text-white">
                Lowest Price
              </span>
            </div>
            <h3 className="font-display text-lg font-bold">Final Specs Amount</h3>
          </div>
          <span className="font-mono-tabular text-3xl font-bold">
            {formatCurrency(costs.finalSpecsAmount)}
          </span>
        </div>

        {/* Frame Cost */}
        <div className="px-6 py-4 flex items-center justify-between bg-[var(--lc-surface)]">
          <span className="text-sm font-semibold text-[var(--lc-text-muted)]">Frame Cost</span>
          <span className="font-mono-tabular text-lg font-semibold text-[var(--lc-text)]">
            {formatCurrency(costs.frameCost)}
          </span>
        </div>

        {/* Lens Cost */}
        <div className="px-6 py-4 flex items-center justify-between bg-[var(--lc-surface)]">
          <span className="text-sm font-semibold text-[var(--lc-text-muted)]">Lens Cost</span>
          <span className="font-mono-tabular text-lg font-semibold text-[var(--lc-text)]">
            {formatCurrency(costs.lensCost)}
          </span>
        </div>

        {/* Discount Amount */}
        {column.dChecked && (
          <div className="px-6 py-3.5 flex items-center justify-between bg-[var(--lc-surface-alt)] text-sm">
            <span className="font-medium text-[var(--lc-text-muted)]">Discount Amount</span>
            <span className="font-mono-tabular font-semibold text-amber-700 dark:text-amber-200">
              -{formatCurrency(costs.discountAmount)}
            </span>
          </div>
        )}
      </div>

      {/* Itemized Breakdown */}
      <div className="bg-[var(--lc-surface)] border border-[var(--lc-border)] rounded-2xl p-6 shadow-sm">
        <h3 className="font-display text-sm font-semibold text-[var(--lc-text)] mb-4">
          Lens Cost Breakdown
        </h3>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
          <div className="p-3 rounded-xl bg-[var(--lc-input)] border border-[var(--lc-border)]">
            <div className="text-[var(--lc-text-subtle)]">Base Cost</div>
            <div className="mt-1 font-mono-tabular font-semibold text-[var(--lc-text)]">
              {formatCurrency(costs.baseCost)}
            </div>
          </div>
          <div className="p-3 rounded-xl bg-[var(--lc-input)] border border-[var(--lc-border)]">
            <div className="text-[var(--lc-text-subtle)]">ARC</div>
            <div className="mt-1 font-mono-tabular font-semibold text-[var(--lc-text)]">
              {formatCurrency(costs.arc)}
            </div>
          </div>
          <div className="p-3 rounded-xl bg-[var(--lc-input)] border border-[var(--lc-border)]">
            <div className="text-[var(--lc-text-subtle)]">BLUCUT</div>
            <div className="mt-1 font-mono-tabular font-semibold text-[var(--lc-text)]">
              {formatCurrency(costs.blucut)}
            </div>
          </div>
          <div className="p-3 rounded-xl bg-[var(--lc-input)] border border-[var(--lc-border)]">
            <div className="text-[var(--lc-text-subtle)]">BLUCUT PREMIUM</div>
            <div className="mt-1 font-mono-tabular font-semibold text-[var(--lc-text)]">
              {formatCurrency(costs.blucutPremium)}
            </div>
          </div>
          <div className="p-3 rounded-xl bg-[var(--lc-input)] border border-[var(--lc-border)]">
            <div className="text-[var(--lc-text-subtle)]">PHOTOCHROM</div>
            <div className="mt-1 font-mono-tabular font-semibold text-[var(--lc-text)]">
              {formatCurrency(costs.photochrom)}
            </div>
          </div>
          <div className="p-3 rounded-xl bg-[var(--lc-input)] border border-[var(--lc-border)]">
            <div className="text-[var(--lc-text-subtle)]">UV</div>
            <div className="mt-1 font-mono-tabular font-semibold text-[var(--lc-text)]">
              {formatCurrency(costs.uv)}
            </div>
          </div>
          <div className="p-3 rounded-xl bg-[var(--lc-input)] border border-[var(--lc-border)]">
            <div className="text-[var(--lc-text-subtle)]">PHOTOCHROM PREMIUM</div>
            <div className="mt-1 font-mono-tabular font-semibold text-[var(--lc-text)]">
              {formatCurrency(costs.photochromPremium)}
            </div>
          </div>
          <div className="p-3 rounded-xl bg-[var(--lc-input)] border border-[var(--lc-border)]">
            <div className="text-[var(--lc-text-subtle)]">OTHERS</div>
            <div className="mt-1 font-mono-tabular font-semibold text-[var(--lc-text)]">
              {formatCurrency(costs.others)}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

interface MultiComparisonProps {
  columns: BrandColumnState[];
  brandsById: Map<string, Brand>;
  onBack: () => void;
  onRequestReset: () => void;
}

export function MultiBrandComparisonView({
  columns,
  brandsById,
  onBack,
  onRequestReset,
}: MultiComparisonProps) {
  const rows = columns.map((col, idx) => {
    const brand = brandsById.get(col.brandId);
    const costs = computeBrandCosts(col, brand?.baseCost ?? 0);
    return {
      columnId: col.columnId,
      brandName: brand?.name ?? `Brand ${idx + 1}`,
      dChecked: col.dChecked,
      costs,
    };
  });

  const anyDEnabled = rows.some((r) => r.dChecked);
  const minFinalPrice = rows.length > 0 ? Math.min(...rows.map((r) => r.costs.finalSpecsAmount)) : 0;
  const maxFinalPrice = rows.length > 0 ? Math.max(...rows.map((r) => r.costs.finalSpecsAmount)) : 0;
  const maxPossibleSavings = Math.max(0, maxFinalPrice - minFinalPrice);
  const savingsPct =
    maxFinalPrice > 0 && maxPossibleSavings > 0
      ? Math.round((maxPossibleSavings / maxFinalPrice) * 100)
      : 0;
  const isTwoBrandCompact = rows.length === 2;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="font-display text-2xl font-bold text-[var(--lc-text)]">
            Lens Comparison
          </h2>
          <p className="text-sm text-[var(--lc-text-muted)] mt-1">
            Side-by-side comparison across {rows.length} selected brands.
          </p>
        </div>

        <div className="flex items-center gap-2.5 shrink-0 no-print">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-[var(--lc-text)] bg-[var(--lc-surface)] hover:bg-[var(--lc-hover)] border border-[var(--lc-border-strong)] rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Back to Sheet
          </button>
          <button
            type="button"
            onClick={onRequestReset}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-[var(--lc-text)] bg-[var(--lc-surface)] hover:bg-[var(--lc-hover)] border border-[var(--lc-border-strong)] rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset
          </button>
        </div>
      </div>

      <div className="bg-[var(--lc-surface)] border border-[var(--lc-border-strong)] rounded-2xl overflow-hidden shadow-sm">
        <div className={`spreadsheet-scroll ${isTwoBrandCompact ? 'overflow-x-hidden sm:overflow-x-auto' : 'overflow-x-auto'}`}>
          <table className={`w-full border-collapse ${isTwoBrandCompact ? 'table-fixed sm:table-auto text-xs sm:text-sm' : 'text-sm'}`}>
            <thead>
              <tr className="bg-[var(--lc-header)] border-b border-[var(--lc-border-strong)]">
                <th
                  scope="col"
                  className={`sticky left-0 z-20 bg-[var(--lc-header)] border-r-2 border-[var(--lc-border-strong)] text-left font-bold text-[var(--lc-text)] ${
                    isTwoBrandCompact
                      ? 'w-[32%] sm:w-[215px] sm:min-w-[215px] px-2 sm:px-4 py-3 sm:py-4 text-[11px] sm:text-xs'
                      : 'w-[148px] min-w-[148px] sm:w-[215px] sm:min-w-[215px] px-4 py-4 text-xs'
                  }`}
                >
                  Brand Name
                </th>
                {rows.map((item) => {
                  const isLowest = item.costs.finalSpecsAmount === minFinalPrice;
                  const diff = item.costs.finalSpecsAmount - minFinalPrice;
                  return (
                    <th
                      key={item.columnId}
                      scope="col"
                      className={`border-r border-[var(--lc-border)] last:border-r-0 text-left font-display font-bold text-[var(--lc-text)] ${
                        isTwoBrandCompact
                          ? 'w-[34%] sm:w-auto sm:min-w-[200px] px-2 sm:px-4 py-3 sm:py-4 text-xs sm:text-sm'
                          : 'min-w-[200px] px-4 py-4 text-sm'
                      }`}
                    >
                      <div className="flex flex-col gap-1">
                        <span>{item.brandName}</span>
                        {isLowest ? (
                          <span className="inline-flex items-center px-2 py-0.5 text-[10px] font-bold bg-emerald-500/20 text-emerald-600 dark:text-emerald-300 rounded-full w-fit border border-emerald-500/30">
                            Lowest Price
                          </span>
                        ) : (
                          <span className="text-[11px] font-normal text-[var(--lc-text-subtle)] font-mono-tabular">
                            +{formatCurrency(diff)} vs lowest
                          </span>
                        )}
                      </div>
                    </th>
                  );
                })}
              </tr>
            </thead>

            <tbody className="divide-y divide-[var(--lc-border)]">
              {/* Row 1 (TOP): Final Specs Amount */}
              <tr>
                <th
                  scope="row"
                  className="sticky left-0 z-20 bg-emerald-700 text-white border-r-2 border-emerald-800 px-4 py-4 text-left text-xs font-bold uppercase tracking-wide"
                >
                  Final Specs Amount
                </th>
                {rows.map((item) => (
                  <td
                    key={item.columnId}
                    className="bg-emerald-600 text-white border-r border-emerald-500 last:border-r-0 px-4 py-4 font-mono-tabular text-lg font-bold"
                  >
                    {formatCurrency(item.costs.finalSpecsAmount)}
                  </td>
                ))}
              </tr>

              {/* Row 2: Frame Cost */}
              <tr className="bg-[var(--lc-surface)]">
                <th
                  scope="row"
                  className="sticky left-0 z-20 bg-[var(--lc-surface)] border-r-2 border-[var(--lc-border-strong)] px-4 py-3.5 text-left text-xs font-semibold text-[var(--lc-text-muted)]"
                >
                  Frame Cost
                </th>
                {rows.map((item) => (
                  <td
                    key={item.columnId}
                    className="border-r border-[var(--lc-border)] last:border-r-0 px-4 py-3.5 font-mono-tabular text-sm font-semibold text-[var(--lc-text)]"
                  >
                    {formatCurrency(item.costs.frameCost)}
                  </td>
                ))}
              </tr>

              {/* Row 3: Lens Cost */}
              <tr className="bg-[var(--lc-surface-alt)]">
                <th
                  scope="row"
                  className="sticky left-0 z-20 bg-[var(--lc-surface-alt)] border-r-2 border-[var(--lc-border-strong)] px-4 py-3.5 text-left text-xs font-semibold text-[var(--lc-text-muted)]"
                >
                  Lens Cost
                </th>
                {rows.map((item) => (
                  <td
                    key={item.columnId}
                    className="border-r border-[var(--lc-border)] last:border-r-0 px-4 py-3.5 font-mono-tabular text-sm font-semibold text-[var(--lc-text)]"
                  >
                    {formatCurrency(item.costs.lensCost)}
                  </td>
                ))}
              </tr>

              {/* Row 4: Discount Amount */}
              {anyDEnabled && (
                <tr className="bg-[var(--lc-surface)] border-t border-[var(--lc-border)]">
                  <th
                    scope="row"
                    className="sticky left-0 z-20 bg-[var(--lc-surface)] border-r-2 border-[var(--lc-border-strong)] px-4 py-3 text-left text-xs font-semibold text-[var(--lc-text-muted)]"
                  >
                    Discount Amount
                  </th>
                  {rows.map((item) => (
                    <td
                      key={item.columnId}
                      className="border-r border-[var(--lc-border)] last:border-r-0 px-4 py-3 font-mono-tabular text-sm text-amber-700 dark:text-amber-200"
                    >
                      {item.dChecked ? `-${formatCurrency(item.costs.discountAmount)}` : '—'}
                    </td>
                  ))}
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Customer-Friendly Visual Comparison & Price Insights */}
      {rows.length > 0 && (
        <div className="space-y-6">
          {/* Summary Insight Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="p-4 rounded-2xl bg-[var(--lc-surface)] border border-[var(--lc-border)] shadow-sm space-y-1">
              <div className="flex items-center gap-2 text-xs font-semibold text-emerald-400">
                <Award className="w-4 h-4 shrink-0" />
                <span>Most Affordable Option</span>
              </div>
              <div className="font-display text-lg font-bold text-[var(--lc-text)] truncate">
                {rows.find((r) => r.costs.finalSpecsAmount === minFinalPrice)?.brandName ?? '—'}
              </div>
              <p className="text-xs text-[var(--lc-text-muted)] font-mono-tabular">
                Lowest calculated final price: {formatCurrency(minFinalPrice)}
              </p>
            </div>

            <div className="p-4 rounded-2xl bg-[var(--lc-surface)] border border-[var(--lc-border)] shadow-sm space-y-1">
              <div className="flex items-center gap-2 text-xs font-semibold text-[var(--lc-accent-text)]">
                <TrendingDown className="w-4 h-4 shrink-0" />
                <span>Potential Price Savings</span>
              </div>
              <div className="font-display text-lg font-bold text-[var(--lc-text)] font-mono-tabular">
                {maxPossibleSavings > 0 ? formatCurrency(maxPossibleSavings) : 'Equal Pricing'}
              </div>
              <p className="text-xs text-[var(--lc-text-muted)]">
                {maxPossibleSavings > 0
                  ? `Up to ${savingsPct}% difference between highest and lowest total`
                  : 'All selected brands have the same final calculated amount'}
              </p>
            </div>

            <div className="p-4 rounded-2xl bg-[var(--lc-surface)] border border-[var(--lc-border)] shadow-sm space-y-1">
              <div className="flex items-center gap-2 text-xs font-semibold text-[var(--lc-soft-text)]">
                <Sparkles className="w-4 h-4 shrink-0" />
                <span>Highest-Priced Total</span>
              </div>
              <div className="font-display text-lg font-bold text-[var(--lc-text)] truncate">
                {rows.find((r) => r.costs.finalSpecsAmount === maxFinalPrice)?.brandName ?? '—'}
              </div>
              <p className="text-xs text-[var(--lc-text-muted)] font-mono-tabular">
                Final calculated amount: {formatCurrency(maxFinalPrice)}
              </p>
            </div>
          </div>

          {/* Charts Grid */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Chart 1: Final Spectacles Amount Horizontal Bar Chart */}
            <section className="bg-[var(--lc-surface)] border border-[var(--lc-border)] rounded-2xl p-5 sm:p-6 space-y-4 shadow-sm">
              <div className="flex items-center gap-2">
                <BarChart3 className="w-4 h-4 text-[var(--lc-accent-text)]" />
                <h3 className="font-display text-base font-bold text-[var(--lc-text)]">
                  Final Spectacles Amount Comparison
                </h3>
              </div>

              <div className="space-y-3.5">
                {rows.map((item) => {
                  const isLowest = item.costs.finalSpecsAmount === minFinalPrice;
                  const pct =
                    maxFinalPrice > 0
                      ? Math.max(4, Math.round((item.costs.finalSpecsAmount / maxFinalPrice) * 100))
                      : 0;
                  const diff = item.costs.finalSpecsAmount - minFinalPrice;

                  return (
                    <div key={item.columnId} className="space-y-1.5">
                      <div className="flex items-baseline justify-between gap-2 text-xs">
                        <span className="font-semibold text-[var(--lc-text)] truncate">
                          {item.brandName}
                          {isLowest && (
                            <span className="ml-2 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/20 text-emerald-400 border border-emerald-500/30">
                              Lowest
                            </span>
                          )}
                        </span>
                        <span className="font-mono-tabular font-bold text-[var(--lc-text)] shrink-0">
                          {formatCurrency(item.costs.finalSpecsAmount)}
                          {!isLowest && diff > 0 && (
                            <span className="ml-1.5 text-[11px] font-normal text-[var(--lc-text-subtle)]">
                              (+{formatCurrency(diff)})
                            </span>
                          )}
                        </span>
                      </div>
                      <div className="w-full h-3 rounded-full bg-[var(--lc-surface-alt)] border border-[var(--lc-border)] overflow-hidden">
                        <div
                          className={`h-full rounded-full transition-all duration-300 ${
                            isLowest ? 'bg-emerald-500' : 'bg-[var(--lc-accent)]'
                          }`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>

            {/* Chart 2: Frame Cost vs Lens Cost Breakdown */}
            <section className="bg-[var(--lc-surface)] border border-[var(--lc-border)] rounded-2xl p-5 sm:p-6 space-y-4 shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-display text-base font-bold text-[var(--lc-text)]">
                  Frame vs Lens Cost Breakdown
                </h3>
                <div className="flex items-center gap-3 text-[11px] text-[var(--lc-text-muted)]">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-sm bg-[var(--lc-accent)]" />
                    Lens Cost
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-sm bg-amber-500" />
                    Frame Cost
                  </span>
                </div>
              </div>

              <div className="space-y-3.5">
                {rows.map((item) => {
                  const gross = item.costs.lensCost + item.costs.frameCost;
                  const lensPct = gross > 0 ? Math.round((item.costs.lensCost / gross) * 100) : 0;
                  const framePct = gross > 0 ? Math.max(0, 100 - lensPct) : 0;

                  return (
                    <div key={item.columnId} className="space-y-1.5">
                      <div className="flex items-baseline justify-between gap-2 text-xs">
                        <span className="font-semibold text-[var(--lc-text)] truncate">
                          {item.brandName}
                        </span>
                        <span className="font-mono-tabular text-[11px] text-[var(--lc-text-muted)] shrink-0">
                          Lens {formatCurrency(item.costs.lensCost)} · Frame{' '}
                          {formatCurrency(item.costs.frameCost)}
                        </span>
                      </div>
                      <div className="w-full h-3 rounded-full bg-[var(--lc-surface-alt)] border border-[var(--lc-border)] overflow-hidden flex">
                        {gross > 0 && (
                          <>
                            <div
                              className="h-full bg-[var(--lc-accent)] transition-all duration-300"
                              style={{ width: `${lensPct}%` }}
                            />
                            <div
                              className="h-full bg-amber-500 transition-all duration-300"
                              style={{ width: `${framePct}%` }}
                            />
                          </>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          </div>

          {/* Product Details & Price-Based Note */}
          <div className="p-4 rounded-2xl bg-[var(--lc-surface-alt)] border border-[var(--lc-border)] flex items-start gap-2.5 text-xs text-[var(--lc-text-muted)] leading-relaxed">
            <Info className="w-4 h-4 text-[var(--lc-accent-text)] shrink-0 mt-0.5" />
            <span>
              Comparison highlights are based solely on calculated pricing and verified brand specifications. Clinical lens suitability depends on the patient&apos;s prescription and optometrist guidance.
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
