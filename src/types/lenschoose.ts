export type UserRole = 'admin' | 'user';

export type ApprovalStatus = 'pending' | 'approved' | 'rejected' | 'revoked';

export type AppSection =
  | 'calculate'
  | 'coating-benefits'
  | 'design-benefits'
  | 'brands'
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

export interface BrandColumnState {
  columnId: string;
  brandId: string;
  frameCost: string;
  // Direct amount fields (no checkboxes)
  arc: string;
  blucut: string;
  blucutPremium: string;
  photochrom: string;
  // Optional lens checkboxes + amounts
  uvChecked: boolean;
  uvAmount: string;
  photochromPremiumChecked: boolean;
  photochromPremiumAmount: string;
  othersChecked: boolean;
  othersAmount: string;
  // Discount checkbox (strictly labeled D) + amount (kept separate from Specs Cost)
  dChecked: boolean;
  dAmount: string;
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

export function computeBrandCosts(col: BrandColumnState, baseCost: number): ComputedBrandCosts {
  const safeBase = Number.isFinite(baseCost) && baseCost >= 0 ? baseCost : 0;
  const frameCost = parseAmount(col.frameCost);
  const arc = parseAmount(col.arc);
  const blucut = parseAmount(col.blucut);
  const blucutPremium = parseAmount(col.blucutPremium);
  const photochrom = parseAmount(col.photochrom);

  const uv = col.uvChecked ? parseAmount(col.uvAmount) : 0;
  const photochromPremium = col.photochromPremiumChecked ? parseAmount(col.photochromPremiumAmount) : 0;
  const others = col.othersChecked ? parseAmount(col.othersAmount) : 0;

  // Lens Cost = Base Cost + ARC + UV + BLUCUT + BLUCUT PREMIUM + PHOTOCHROM + PHOTOCHROM PREMIUM + OTHERS
  const lensCost = safeBase + arc + uv + blucut + blucutPremium + photochrom + photochromPremium + others;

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
    dChecked: false,
    dAmount: '',
  };
}
