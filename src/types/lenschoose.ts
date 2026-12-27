export type UserRole = 'admin' | 'user';

export type ApprovalStatus = 'pending' | 'approved' | 'rejected' | 'revoked';

export type AppSection =
  | 'calculate'
  | 'coating-benefits'
  | 'design-benefits'
  | 'brands'
  | 'manage-coating-variations'
  | 'notifications'
  | 'manage-notifications'
  | 'help-improve'
  | 'feedback-admin'
  | 'admin-settings';

export type FeedbackCategory =
  | 'App Issue'
  | 'Clinic Issue'
  | 'Workplace Complaint'
  | 'Suggestion'
  | 'Other';

export type FeedbackStatus = 'Pending' | 'In Progress' | 'Solved' | 'Denied';

export interface FeedbackHistoryEntry {
  status: FeedbackStatus;
  note: string;
  updatedByUid: string;
  updatedByName: string;
  updatedAtMs: number;
}

export interface FeedbackSubmission {
  id: string;
  referenceNumber: string;
  uid: string;
  userName: string;
  userEmail: string;
  category: FeedbackCategory;
  subject: string;
  description: string;
  status: FeedbackStatus;
  adminResponse: string;
  denialReason?: string;
  updatedByUid?: string;
  updatedByName?: string;
  history: FeedbackHistoryEntry[];
  createdAt?: unknown;
  updatedAt?: unknown;
  resolvedAt?: unknown;
}

export type CalculatorStage = 'count' | 'entry' | 'single-result' | 'comparison-result';

export interface Brand {
  id: string;
  name: string;
  baseCost: number;
  description: string;
  isActive: boolean;
  priorityOrder?: number;
  createdBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export function sortBrandsByPriority(list: Brand[]): Brand[] {
  return [...list].sort((a, b) => {
    const aHas = typeof a.priorityOrder === 'number' && Number.isFinite(a.priorityOrder);
    const bHas = typeof b.priorityOrder === 'number' && Number.isFinite(b.priorityOrder);
    if (aHas && bHas) {
      if (a.priorityOrder !== b.priorityOrder) {
        return (a.priorityOrder as number) - (b.priorityOrder as number);
      }
      return a.name.localeCompare(b.name) || a.id.localeCompare(b.id);
    }
    if (aHas && !bHas) return -1;
    if (!aHas && bHas) return 1;
    return a.name.localeCompare(b.name) || a.id.localeCompare(b.id);
  });
}

export type NotificationTargetType = 'all' | 'selected';

export interface NotificationRecord {
  id: string;
  title: string;
  message: string;
  senderUid: string;
  senderName: string;
  senderEmail: string;
  targetType: NotificationTargetType;
  recipientUids: string[];
  recipientCount: number;
  type?: string;
  feedbackId?: string;
  createdAt?: unknown;
}

export interface NotificationRecipient {
  uid: string;
  displayName: string;
  email: string;
  photoURL?: string;
  read: boolean;
  readAt?: unknown;
  createdAt?: unknown;
}

export interface BenefitImage {
  id: string;
  category: 'coating' | 'design';
  title: string;
  subtitle: string;
  imageUrl: string;
  sortOrder: number;
  isActive: boolean;
  createdBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  photoURL?: string;
  theme?: string;
  showLastActive?: boolean;
  role: UserRole;
  approvalStatus?: ApprovalStatus;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface AdminRecord {
  uid: string;
  email: string;
  grantedBy: string;
  createdAt?: unknown;
}

export interface CalculationLog {
  id: string;
  ownerId: string;
  mode: 'single' | 'multi';
  brandCount: number;
  summaryText: string;
  createdAt?: unknown;
}

export type LegacyCoatingKey =
  | 'arc'
  | 'blucut'
  | 'blucutPremium'
  | 'photochrom'
  | 'uv'
  | 'photochromPremium';

export interface CoatingCategory {
  id: string;
  title: string;
  legacyKey?: LegacyCoatingKey | null;
  sortOrder: number;
  isActive: boolean;
  allowManualPricing?: boolean;
  createdBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface CoatingVariation {
  id: string;
  categoryId: string;
  title: string;
  price: number;
  sortOrder?: number;
  appliesToAllBrands: boolean;
  brandIds: string[];
  brandPriceOverrides?: Record<string, number>;
  isActive: boolean;
  createdBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface CoatingSelectionState {
  included: boolean;
  variationId?: string;
  variationTitle?: string;
  appliedPrice?: number;
  manualAmount?: string;
}

export const DEFAULT_COATING_CATEGORIES: CoatingCategory[] = [
  { id: 'cat_arc', title: 'ARC', legacyKey: 'arc', sortOrder: 1, isActive: true, createdBy: 'system' },
  { id: 'cat_blucut', title: 'BLUCUT', legacyKey: 'blucut', sortOrder: 2, isActive: true, createdBy: 'system' },
  { id: 'cat_blucut_premium', title: 'BLUCUT PREMIUM', legacyKey: 'blucutPremium', sortOrder: 3, isActive: true, createdBy: 'system' },
  { id: 'cat_photochrom', title: 'PHOTOCHROM', legacyKey: 'photochrom', sortOrder: 4, isActive: true, createdBy: 'system' },
  { id: 'cat_uv', title: 'UV', legacyKey: 'uv', sortOrder: 5, isActive: true, createdBy: 'system' },
  { id: 'cat_photochrom_premium', title: 'PHOTOCHROM PREMIUM', legacyKey: 'photochromPremium', sortOrder: 6, isActive: true, createdBy: 'system' },
];

export const DEFAULT_COATING_CATEGORY_IDS = new Set<string>(
  DEFAULT_COATING_CATEGORIES.map((c) => c.id),
);

export function isDefaultCoatingCategory(categoryId: string): boolean {
  return DEFAULT_COATING_CATEGORY_IDS.has(categoryId);
}

export const MANUAL_VARIATION_ID = '__manual__';

export function isCategoryManualPricingAllowed(cat: CoatingCategory): boolean {
  if (typeof cat.allowManualPricing === 'boolean') {
    return cat.allowManualPricing;
  }
  return isDefaultCoatingCategory(cat.id);
}

export function sortCoatingVariations(list: CoatingVariation[]): CoatingVariation[] {
  return [...list].sort((a, b) => {
    const aHas = typeof a.sortOrder === 'number' && Number.isFinite(a.sortOrder);
    const bHas = typeof b.sortOrder === 'number' && Number.isFinite(b.sortOrder);
    if (aHas && bHas && a.sortOrder !== b.sortOrder) {
      return (a.sortOrder as number) - (b.sortOrder as number);
    }
    if (aHas && !bHas) return -1;
    if (!aHas && bHas) return 1;
    if (a.price !== b.price) return a.price - b.price;
    return a.title.localeCompare(b.title) || a.id.localeCompare(b.id);
  });
}

export function mergeWithDefaultCoatingCategories(list: CoatingCategory[]): CoatingCategory[] {
  const byId = new Map<string, CoatingCategory>();
  for (const def of DEFAULT_COATING_CATEGORIES) {
    byId.set(def.id, def);
  }
  for (const item of list) {
    if (item && item.id) {
      byId.set(item.id, item);
    }
  }
  return sortCoatingCategories(Array.from(byId.values()));
}

export function sortCoatingCategories(list: CoatingCategory[]): CoatingCategory[] {
  return [...list].sort((a, b) => {
    if (a.sortOrder !== b.sortOrder) return a.sortOrder - b.sortOrder;
    return a.title.localeCompare(b.title) || a.id.localeCompare(b.id);
  });
}

export function getVariationPriceForBrand(variation: CoatingVariation, brandId: string): number {
  if (
    brandId &&
    variation.brandPriceOverrides &&
    typeof variation.brandPriceOverrides[brandId] === 'number' &&
    Number.isFinite(variation.brandPriceOverrides[brandId]) &&
    variation.brandPriceOverrides[brandId] >= 0
  ) {
    return variation.brandPriceOverrides[brandId];
  }
  return Number.isFinite(variation.price) && variation.price >= 0 ? variation.price : 0;
}

export function isVariationApplicableToBrand(variation: CoatingVariation, brandId: string): boolean {
  if (!variation.isActive) return false;
  if (variation.appliesToAllBrands) return true;
  return Boolean(brandId && variation.brandIds.includes(brandId));
}

export interface BrandColumnState {
  columnId: string;
  brandId: string;
  frameCost: string;
  // Direct amount fields (legacy fallback when no variations exist for that category)
  arc: string;
  blucut: string;
  blucutPremium: string;
  photochrom: string;
  // Optional lens checkboxes + amounts (legacy fallback)
  uvChecked: boolean;
  uvAmount: string;
  photochromPremiumChecked: boolean;
  photochromPremiumAmount: string;
  othersChecked: boolean;
  othersAmount: string;
  // Dynamic coating category selections keyed by category.id
  coatingSelections?: Record<string, CoatingSelectionState>;
  // Discount checkbox (strictly labeled D) + amount (kept separate from Specs Cost)
  dChecked: boolean;
  dAmount: string;
}

export interface AppliedCoatingItem {
  categoryId: string;
  categoryTitle: string;
  variationId?: string;
  variationTitle?: string;
  price: number;
  isManualLegacy?: boolean;
}

export interface ComputedBrandCosts {
  baseCost: number;
  frameCost: number;
  arc: number;
  blucut: number;
  blucutPremium: number;
  photochrom: number;
  uv: number;
  photochromPremium: number;
  others: number;
  appliedCoatings: AppliedCoatingItem[];
  hasPendingVariationSelection: boolean;
  lensCost: number;
  grossSpecsCost: number;
  discountAmount: number;
  finalSpecsAmount: number;
  specsCost: number;
  isDiscountExceeding: boolean;
}

/**
 * Accepts only valid non-negative decimal strings (empty string is allowed and treated as 0).
 * Rejects negative signs, scientific notation, and invalid characters.
 */
export function sanitizeDecimalInput(value: string): string | null {
  if (value === '') return '';
  if (/^\d+(\.\d{0,2})?$/.test(value)) {
    return value;
  }
  return null;
}

export function parseAmount(value: string): number {
  if (!value || value.trim() === '') return 0;
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < 0) return 0;
  return parsed;
}

function getLegacyCategoryAmount(col: BrandColumnState, legacyKey: LegacyCoatingKey): number {
  switch (legacyKey) {
    case 'arc':
      return parseAmount(col.arc);
    case 'blucut':
      return parseAmount(col.blucut);
    case 'blucutPremium':
      return parseAmount(col.blucutPremium);
    case 'photochrom':
      return parseAmount(col.photochrom);
    case 'uv':
      return col.uvChecked ? parseAmount(col.uvAmount) : 0;
    case 'photochromPremium':
      return col.photochromPremiumChecked ? parseAmount(col.photochromPremiumAmount) : 0;
  }
}

export function computeBrandCosts(
  col: BrandColumnState,
  baseCost: number,
  categories: CoatingCategory[] = [],
  variations: CoatingVariation[] = [],
): ComputedBrandCosts {
  const safeBase = Number.isFinite(baseCost) && baseCost >= 0 ? baseCost : 0;
  const frameCost = parseAmount(col.frameCost);
  const others = col.othersChecked ? parseAmount(col.othersAmount) : 0;

  const activeCategories =
    categories.length > 0
      ? sortCoatingCategories(categories).filter((c) => c.isActive)
      : [];

  let arc = parseAmount(col.arc);
  let blucut = parseAmount(col.blucut);
  let blucutPremium = parseAmount(col.blucutPremium);
  let photochrom = parseAmount(col.photochrom);
  let uv = col.uvChecked ? parseAmount(col.uvAmount) : 0;
  let photochromPremium = col.photochromPremiumChecked ? parseAmount(col.photochromPremiumAmount) : 0;

  const appliedCoatings: AppliedCoatingItem[] = [];
  let hasPendingVariationSelection = false;
  let totalCategoryCost = 0;

  if (activeCategories.length === 0) {
    totalCategoryCost = arc + uv + blucut + blucutPremium + photochrom + photochromPremium;
    const legacyEntries: { id: string; title: string; price: number }[] = [
      { id: 'cat_arc', title: 'ARC', price: arc },
      { id: 'cat_blucut', title: 'BLUCUT', price: blucut },
      { id: 'cat_blucut_premium', title: 'BLUCUT PREMIUM', price: blucutPremium },
      { id: 'cat_photochrom', title: 'PHOTOCHROM', price: photochrom },
      { id: 'cat_uv', title: 'UV', price: uv },
      { id: 'cat_photochrom_premium', title: 'PHOTOCHROM PREMIUM', price: photochromPremium },
    ];
    for (const item of legacyEntries) {
      if (item.price > 0) {
        appliedCoatings.push({
          categoryId: item.id,
          categoryTitle: item.title,
          price: item.price,
          isManualLegacy: true,
        });
      }
    }
  } else {
    arc = 0;
    blucut = 0;
    blucutPremium = 0;
    photochrom = 0;
    uv = 0;
    photochromPremium = 0;

    for (const cat of activeCategories) {
      const catVariations = variations.filter((v) => v.categoryId === cat.id);
      const hasConfiguredVariations = catVariations.length > 0;

      if (hasConfiguredVariations) {
        const sel = col.coatingSelections?.[cat.id];
        if (sel?.included) {
          let price = 0;
          let variationTitle = sel.variationTitle;
          let isManualEntry = false;

          if (sel.variationId === MANUAL_VARIATION_ID) {
            if (isCategoryManualPricingAllowed(cat)) {
              price = parseAmount(sel.manualAmount ?? '');
              variationTitle = 'Manual Price';
              isManualEntry = true;
            } else {
              // Admin disabled manual pricing: exclude stale manual entry
              hasPendingVariationSelection = true;
            }
          } else {
            const matchedVar = sel.variationId
              ? catVariations.find((v) => v.id === sel.variationId)
              : undefined;
            if (matchedVar && isVariationApplicableToBrand(matchedVar, col.brandId)) {
              price = getVariationPriceForBrand(matchedVar, col.brandId);
              variationTitle = matchedVar.title;
            } else if (
              typeof sel.appliedPrice === 'number' &&
              Number.isFinite(sel.appliedPrice) &&
              sel.variationTitle
            ) {
              // Preserve previously applied quotation snapshot if variation was later deactivated
              price = sel.appliedPrice;
            } else {
              hasPendingVariationSelection = true;
            }
          }

          totalCategoryCost += price;
          if (sel.variationId && variationTitle) {
            appliedCoatings.push({
              categoryId: cat.id,
              categoryTitle: cat.title,
              variationId: sel.variationId,
              variationTitle,
              price,
              ...(isManualEntry ? { isManualLegacy: true } : {}),
            });
          }
          if (cat.legacyKey === 'arc') arc = price;
          else if (cat.legacyKey === 'blucut') blucut = price;
          else if (cat.legacyKey === 'blucutPremium') blucutPremium = price;
          else if (cat.legacyKey === 'photochrom') photochrom = price;
          else if (cat.legacyKey === 'uv') uv = price;
          else if (cat.legacyKey === 'photochromPremium') photochromPremium = price;
        }
      } else if (isCategoryManualPricingAllowed(cat)) {
        if (cat.legacyKey) {
          const legacyAmt = getLegacyCategoryAmount(col, cat.legacyKey);
          totalCategoryCost += legacyAmt;
          if (legacyAmt > 0) {
            appliedCoatings.push({
              categoryId: cat.id,
              categoryTitle: cat.title,
              price: legacyAmt,
              isManualLegacy: true,
            });
          }
          if (cat.legacyKey === 'arc') arc = legacyAmt;
          else if (cat.legacyKey === 'blucut') blucut = legacyAmt;
          else if (cat.legacyKey === 'blucutPremium') blucutPremium = legacyAmt;
          else if (cat.legacyKey === 'photochrom') photochrom = legacyAmt;
          else if (cat.legacyKey === 'uv') uv = legacyAmt;
          else if (cat.legacyKey === 'photochromPremium') photochromPremium = legacyAmt;
        } else {
          const sel = col.coatingSelections?.[cat.id];
          if (sel?.included) {
            const manualAmt = parseAmount(sel.manualAmount ?? '');
            totalCategoryCost += manualAmt;
            appliedCoatings.push({
              categoryId: cat.id,
              categoryTitle: cat.title,
              price: manualAmt,
              isManualLegacy: true,
            });
          }
        }
      }
    }
  }

  // Lens Cost = Base Cost + Applicable Coating Categories + OTHERS
  const lensCost = safeBase + totalCategoryCost + others;

  // Gross Specs Cost = Lens Cost + Frame Cost
  const grossSpecsCost = lensCost + frameCost;

  // Discount D deduction: Final Specs Amount = Gross Specs Cost - Discount Amount
  const discountAmount = col.dChecked ? parseAmount(col.dAmount) : 0;
  const isDiscountExceeding = col.dChecked && discountAmount > grossSpecsCost;
  const finalSpecsAmount = Math.max(0, grossSpecsCost - discountAmount);

  return {
    baseCost: safeBase,
    frameCost,
    arc,
    blucut,
    blucutPremium,
    photochrom,
    uv,
    photochromPremium,
    others,
    appliedCoatings,
    hasPendingVariationSelection,
    lensCost,
    grossSpecsCost,
    discountAmount,
    finalSpecsAmount,
    specsCost: finalSpecsAmount,
    isDiscountExceeding,
  };
}

export function formatCurrency(amount: number): string {
  return `₹${amount.toLocaleString('en-IN', {
    minimumFractionDigits: amount % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  })}`;
}

export type BrandMediaType = 'image' | 'video';

export type BrandMediaStorageProvider =
  | 'backblaze-b2'
  | 'firebase-storage'
  | 'cloudflare-r2'
  | 'external-url'
  | 'local-test';

export interface BrandMediaItem {
  id: string;
  brandId: string;
  type: BrandMediaType;
  title: string;
  mimeType: string;
  sizeBytes: number;
  width?: number;
  height?: number;
  durationSeconds?: number;
  storageProvider: BrandMediaStorageProvider;
  storagePath: string;
  downloadUrl?: string;
  thumbnailUrl?: string;
  sortOrder: number;
  isActive: boolean;
  createdBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export function sortBrandMedia(list: BrandMediaItem[]): BrandMediaItem[] {
  return [...list].sort((a, b) => {
    if (a.sortOrder !== b.sortOrder) return a.sortOrder - b.sortOrder;
    return a.title.localeCompare(b.title) || a.id.localeCompare(b.id);
  });
}

export function createEmptyBrandColumn(columnId: string, brandId = ''): BrandColumnState {
  return {
    columnId,
    brandId,
    frameCost: '',
    arc: '',
    blucut: '',
    blucutPremium: '',
    photochrom: '',
    uvChecked: false,
    uvAmount: '',
    photochromPremiumChecked: false,
    photochromPremiumAmount: '',
    othersChecked: false,
    othersAmount: '',
    coatingSelections: {},
    dChecked: false,
    dAmount: '',
  };
}
