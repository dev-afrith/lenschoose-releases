import { AlertTriangle, BarChart3, Plus, RotateCcw, Trash2 } from 'lucide-react';
import {
  type Brand,
  type BrandColumnState,
  computeBrandCosts,
  formatCurrency,
  sanitizeDecimalInput,
} from '../types/lenschoose';

interface ExcelMultiBrandSheetProps {
  columns: BrandColumnState[];
  brandsById: Map<string, Brand>;
  activeBrands: Brand[];
  onUpdateColumn: (columnId: string, updater: (prev: BrandColumnState) => BrandColumnState) => void;
  onAddColumn: () => void;
  onRemoveColumn: (columnId: string) => void;
  onCompare: () => void;
  onRequestReset: () => void;
}

export function ExcelMultiBrandSheet({
  columns,
  brandsById,
  activeBrands,
  onUpdateColumn,
  onAddColumn,
  onRemoveColumn,
  onCompare,
  onRequestReset,
}: ExcelMultiBrandSheetProps) {
  const selectedIdsByCol = new Map<string, string>();
  columns.forEach((col) => {
    if (col.brandId) {
      selectedIdsByCol.set(col.columnId, col.brandId);
    }
  });

  const handleDecimalChange = (
    columnId: string,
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
    onUpdateColumn(columnId, (prev) => ({
      ...prev,
      [field]: clean,
    }));
  };

  const columnDiagnostics = columns.map((col) => {
    const brand = col.brandId ? brandsById.get(col.brandId) : undefined;
    const isMissingSelection = !col.brandId;
    const isDeactivatedOrDeleted = Boolean(col.brandId && (!brand || !brand.isActive));
    const baseCost = brand && brand.isActive ? brand.baseCost : 0;
    const costs = computeBrandCosts(col, baseCost);
    return {
      columnId: col.columnId,
      brand,
      isMissingSelection,
      isDeactivatedOrDeleted,
      isValid: Boolean(brand && brand.isActive),
      costs,
    };
  });

  const allColumnsValid = columnDiagnostics.every((d) => d.isValid);
  const anyDiscountExceeding = columnDiagnostics.some((d) => d.costs.isDiscountExceeding);
  const hasAnyWarning = columnDiagnostics.some((d) => d.isDeactivatedOrDeleted);
  const canCompare = allColumnsValid && !anyDiscountExceeding;

  // Groups of up to 3 brands so 1, 2, and 3 brands fit side-by-side without horizontal scrolling,
  // and 4-10 brands stack cleanly into responsive groups.
  const groups: { cols: BrandColumnState[]; startIndex: number }[] = [];
  for (let i = 0; i < columns.length; i += 3) {
    groups.push({ cols: columns.slice(i, i + 3), startIndex: i });
  }

  const renderGroupTable = (groupCols: BrandColumnState[], startIndex: number) => {
    const isThreeCols = groupCols.length === 3;
    const labelColWidth = isThreeCols ? 'w-[28%] sm:w-[24%]' : groupCols.length === 2 ? 'w-[32%] sm:w-[26%]' : 'w-[36%] sm:w-[30%]';
    const cellPad = isThreeCols ? 'px-1 sm:px-2.5 py-1.5 sm:py-2' : 'px-1.5 sm:px-3 py-2';
    const labelPad = isThreeCols ? 'px-1.5 sm:px-3 py-1.5 sm:py-2 text-[10px] sm:text-xs' : 'px-2 sm:px-3.5 py-2 text-[11px] sm:text-xs';
    const inputCls = isThreeCols
      ? 'h-8 sm:h-9 px-1.5 sm:px-2.5 text-[11px] sm:text-sm'
      : 'h-8 sm:h-9 px-2 sm:px-2.5 text-xs sm:text-sm';

    return (
      <div
        key={`group-${startIndex}`}
        className="bg-[var(--lc-surface)] border border-[var(--lc-border-strong)] rounded-xl overflow-hidden"
      >
        <table className="w-full table-fixed border-collapse text-xs sm:text-sm">
          <thead>
            <tr className="bg-[var(--lc-header)] border-b border-[var(--lc-border-strong)]">
              <th
                scope="col"
                className={`${labelColWidth} bg-[var(--lc-header)] border-r-2 border-[var(--lc-border-strong)] text-left font-bold tracking-wide text-[var(--lc-text)] align-top break-words ${labelPad}`}
              >
                Calculation Details
              </th>

              {groupCols.map((col, localIdx) => {
                const idx = startIndex + localIdx;
                const diag = columnDiagnostics[idx];
                const selectedElsewhere = new Set(
                  Array.from(selectedIdsByCol.entries())
                    .filter(([otherId]) => otherId !== col.columnId)
                    .map(([, brandId]) => brandId),
                );

                return (
                  <th
                    key={col.columnId}
                    scope="col"
                    className={`bg-[var(--lc-header)] border-r border-[var(--lc-border)] last:border-r-0 text-left align-top font-normal ${cellPad}`}
                  >
                    <div className="flex items-center justify-between gap-1 mb-1.5">
                      <span className="text-[11px] sm:text-xs font-bold text-[var(--lc-soft-text)] truncate">
                        Brand {idx + 1}
                      </span>
                      <button
                        type="button"
                        onClick={() => onRemoveColumn(col.columnId)}
                        title="Remove brand column"
                        aria-label={`Remove Brand ${idx + 1}`}
                        className="inline-flex items-center p-1 text-xs text-[var(--lc-text-subtle)] hover:text-red-600 dark:hover:text-red-300 hover:bg-[var(--lc-danger-bg)] rounded transition-colors shrink-0"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span className="sr-only">Remove</span>
                      </button>
                    </div>

                    <select
                      aria-label={`Select Brand ${idx + 1}`}
                      value={col.brandId}
                      onChange={(e) =>
                        onUpdateColumn(col.columnId, (prev) => ({
                          ...prev,
                          brandId: e.target.value,
                        }))
                      }
                      className={`w-full min-w-0 rounded-md border font-medium bg-[var(--lc-input)] text-[var(--lc-text)] focus:outline-none focus:ring-2 focus:ring-[var(--lc-accent)] ${inputCls} ${
                        diag.isDeactivatedOrDeleted
                          ? 'border-amber-500 bg-[var(--lc-warn-bg)]'
                          : 'border-[var(--lc-border-strong)]'
                      }`}
                    >
                      <option value="">-- Select --</option>
                      {activeBrands.map((brand) => {
                        const taken = selectedElsewhere.has(brand.id);
                        return (
                          <option key={brand.id} value={brand.id} disabled={taken}>
                            {brand.name}
                            {taken ? ' (Selected)' : ''}
                          </option>
                        );
                      })}
                    </select>

                    {diag.isDeactivatedOrDeleted && (
                      <p className="mt-1 text-[10px] font-medium text-amber-700 dark:text-amber-300 leading-snug">
                        Brand deactivated. Select another.
                      </p>
                    )}
                  </th>
                );
              })}
            </tr>

            {/* Live Final Specs Amount Row */}
            <tr className="bg-emerald-600 text-white border-b-2 border-emerald-700">
              <th
                scope="row"
                className={`bg-emerald-700 text-white border-r-2 border-emerald-800 text-left font-bold uppercase tracking-wide break-words ${labelPad}`}
              >
                Final Specs Amount
              </th>
              {groupCols.map((col, localIdx) => {
                const diag = columnDiagnostics[startIndex + localIdx];
                return (
                  <th
                    key={col.columnId}
                    scope="col"
                    className={`bg-emerald-600 text-white border-r border-emerald-500 last:border-r-0 text-left font-normal ${cellPad}`}
                  >
                    <div className="flex flex-col sm:flex-row sm:items-baseline sm:justify-between gap-0.5">
                      <span className={`font-mono-tabular font-bold ${isThreeCols ? 'text-xs sm:text-base' : 'text-sm sm:text-lg'}`}>
                        {formatCurrency(diag.costs.finalSpecsAmount)}
                      </span>
                      <span className="font-mono-tabular text-[10px] text-emerald-100 truncate">
                        Lens {formatCurrency(diag.costs.lensCost)}
                      </span>
                    </div>
                  </th>
                );
              })}
            </tr>
          </thead>

          <tbody className="divide-y divide-[var(--lc-border)]">
            <tr className="bg-[var(--lc-surface-alt)]">
              <th
                scope="row"
                className={`bg-[var(--lc-header)] border-r-2 border-[var(--lc-border-strong)] text-left font-semibold text-[var(--lc-text)] break-words ${labelPad}`}
              >
                Base Cost
              </th>
              {groupCols.map((col, localIdx) => {
                const diag = columnDiagnostics[startIndex + localIdx];
                return (
                  <td
                    key={col.columnId}
                    className={`border-r border-[var(--lc-border)] last:border-r-0 font-mono-tabular font-semibold text-[var(--lc-text)] ${cellPad}`}
                  >
                    {diag.isValid ? formatCurrency(diag.costs.baseCost) : '—'}
                  </td>
                );
              })}
            </tr>

            <tr className="hover:bg-[var(--lc-hover)]">
              <th
                scope="row"
                className={`bg-[var(--lc-surface)] border-r-2 border-[var(--lc-border-strong)] text-left font-semibold text-[var(--lc-text)] break-words ${labelPad}`}
              >
                Frame Cost
              </th>
              {groupCols.map((col, localIdx) => {
                const idx = startIndex + localIdx;
                return (
                  <td key={col.columnId} className={`border-r border-[var(--lc-border)] last:border-r-0 ${cellPad}`}>
                    <input
                      type="text"
                      inputMode="decimal"
                      aria-label={`Brand ${idx + 1} Frame Cost`}
                      placeholder="0"
                      value={col.frameCost}
                      onChange={(e) => handleDecimalChange(col.columnId, 'frameCost', e.target.value)}
                      className={`w-full min-w-0 rounded border border-[var(--lc-border-strong)] bg-[var(--lc-input)] font-mono-tabular text-[var(--lc-text)] focus:outline-none focus:ring-2 focus:ring-[var(--lc-accent)] ${inputCls}`}
                    />
                  </td>
                );
              })}
            </tr>

            {(
              [
                { key: 'arc', label: 'ARC' },
                { key: 'blucut', label: 'BLUCUT' },
                { key: 'blucutPremium', label: 'BLUCUT PREMIUM' },
                { key: 'photochrom', label: 'PHOTOCHROM' },
              ] as const
            ).map((field) => (
              <tr key={field.key} className="hover:bg-[var(--lc-hover)]">
                <th
                  scope="row"
                  className={`bg-[var(--lc-surface)] border-r-2 border-[var(--lc-border-strong)] text-left font-semibold text-[var(--lc-text)] break-words ${labelPad}`}
                >
                  {field.label}
                </th>
                {groupCols.map((col, localIdx) => {
                  const idx = startIndex + localIdx;
                  return (
                    <td key={col.columnId} className={`border-r border-[var(--lc-border)] last:border-r-0 ${cellPad}`}>
                      <input
                        type="text"
                        inputMode="decimal"
                        aria-label={`Brand ${idx + 1} ${field.label}`}
                        placeholder="0"
                        value={col[field.key]}
                        onChange={(e) => handleDecimalChange(col.columnId, field.key, e.target.value)}
                        className={`w-full min-w-0 rounded border border-[var(--lc-border-strong)] bg-[var(--lc-input)] font-mono-tabular text-[var(--lc-text)] focus:outline-none focus:ring-2 focus:ring-[var(--lc-accent)] ${inputCls}`}
                      />
                    </td>
                  );
                })}
              </tr>
            ))}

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
              <tr key={opt.checkKey} className="hover:bg-[var(--lc-hover)]">
                <th
                  scope="row"
                  className={`bg-[var(--lc-surface)] border-r-2 border-[var(--lc-border-strong)] text-left font-semibold text-[var(--lc-text)] align-top break-words ${labelPad}`}
                >
                  {opt.label}
                </th>
                {groupCols.map((col, localIdx) => {
                  const idx = startIndex + localIdx;
                  const checked = col[opt.checkKey];
                  return (
                    <td key={col.columnId} className={`border-r border-[var(--lc-border)] last:border-r-0 align-top ${cellPad}`}>
                      <div className="flex items-center min-h-[32px] gap-1 sm:gap-1.5">
                        <label className="inline-flex items-center gap-1 cursor-pointer shrink-0 select-none">
                          <input
                            type="checkbox"
                            aria-label={`Brand ${idx + 1} ${opt.label} toggle`}
                            checked={checked}
                            onChange={(e) =>
                              onUpdateColumn(col.columnId, (prev) => ({
                                ...prev,
                                [opt.checkKey]: e.target.checked,
                              }))
                            }
                            className="w-4 h-4 rounded border-[var(--lc-border-strong)] accent-[var(--lc-accent)]"
                          />
                          {!checked && (
                            <span className="text-[10px] sm:text-xs font-medium text-[var(--lc-text-muted)]">
                              Include
                            </span>
                          )}
                        </label>

                        {checked && (
                          <input
                            type="text"
                            inputMode="decimal"
                            aria-label={`Brand ${idx + 1} ${opt.label} amount`}
                            placeholder="0"
                            value={col[opt.amountKey]}
                            onChange={(e) => handleDecimalChange(col.columnId, opt.amountKey, e.target.value)}
                            className={`w-full min-w-0 rounded border border-[var(--lc-border-strong)] bg-[var(--lc-input)] font-mono-tabular text-[var(--lc-text)] focus:outline-none focus:ring-2 focus:ring-[var(--lc-accent)] ${inputCls}`}
                          />
                        )}
                      </div>
                    </td>
                  );
                })}
              </tr>
            ))}

            <tr className="bg-[var(--lc-surface-alt)] border-t-2 border-[var(--lc-border-strong)]">
              <th
                scope="row"
                className={`bg-[var(--lc-header)] border-r-2 border-[var(--lc-border-strong)] text-left font-bold text-[var(--lc-text)] align-top ${labelPad}`}
              >
                D
              </th>
              {groupCols.map((col, localIdx) => {
                const idx = startIndex + localIdx;
                const diag = columnDiagnostics[idx];
                return (
                  <td key={col.columnId} className={`border-r border-[var(--lc-border)] last:border-r-0 align-top ${cellPad}`}>
                    <div className="flex items-center min-h-[32px] gap-1 sm:gap-1.5">
                      <label className="inline-flex items-center gap-1 cursor-pointer shrink-0 select-none">
                        <input
                          type="checkbox"
                          aria-label={`Brand ${idx + 1} D`}
                          checked={col.dChecked}
                          onChange={(e) =>
                            onUpdateColumn(col.columnId, (prev) => ({
                              ...prev,
                              dChecked: e.target.checked,
                            }))
                          }
                          className="w-4 h-4 rounded border-[var(--lc-border-strong)] accent-[var(--lc-accent)]"
                        />
                        <span className="text-[10px] sm:text-xs font-semibold text-[var(--lc-text)]">D</span>
                      </label>

                      {col.dChecked && (
                        <input
                          type="text"
                          inputMode="decimal"
                          aria-label={`Brand ${idx + 1} Discount Amount`}
                          placeholder="0"
                          value={col.dAmount}
                          onChange={(e) => handleDecimalChange(col.columnId, 'dAmount', e.target.value)}
                          className={`w-full min-w-0 rounded border bg-[var(--lc-input)] font-mono-tabular text-[var(--lc-text)] focus:outline-none focus:ring-2 ${inputCls} ${
                            diag.costs.isDiscountExceeding
                              ? 'border-red-500 focus:ring-red-500'
                              : 'border-[var(--lc-border-strong)] focus:ring-[var(--lc-accent)]'
                          }`}
                        />
                      )}
                    </div>
                    {diag.costs.isDiscountExceeding && (
                      <p className="mt-1 text-[10px] font-medium text-red-600 dark:text-red-300 leading-snug">
                        Exceeds Gross ({formatCurrency(diag.costs.grossSpecsCost)})
                      </p>
                    )}
                  </td>
                );
              })}
            </tr>

            <tr className="bg-[var(--lc-header)] border-t-2 border-[var(--lc-border-strong)]">
              <th
                scope="row"
                className={`bg-[var(--lc-header)] border-r-2 border-[var(--lc-border-strong)] text-left font-bold text-[var(--lc-text)] break-words ${labelPad}`}
              >
                Lens Cost
              </th>
              {groupCols.map((col, localIdx) => {
                const diag = columnDiagnostics[startIndex + localIdx];
                return (
                  <td
                    key={col.columnId}
                    className={`border-r border-[var(--lc-border)] last:border-r-0 font-mono-tabular font-semibold text-[var(--lc-text)] ${cellPad}`}
                  >
                    {formatCurrency(diag.costs.lensCost)}
                  </td>
                );
              })}
            </tr>

            <tr className="bg-[var(--lc-specs-row-bg)]">
              <th
                scope="row"
                className={`bg-[var(--lc-specs-row-bg)] border-r-2 border-[var(--lc-border-strong)] text-left font-bold text-[var(--lc-specs-row-text)] break-words ${labelPad}`}
              >
                Final Specs Amount
              </th>
              {groupCols.map((col, localIdx) => {
                const diag = columnDiagnostics[startIndex + localIdx];
                return (
                  <td
                    key={col.columnId}
                    className={`border-r border-[var(--lc-border-strong)] last:border-r-0 font-mono-tabular font-bold text-[var(--lc-specs-row-text)] ${cellPad} ${
                      isThreeCols ? 'text-xs sm:text-base' : 'text-sm sm:text-base'
                    }`}
                  >
                    {formatCurrency(diag.costs.finalSpecsAmount)}
                  </td>
                );
              })}
            </tr>
          </tbody>
        </table>
      </div>
    );
  };

  return (
    <div className="space-y-4">
      <div className="space-y-2.5">
        <h2 className="font-display text-2xl font-bold text-[var(--lc-text)]">
          Calculation Sheet
        </h2>

        <div className="flex items-center justify-between gap-3 w-full">
          <button
            type="button"
            disabled={columns.length >= 10}
            onClick={onAddColumn}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[var(--lc-soft-text)] bg-[var(--lc-soft-bg)] hover:bg-[var(--lc-soft-hover)] disabled:bg-[var(--lc-surface-alt)] disabled:text-[var(--lc-text-subtle)] disabled:cursor-not-allowed border border-[var(--lc-border-strong)] disabled:border-[var(--lc-border)] rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            Add Brand ({columns.length}/10)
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

      {hasAnyWarning && (
        <div className="flex items-start gap-2.5 p-3 rounded-lg bg-[var(--lc-warn-bg)] border border-[var(--lc-warn-border)] text-[var(--lc-warn-text)] text-xs">
          <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-300 shrink-0 mt-0.5" />
          <span>
            One or more selected brands were deactivated or deleted by Admin. Please choose another valid active brand in the highlighted column(s) before comparing.
          </span>
        </div>
      )}

      {anyDiscountExceeding && (
        <div className="flex items-start gap-2.5 p-3 rounded-lg bg-[var(--lc-danger-bg)] border border-[var(--lc-danger-border)] text-[var(--lc-danger-text)] text-xs">
          <AlertTriangle className="w-4 h-4 text-red-600 dark:text-red-300 shrink-0 mt-0.5" />
          <span>
            Discount Amount cannot exceed Gross Specs Cost. Please adjust the highlighted Discount Amount(s) so Final Specs Amount is not negative.
          </span>
        </div>
      )}

      <div className="space-y-4">
        {groups.map((g) => renderGroupTable(g.cols, g.startIndex))}
      </div>

      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pt-1">
        <p className="text-xs text-[var(--lc-text-subtle)]">
          {!allColumnsValid
            ? 'Select a valid active brand for every column to enable comparison.'
            : anyDiscountExceeding
              ? 'Adjust Discount Amount(s) exceeding Gross Specs Cost before comparing.'
              : ''}
        </p>

        <button
          type="button"
          disabled={!canCompare}
          onClick={onCompare}
          className="inline-flex items-center justify-center gap-2 px-6 py-2.5 text-sm font-semibold text-white bg-[var(--lc-accent)] hover:bg-[var(--lc-accent-hover)] disabled:bg-[var(--lc-header)] disabled:text-[var(--lc-text-subtle)] disabled:cursor-not-allowed rounded-lg transition-colors whitespace-nowrap shrink-0"
        >
          <BarChart3 className="w-4 h-4" />
          Compare
        </button>
      </div>
    </div>
  );
}
