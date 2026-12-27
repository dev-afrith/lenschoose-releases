import { AlertTriangle, Calculator, ChevronDown, Plus, RotateCcw } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import {
  type Brand,
  type BrandColumnState,
  computeBrandCosts,
  formatCurrency,
  getVariationPriceForBrand,
  isCategoryManualPricingAllowed,
  isVariationApplicableToBrand,
  MANUAL_VARIATION_ID,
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
  const { activeCoatingCategories, coatingVariations, activeCoatingVariations } = useAuth();
  const selectedBrand = column.brandId ? brandsById.get(column.brandId) : undefined;
  const isInvalidOrInactive = Boolean(
    column.brandId && (!selectedBrand || !selectedBrand.isActive),
  );
  const baseCost = selectedBrand && selectedBrand.isActive ? selectedBrand.baseCost : 0;
  const costs = computeBrandCosts(column, baseCost, activeCoatingCategories, coatingVariations);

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
    selectedBrand &&
      selectedBrand.isActive &&
      !costs.isDiscountExceeding &&
      !costs.hasPendingVariationSelection,
  );

  const handleToggleCoatingInclude = (categoryId: string, included: boolean) => {
    onUpdateColumn(column.columnId, (prev) => {
      const nextSelections = { ...(prev.coatingSelections ?? {}) };
      if (!included) {
        delete nextSelections[categoryId];
      } else {
        nextSelections[categoryId] = { included: true };
      }
      return { ...prev, coatingSelections: nextSelections };
    });
  };

  const handleManualCoatingAmount = (categoryId: string, raw: string) => {
    const clean = sanitizeDecimalInput(raw);
    if (clean === null) return;
    onUpdateColumn(column.columnId, (prev) => {
      const nextSelections = { ...(prev.coatingSelections ?? {}) };
      nextSelections[categoryId] = {
        ...(nextSelections[categoryId] ?? { included: true }),
        included: true,
        manualAmount: clean,
      };
      return { ...prev, coatingSelections: nextSelections };
    });
  };

  const handleSelectCoatingVariation = (categoryId: string, variationId: string) => {
    if (variationId === MANUAL_VARIATION_ID) {
      onUpdateColumn(column.columnId, (prev) => {
        const nextSelections = { ...(prev.coatingSelections ?? {}) };
        const existingManual = nextSelections[categoryId]?.manualAmount ?? '';
        nextSelections[categoryId] = {
          included: true,
          variationId: MANUAL_VARIATION_ID,
          variationTitle: 'Manual Price',
          manualAmount: existingManual,
        };
        return { ...prev, coatingSelections: nextSelections };
      });
      return;
    }

    const variation = activeCoatingVariations.find((v) => v.id === variationId);
    onUpdateColumn(column.columnId, (prev) => {
      const nextSelections = { ...(prev.coatingSelections ?? {}) };
      if (!variation) {
        nextSelections[categoryId] = { included: true };
      } else {
        nextSelections[categoryId] = {
          included: true,
          variationId: variation.id,
          variationTitle: variation.title,
          appliedPrice: getVariationPriceForBrand(variation, prev.brandId),
        };
      }
      return { ...prev, coatingSelections: nextSelections };
    });
  };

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
                onChange={(e) => {
                  const nextBrandId = e.target.value;
                  onUpdateColumn(column.columnId, (prev) => {
                    const nextSelections: typeof prev.coatingSelections = {};
                    if (prev.coatingSelections) {
                      for (const [catId, sel] of Object.entries(prev.coatingSelections)) {
                        if (!sel.included) continue;
                        if (!sel.variationId) {
                          nextSelections[catId] = sel;
                          continue;
                        }
                        const matched = activeCoatingVariations.find((v) => v.id === sel.variationId);
                        if (matched && isVariationApplicableToBrand(matched, nextBrandId)) {
                          nextSelections[catId] = {
                            ...sel,
                            variationTitle: matched.title,
                            appliedPrice: getVariationPriceForBrand(matched, nextBrandId),
                          };
                        } else {
                          nextSelections[catId] = { included: true };
                        }
                      }
                    }
                    return {
                      ...prev,
                      brandId: nextBrandId,
                      coatingSelections: nextSelections,
                    };
                  });
                }}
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

          {/* Coating Categories (Dynamic Variation Selection or Legacy Fallback) */}
          <div className="pt-4 border-t border-[var(--lc-border)]">
            <h3 className="text-sm font-semibold text-[var(--lc-text)] mb-3">
              Coating &amp; Lens Options
            </h3>
            <div className="space-y-3">
              {activeCoatingCategories.map((cat) => {
                const hasConfigured = activeCoatingVariations.some((v) => v.categoryId === cat.id);
                const manualAllowed = isCategoryManualPricingAllowed(cat);
                if (hasConfigured) {
                  const sel = column.coatingSelections?.[cat.id];
                  const included = Boolean(sel?.included);
                  const applicable = activeCoatingVariations.filter(
                    (v) => v.categoryId === cat.id && isVariationApplicableToBrand(v, column.brandId),
                  );
                  const isManualSelected = manualAllowed && sel?.variationId === MANUAL_VARIATION_ID;
                  const selectedVar = !isManualSelected && sel?.variationId
                    ? applicable.find((v) => v.id === sel.variationId)
                    : undefined;
                  const appliedPrice = selectedVar
                    ? getVariationPriceForBrand(selectedVar, column.brandId)
                    : null;
                  const selectValue = isManualSelected
                    ? MANUAL_VARIATION_ID
                    : selectedVar
                      ? selectedVar.id
                      : '';

                  return (
                    <div
                      key={cat.id}
                      className="flex flex-col sm:flex-row sm:items-center gap-3 py-2 border-b border-[var(--lc-border)]"
                    >
                      <label className="inline-flex items-center gap-2.5 text-sm font-medium text-[var(--lc-text)] cursor-pointer min-w-[210px]">
                        <input
                          type="checkbox"
                          checked={included}
                          onChange={(e) => handleToggleCoatingInclude(cat.id, e.target.checked)}
                          className="w-4 h-4 rounded border-[var(--lc-border-strong)] bg-[var(--lc-input)] accent-[var(--lc-accent)]"
                        />
                        <span>{cat.title}</span>
                      </label>

                      {included && (
                        <div className="flex-1 flex flex-wrap items-center gap-2.5">
                          {!column.brandId ? (
                            <span className="text-xs text-[var(--lc-warn-text)] font-medium">
                              Select a brand first
                            </span>
                          ) : applicable.length === 0 && !manualAllowed ? (
                            <span className="text-xs text-[var(--lc-text-subtle)] italic">
                              No selectable pricing options
                            </span>
                          ) : (
                            <>
                              {isManualSelected ? (
                                <div className="flex-1 min-w-[180px] flex items-center h-10 rounded-lg border border-[var(--lc-border-strong)] bg-[var(--lc-input)] focus-within:ring-2 focus-within:ring-[var(--lc-accent)]">
                                  <span className="pl-3 text-sm font-semibold text-[var(--lc-text-muted)] shrink-0 select-none">
                                    ₹
                                  </span>
                                  <input
                                    type="text"
                                    inputMode="decimal"
                                    autoFocus
                                    aria-label={`${cat.title} manual price`}
                                    placeholder="0"
                                    value={sel?.manualAmount ?? ''}
                                    onChange={(e) => handleManualCoatingAmount(cat.id, e.target.value)}
                                    className="flex-1 min-w-0 h-full pl-1.5 pr-2 bg-transparent border-0 text-sm font-mono-tabular text-[var(--lc-text)] focus:outline-none"
                                  />
                                  <div className="relative w-9 h-full flex items-center justify-center shrink-0 border-l border-[var(--lc-border)]">
                                    <ChevronDown className="w-4 h-4 text-[var(--lc-text-muted)] pointer-events-none" />
                                    <select
                                      aria-label={`${cat.title} variation`}
                                      value={selectValue}
                                      onChange={(e) => handleSelectCoatingVariation(cat.id, e.target.value)}
                                      className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                                    >
                                      <option value="">Select Variation</option>
                                      {applicable.map((v) => (
                                        <option key={v.id} value={v.id}>
                                          {v.title} — {formatCurrency(getVariationPriceForBrand(v, column.brandId))}
                                        </option>
                                      ))}
                                      {manualAllowed && (
                                        <option value={MANUAL_VARIATION_ID}>Manual Price Entry</option>
                                      )}
                                    </select>
                                  </div>
                                </div>
                              ) : (
                                <>
                                  <select
                                    aria-label={`${cat.title} variation`}
                                    value={selectValue}
                                    onChange={(e) => handleSelectCoatingVariation(cat.id, e.target.value)}
                                    className={`flex-1 min-w-[180px] h-10 px-3 rounded-lg border bg-[var(--lc-input)] text-sm text-[var(--lc-text)] focus:outline-none focus:ring-2 focus:ring-[var(--lc-accent)] ${
                                      !selectedVar
                                        ? 'border-amber-500'
                                        : 'border-[var(--lc-border-strong)]'
                                    }`}
                                  >
                                    <option value="">Select Variation</option>
                                    {applicable.map((v) => (
                                      <option key={v.id} value={v.id}>
                                        {v.title} — {formatCurrency(getVariationPriceForBrand(v, column.brandId))}
                                      </option>
                                    ))}
                                    {manualAllowed && (
                                      <option value={MANUAL_VARIATION_ID}>Manual Price Entry</option>
                                    )}
                                  </select>
                                  {appliedPrice !== null ? (
                                    <span className="font-mono-tabular text-sm font-bold text-[var(--lc-accent-text)]">
                                      {formatCurrency(appliedPrice)}
                                    </span>
                                  ) : (
                                    <span className="text-xs font-medium text-amber-600 dark:text-amber-300">
                                      Selection required
                                    </span>
                                  )}
                                </>
                              )}
                            </>
                          )}
                        </div>
                      )}
                    </div>
                  );
                }

                // Legacy / Manual-entry fallback only when NO variations exist AND manual pricing is allowed
                if (!isCategoryManualPricingAllowed(cat)) {
                  return (
                    <div
                      key={cat.id}
                      className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 py-2 border-b border-[var(--lc-border)]"
                    >
                      <span className="text-sm font-medium text-[var(--lc-text)] break-words">
                        {cat.title}
                      </span>
                      <span className="text-xs text-[var(--lc-text-subtle)] italic">
                        Not configured
                      </span>
                    </div>
                  );
                }

                if (
                  cat.legacyKey === 'arc' ||
                  cat.legacyKey === 'blucut' ||
                  cat.legacyKey === 'blucutPremium' ||
                  cat.legacyKey === 'photochrom'
                ) {
                  const legacyKey = cat.legacyKey;
                  return (
                    <div
                      key={cat.id}
                      className="flex flex-col sm:flex-row sm:items-center gap-3 py-2 border-b border-[var(--lc-border)]"
                    >
                      <label
                        htmlFor={`single-${legacyKey}`}
                        className="text-sm font-medium text-[var(--lc-text)] min-w-[210px]"
                      >
                        {cat.title} (₹)
                      </label>
                      <input
                        id={`single-${legacyKey}`}
                        type="text"
                        inputMode="decimal"
                        placeholder="0"
                        value={column[legacyKey]}
                        onChange={(e) => handleDecimalChange(legacyKey, e.target.value)}
                        className="w-full sm:w-52 h-10 px-3 rounded-lg border border-[var(--lc-border-strong)] bg-[var(--lc-input)] text-sm font-mono-tabular text-[var(--lc-text)] placeholder:text-[var(--lc-text-subtle)] focus:outline-none focus:ring-2 focus:ring-[var(--lc-accent)]"
                      />
                    </div>
                  );
                }

                if (cat.legacyKey === 'uv' || cat.legacyKey === 'photochromPremium') {
                  const checkKey = cat.legacyKey === 'uv' ? 'uvChecked' : 'photochromPremiumChecked';
                  const amountKey = cat.legacyKey === 'uv' ? 'uvAmount' : 'photochromPremiumAmount';
                  return (
                    <div
                      key={cat.id}
                      className="flex flex-col sm:flex-row sm:items-center gap-3 py-2 border-b border-[var(--lc-border)]"
                    >
                      <label className="inline-flex items-center gap-2.5 text-sm font-medium text-[var(--lc-text)] cursor-pointer min-w-[210px]">
                        <input
                          type="checkbox"
                          checked={column[checkKey]}
                          onChange={(e) =>
                            onUpdateColumn(column.columnId, (prev) => ({
                              ...prev,
                              [checkKey]: e.target.checked,
                            }))
                          }
                          className="w-4 h-4 rounded border-[var(--lc-border-strong)] bg-[var(--lc-input)] accent-[var(--lc-accent)]"
                        />
                        <span>{cat.title}</span>
                      </label>
                      {column[checkKey] && (
                        <input
                          type="text"
                          inputMode="decimal"
                          placeholder="Enter amount (₹)"
                          value={column[amountKey]}
                          onChange={(e) => handleDecimalChange(amountKey, e.target.value)}
                          className="w-full sm:w-52 h-10 px-3 rounded-lg border border-[var(--lc-border-strong)] bg-[var(--lc-input)] text-sm font-mono-tabular text-[var(--lc-text)] placeholder:text-[var(--lc-text-subtle)] focus:outline-none focus:ring-2 focus:ring-[var(--lc-accent)]"
                        />
                      )}
                    </div>
                  );
                }

                // Custom category with manual pricing enabled & no configured variations
                const customSel = column.coatingSelections?.[cat.id];
                const customIncluded = Boolean(customSel?.included);
                return (
                  <div
                    key={cat.id}
                    className="flex flex-col sm:flex-row sm:items-center gap-3 py-2 border-b border-[var(--lc-border)]"
                  >
                    <label className="inline-flex items-center gap-2.5 text-sm font-medium text-[var(--lc-text)] cursor-pointer min-w-[210px]">
                      <input
                        type="checkbox"
                        checked={customIncluded}
                        onChange={(e) => handleToggleCoatingInclude(cat.id, e.target.checked)}
                        className="w-4 h-4 rounded border-[var(--lc-border-strong)] bg-[var(--lc-input)] accent-[var(--lc-accent)]"
                      />
                      <span className="break-words">{cat.title}</span>
                    </label>
                    {customIncluded && (
                      <input
                        type="text"
                        inputMode="decimal"
                        aria-label={`${cat.title} amount`}
                        placeholder="0"
                        value={customSel?.manualAmount ?? ''}
                        onChange={(e) => handleManualCoatingAmount(cat.id, e.target.value)}
                        className="w-full sm:w-52 h-10 px-3 rounded-lg border border-[var(--lc-border-strong)] bg-[var(--lc-input)] text-sm font-mono-tabular text-[var(--lc-text)] placeholder:text-[var(--lc-text-subtle)] focus:outline-none focus:ring-2 focus:ring-[var(--lc-accent)]"
                      />
                    )}
                  </div>
                );
              })}

              {/* OTHERS (Always preserved) */}
              <div className="flex flex-col sm:flex-row sm:items-center gap-3 py-2">
                <label className="inline-flex items-center gap-2.5 text-sm font-medium text-[var(--lc-text)] cursor-pointer min-w-[210px]">
                  <input
                    type="checkbox"
                    checked={column.othersChecked}
                    onChange={(e) =>
                      onUpdateColumn(column.columnId, (prev) => ({
                        ...prev,
                        othersChecked: e.target.checked,
                      }))
                    }
                    className="w-4 h-4 rounded border-[var(--lc-border-strong)] bg-[var(--lc-input)] accent-[var(--lc-accent)]"
                  />
                  <span>OTHERS</span>
                </label>
                {column.othersChecked && (
                  <input
                    type="text"
                    inputMode="decimal"
                    placeholder="Enter amount (₹)"
                    value={column.othersAmount}
                    onChange={(e) => handleDecimalChange('othersAmount', e.target.value)}
                    className="w-full sm:w-52 h-10 px-3 rounded-lg border border-[var(--lc-border-strong)] bg-[var(--lc-input)] text-sm font-mono-tabular text-[var(--lc-text)] placeholder:text-[var(--lc-text-subtle)] focus:outline-none focus:ring-2 focus:ring-[var(--lc-accent)]"
                  />
                )}
              </div>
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
