import { AlertTriangle, Calculator, Plus, RotateCcw } from 'lucide-react';
import {
  type Brand,
  type BrandColumnState,
  computeBrandCosts,
  formatCurrency,
  sanitizeDecimalInput,
} from '../types/lenschoose';

interface SingleBrandFormProps {
  column: BrandColumnState;
  brandsById: Map<string, Brand>;
  activeBrands: Brand[];
  onUpdateColumn: (columnId: string, updater: (prev: BrandColumnState) => BrandColumnState) => void;
  onAddSecondBrand: () => void;
  onCalculate: () => void;
  onRequestReset: () => void;
}

export function SingleBrandForm({
  column,
  brandsById,
  activeBrands,
  onUpdateColumn,
  onAddSecondBrand,
  onCalculate,
  onRequestReset,
}: SingleBrandFormProps) {
  const selectedBrand = column.brandId ? brandsById.get(column.brandId) : undefined;
  const isInvalidOrInactive = Boolean(
    column.brandId && (!selectedBrand || !selectedBrand.isActive),
  );
  const baseCost = selectedBrand && selectedBrand.isActive ? selectedBrand.baseCost : 0;
  const costs = computeBrandCosts(column, baseCost);

  const handleDecimalChange = (
    field:
      | 'frameCost'
      | 'arc'
      | 'blucut'
      | 'blucutPremium'
      | 'photochrom'
      | 'uvAmount'
      | 'photochromPremiumAmount'
      | 'othersAmount'
      | 'dAmount',
    raw: string,
  ) => {
    const clean = sanitizeDecimalInput(raw);
    if (clean === null) return;
    onUpdateColumn(column.columnId, (prev) => ({
      ...prev,
      [field]: clean,
    }));
  };

  const canCalculate = Boolean(
    selectedBrand && selectedBrand.isActive && !costs.isDiscountExceeding,
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="font-display text-2xl font-bold text-[var(--lc-text)]">
            Single-Brand Calculation
          </h2>
          <p className="text-sm text-[var(--lc-text-muted)] mt-1">
            Select a lens brand, enter frame and coating charges, or add a second brand to open the Excel-style comparison sheet.
          </p>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={onAddSecondBrand}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[var(--lc-soft-text)] bg-[var(--lc-soft-bg)] hover:bg-[var(--lc-soft-hover)] border border-[var(--lc-border-strong)] rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            Add Brand to Compare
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

      {/* Live Final Specs Amount prominently at the TOP in green */}
      <div className="bg-emerald-600 text-white border border-emerald-500 rounded-xl px-6 py-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-emerald-100">
            Live Calculation
          </p>
          <h3 className="font-display text-lg font-bold">
            Final Specs Amount
          </h3>
        </div>
        <div className="flex flex-wrap items-baseline gap-6">
          <div className="text-right">
            <span className="block text-xs text-emerald-100">Frame Cost</span>
            <span className="font-mono-tabular text-sm font-semibold">
              {formatCurrency(costs.frameCost)}
            </span>
          </div>
          <div className="text-right">
            <span className="block text-xs text-emerald-100">Lens Cost</span>
            <span className="font-mono-tabular text-sm font-semibold">
              {formatCurrency(costs.lensCost)}
            </span>
          </div>
          {column.dChecked && (
            <div className="text-right">
              <span className="block text-xs text-emerald-100">Discount</span>
              <span className="font-mono-tabular text-sm font-semibold">
                -{formatCurrency(costs.discountAmount)}
              </span>
            </div>
          )}
          <div className="text-right">
            <span className="block text-xs text-emerald-100">Final Specs Amount</span>
            <span className="font-mono-tabular text-2xl sm:text-3xl font-bold">
              {formatCurrency(costs.finalSpecsAmount)}
            </span>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-8 bg-[var(--lc-surface)] border border-[var(--lc-border)] rounded-xl p-6 space-y-6">
          {/* Brand Dropdown & Read-only Base Cost */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
            <div>
              <label
                htmlFor="single-brand-select"
                className="block text-sm font-medium text-[var(--lc-text)] mb-1.5"
              >
                Select Brand
              </label>
              <select
                id="single-brand-select"
                value={column.brandId}
                onChange={(e) =>
                  onUpdateColumn(column.columnId, (prev) => ({
                    ...prev,
                    brandId: e.target.value,
                  }))
                }
                className="w-full h-11 px-3 rounded-lg border border-[var(--lc-border-strong)] bg-[var(--lc-input)] text-sm text-[var(--lc-text)] focus:outline-none focus:ring-2 focus:ring-[var(--lc-accent)] focus:border-[var(--lc-accent)]"
              >
                <option value="">-- Choose an active brand --</option>
                {activeBrands.map((brand) => (
                  <option key={brand.id} value={brand.id}>
                    {brand.name} ({formatCurrency(brand.baseCost)})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-sm font-medium text-[var(--lc-text)] mb-1.5">
                Base Cost (Read-Only)
              </label>
              <div className="h-11 px-3.5 rounded-lg border border-[var(--lc-border)] bg-[var(--lc-surface-alt)] flex items-center justify-between text-sm font-mono-tabular font-semibold text-[var(--lc-text)]">
                <span>{selectedBrand && selectedBrand.isActive ? formatCurrency(baseCost) : '₹0'}</span>
                <span className="text-xs font-sans font-normal text-[var(--lc-text-subtle)]">Master Rate</span>
              </div>
            </div>
          </div>

          {isInvalidOrInactive && (
            <div className="flex items-start gap-2.5 p-3.5 rounded-lg bg-[var(--lc-warn-bg)] border border-[var(--lc-warn-border)] text-[var(--lc-warn-text)] text-xs">
              <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-300 shrink-0 mt-0.5" />
              <span>
                The previously selected brand was deactivated or deleted by Admin. Please choose another valid active brand above.
              </span>
            </div>
          )}

          {/* Frame Cost */}
          <div className="pt-2 border-t border-[var(--lc-border)]">
            <label
              htmlFor="single-frame-cost"
              className="block text-sm font-medium text-[var(--lc-text)] mb-1.5"
            >
              Frame Cost (₹)
            </label>
            <input
              id="single-frame-cost"
              type="text"
              inputMode="decimal"
              placeholder="0"
              value={column.frameCost}
              onChange={(e) => handleDecimalChange('frameCost', e.target.value)}
              className="w-full sm:w-64 h-11 px-3.5 rounded-lg border border-[var(--lc-border-strong)] bg-[var(--lc-input)] text-sm font-mono-tabular text-[var(--lc-text)] placeholder:text-[var(--lc-text-subtle)] focus:outline-none focus:ring-2 focus:ring-[var(--lc-accent)] focus:border-[var(--lc-accent)]"
            />
          </div>

          {/* Direct Amount Fields (No Checkboxes) */}
          <div className="pt-4 border-t border-[var(--lc-border)]">
            <h3 className="text-sm font-semibold text-[var(--lc-text)] mb-3">
              Direct Lens Amount Fields
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {(
                [
                  { key: 'arc', label: 'ARC' },
                  { key: 'blucut', label: 'BLUCUT' },
                  { key: 'blucutPremium', label: 'BLUCUT PREMIUM' },
                  { key: 'photochrom', label: 'PHOTOCHROM' },
                ] as const
              ).map((item) => (
                <div key={item.key}>
                  <label
                    htmlFor={`single-${item.key}`}
                    className="block text-xs font-medium text-[var(--lc-text-muted)] mb-1.5"
                  >
                    {item.label} (₹)
                  </label>
                  <input
                    id={`single-${item.key}`}
                    type="text"
                    inputMode="decimal"
                    placeholder="0"
                    value={column[item.key]}
                    onChange={(e) => handleDecimalChange(item.key, e.target.value)}
                    className="w-full h-10 px-3 rounded-lg border border-[var(--lc-border-strong)] bg-[var(--lc-input)] text-sm font-mono-tabular text-[var(--lc-text)] placeholder:text-[var(--lc-text-subtle)] focus:outline-none focus:ring-2 focus:ring-[var(--lc-accent)] focus:border-[var(--lc-accent)]"
                  />
                </div>
              ))}
            </div>
          </div>

          {/* Optional Lens Options (Checkboxes) */}
          <div className="pt-4 border-t border-[var(--lc-border)]">
            <h3 className="text-sm font-semibold text-[var(--lc-text)] mb-3">
              Optional Lens Options
            </h3>
            <div className="space-y-3">
              {(
                [
                  { checkKey: 'uvChecked', amountKey: 'uvAmount', label: 'UV' },
                  {
                    checkKey: 'photochromPremiumChecked',
                    amountKey: 'photochromPremiumAmount',
                    label: 'PHOTOCHROM PREMIUM',
                  },
                  { checkKey: 'othersChecked', amountKey: 'othersAmount', label: 'OTHERS' },
                ] as const
              ).map((opt) => (
                <div
                  key={opt.checkKey}
                  className="flex flex-col sm:flex-row sm:items-center gap-3 py-2 border-b border-[var(--lc-border)] last:border-b-0"
                >
                  <label className="inline-flex items-center gap-2.5 text-sm font-medium text-[var(--lc-text)] cursor-pointer min-w-[210px]">
                    <input
                      type="checkbox"
                      checked={column[opt.checkKey]}
                      onChange={(e) =>
                        onUpdateColumn(column.columnId, (prev) => ({
                          ...prev,
                          [opt.checkKey]: e.target.checked,
                        }))
                      }
                      className="w-4 h-4 rounded border-[var(--lc-border-strong)] bg-[var(--lc-input)] accent-[var(--lc-accent)] focus:ring-[var(--lc-accent)]"
                    />
                    <span>{opt.label}</span>
                  </label>
                  {column[opt.checkKey] && (
                    <input
                      type="text"
                      inputMode="decimal"
                      placeholder="Enter amount (₹)"
                      value={column[opt.amountKey]}
                      onChange={(e) => handleDecimalChange(opt.amountKey, e.target.value)}
                      className="w-full sm:w-52 h-10 px-3 rounded-lg border border-[var(--lc-border-strong)] bg-[var(--lc-input)] text-sm font-mono-tabular text-[var(--lc-text)] placeholder:text-[var(--lc-text-subtle)] focus:outline-none focus:ring-2 focus:ring-[var(--lc-accent)] focus:border-[var(--lc-accent)]"
                    />
                  )}
                </div>
              ))}
            </div>
          </div>

          {/* Separate D Checkbox (Strictly labeled D) */}
          <div className="pt-4 border-t border-[var(--lc-border-strong)] space-y-2">
            <div className="flex flex-col sm:flex-row sm:items-center gap-3">
              <label className="inline-flex items-center gap-2.5 text-sm font-semibold text-[var(--lc-text)] cursor-pointer min-w-[210px]">
                <input
                  type="checkbox"
                  checked={column.dChecked}
                  onChange={(e) =>
                    onUpdateColumn(column.columnId, (prev) => ({
                      ...prev,
                      dChecked: e.target.checked,
                    }))
                  }
                  className="w-4 h-4 rounded border-[var(--lc-border-strong)] bg-[var(--lc-input)] accent-[var(--lc-accent)] focus:ring-[var(--lc-accent)]"
                />
                <span>D</span>
              </label>
              {column.dChecked && (
                <input
                  type="text"
                  inputMode="decimal"
                  aria-label="Discount Amount"
                  placeholder="Discount Amount (₹)"
                  value={column.dAmount}
                  onChange={(e) => handleDecimalChange('dAmount', e.target.value)}
                  className={`w-full sm:w-52 h-10 px-3 rounded-lg border bg-[var(--lc-input)] text-sm font-mono-tabular text-[var(--lc-text)] placeholder:text-[var(--lc-text-subtle)] focus:outline-none focus:ring-2 ${
                    costs.isDiscountExceeding
                      ? 'border-red-500 focus:ring-red-500'
                      : 'border-[var(--lc-border-strong)] focus:ring-[var(--lc-accent)] focus:border-[var(--lc-accent)]'
                  }`}
                />
              )}
            </div>
            {costs.isDiscountExceeding && (
              <p className="text-xs font-medium text-red-600 dark:text-red-300">
                Discount Amount ({formatCurrency(costs.discountAmount)}) cannot exceed Gross Specs Cost ({formatCurrency(costs.grossSpecsCost)}).
              </p>
            )}
          </div>
        </div>

        {/* Live Calculation Summary & Calculate Action */}
        <div className="lg:col-span-4 bg-[var(--lc-surface)] border border-[var(--lc-border)] rounded-xl p-6 space-y-5">
          <div>
            <h3 className="font-display text-base font-semibold text-[var(--lc-text)]">
              Live Cost Preview
            </h3>
            <p className="text-xs text-[var(--lc-text-subtle)] mt-1">
              Updates automatically as values change.
            </p>
          </div>

          <div className="space-y-3 pt-2 border-t border-[var(--lc-border)] text-sm">
            <div className="flex items-center justify-between">
              <span className="text-[var(--lc-text-muted)]">Base Cost</span>
              <span className="font-mono-tabular font-medium text-[var(--lc-text)]">
                {formatCurrency(costs.baseCost)}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-[var(--lc-text-muted)]">Lens Cost</span>
              <span className="font-mono-tabular font-semibold text-[var(--lc-text)]">
                {formatCurrency(costs.lensCost)}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-[var(--lc-text-muted)]">Frame Cost</span>
              <span className="font-mono-tabular font-medium text-[var(--lc-text)]">
                {formatCurrency(costs.frameCost)}
              </span>
            </div>
            {column.dChecked && (
              <>
                <div className="flex items-center justify-between text-xs text-[var(--lc-text-muted)] pt-1 border-t border-[var(--lc-border)]">
                  <span>Gross Specs Cost</span>
                  <span className="font-mono-tabular font-medium text-[var(--lc-text)]">
                    {formatCurrency(costs.grossSpecsCost)}
                  </span>
                </div>
                <div className="flex items-center justify-between text-xs text-amber-700 dark:text-amber-200">
                  <span>Discount Amount</span>
                  <span className="font-mono-tabular font-medium">
                    -{formatCurrency(costs.discountAmount)}
                  </span>
                </div>
              </>
            )}
            <div className="pt-3 border-t border-[var(--lc-border-strong)] flex items-center justify-between">
              <span className="font-semibold text-[var(--lc-text)]">Final Specs Amount</span>
              <span className="font-mono-tabular text-lg font-bold text-emerald-600 dark:text-emerald-400">
                {formatCurrency(costs.finalSpecsAmount)}
              </span>
            </div>
          </div>

          <button
            type="button"
            disabled={!canCalculate}
            onClick={onCalculate}
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-3 text-sm font-semibold text-white bg-[var(--lc-accent)] hover:bg-[var(--lc-accent-hover)] disabled:bg-[var(--lc-header)] disabled:text-[var(--lc-text-subtle)] disabled:cursor-not-allowed rounded-lg transition-colors"
          >
            <Calculator className="w-4 h-4" />
            Calculate
          </button>

          {!selectedBrand || !selectedBrand.isActive ? (
            <p className="text-xs text-amber-700 dark:text-amber-300">
              Select a valid active brand to view final results.
            </p>
          ) : costs.isDiscountExceeding ? (
            <p className="text-xs text-red-600 dark:text-red-300">
              Reduce Discount Amount so Final Specs Amount is not negative.
            </p>
          ) : null}
        </div>
      </div>
    </div>
  );
}
