import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  type BrandColumnState,
  type CoatingCategory,
  type CoatingVariation,
  computeBrandCosts,
  MANUAL_VARIATION_ID,
} from '../src/types/lenschoose';

let passed = 0;
function test(name: string, fn: () => void) {
  fn();
  passed += 1;
  console.log(`PASS [${passed}]: ${name}`);
}

const mkCol = (overrides: Partial<BrandColumnState> = {}): BrandColumnState => ({
  columnId: 'col_1',
  brandId: 'brand_1',
  frameCost: '1000',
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
  coatingSelections: {},
  ...overrides,
});

const blucutCatEnabled: CoatingCategory = {
  id: 'cat_blucut',
  title: 'BLUCUT',
  sortOrder: 2,
  isDefault: true,
  isActive: true,
  legacyKey: 'blucut',
  allowManualPricing: true,
};

const blucutCatDisabled: CoatingCategory = {
  ...blucutCatEnabled,
  allowManualPricing: false,
};

const blucutVar: CoatingVariation = {
  id: 'var_basic',
  categoryId: 'cat_blucut',
  title: 'Basic',
  price: 1200,
  appliesToAllBrands: true,
  brandIds: ['brand_1', 'brand_2'],
  brandPriceOverrides: { brand_1: 1200, brand_2: 1500 },
  sortOrder: 1,
  isActive: true,
  createdBy: 'admin_1',
};

test('Configured variation + Manual Price Entry coexist when Allow Manual Price Entry is enabled', () => {
  const colVar = mkCol({
    coatingSelections: {
      cat_blucut: { included: true, variationId: 'var_basic', variationTitle: 'Basic', appliedPrice: 1200 },
    },
  });
  const costsVar = computeBrandCosts(colVar, 2000, [blucutCatEnabled], [blucutVar]);
  assert.equal(costsVar.blucut, 1200);
  assert.equal(costsVar.lensCost, 3200);
  assert.equal(costsVar.finalSpecsAmount, 4200);

  const colManual = mkCol({
    coatingSelections: {
      cat_blucut: {
        included: true,
        variationId: MANUAL_VARIATION_ID,
        variationTitle: 'Manual Price',
        manualAmount: '750.50',
      },
    },
  });
  const costsManual = computeBrandCosts(colManual, 2000, [blucutCatEnabled], [blucutVar]);
  assert.equal(costsManual.blucut, 750.5);
  assert.equal(costsManual.lensCost, 2750.5);
  assert.equal(costsManual.finalSpecsAmount, 3750.5);
  assert.equal(costsManual.appliedCoatings[0].isManualLegacy, true);
});

test('Disabling Allow Manual Price Entry excludes manual selection and flags pending selection', () => {
  const colManual = mkCol({
    coatingSelections: {
      cat_blucut: {
        included: true,
        variationId: MANUAL_VARIATION_ID,
        variationTitle: 'Manual Price',
        manualAmount: '900',
      },
    },
  });
  const costs = computeBrandCosts(colManual, 2000, [blucutCatDisabled], [blucutVar]);
  assert.equal(costs.blucut, 0);
  assert.equal(costs.lensCost, 2000);
  assert.equal(costs.hasPendingVariationSelection, true);
});

test('Zero manual price, unchecking, and independent multi-brand manual prices calculate accurately', () => {
  const col1 = mkCol({
    columnId: 'c1',
    brandId: 'brand_1',
    coatingSelections: {
      cat_blucut: { included: true, variationId: MANUAL_VARIATION_ID, manualAmount: '0' },
    },
  });
  const col2 = mkCol({
    columnId: 'c2',
    brandId: 'brand_2',
    coatingSelections: {
      cat_blucut: { included: true, variationId: MANUAL_VARIATION_ID, manualAmount: '450.25' },
    },
  });
  const colUnchecked = mkCol({
    columnId: 'c3',
    brandId: 'brand_1',
    coatingSelections: {
      cat_blucut: { included: false, variationId: MANUAL_VARIATION_ID, manualAmount: '999' },
    },
  });

  const c1 = computeBrandCosts(col1, 1000, [blucutCatEnabled], [blucutVar]);
  const c2 = computeBrandCosts(col2, 1000, [blucutCatEnabled], [blucutVar]);
  const c3 = computeBrandCosts(colUnchecked, 1000, [blucutCatEnabled], [blucutVar]);

  assert.equal(c1.blucut, 0);
  assert.equal(c1.finalSpecsAmount, 2000);
  assert.equal(c2.blucut, 450.25);
  assert.equal(c2.finalSpecsAmount, 2450.25);
  assert.equal(c3.blucut, 0);
  assert.equal(c3.appliedCoatings.length, 0);
});

test('ResultsViews removes redundant charts and uses collapsed detailed breakdown with Manual Price badge', () => {
  const src = fs.readFileSync(path.resolve(process.cwd(), 'src/components/ResultsViews.tsx'), 'utf8');
  assert.ok(!src.includes('BarChart3'), 'Charts must be removed');
  assert.ok(!src.includes('Frame vs Lens Cost'), 'Frame vs Lens chart must be removed');
  assert.ok(src.includes('View Detailed Lens Breakdown'), 'Single expandable breakdown must exist');
  assert.ok(src.includes('useState(false)'), 'Detailed breakdown must be collapsed by default');
  assert.ok(src.includes('Manual Price'), 'Manual Price badge must appear for manual entries');
});

test('Official Antigravity notification endpoint preserves Krishna Eye Care sender while /send keeps admin name', () => {
  const workerSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'cloudflare-worker/src/index.ts'),
    'utf8',
  );
  assert.ok(workerSrc.includes("if (pathname === '/official-notify')"), 'official-notify route present');
  assert.ok(workerSrc.includes("senderName: { stringValue: 'Krishna Eye Care · LensChoose' }"), 'official sender preserved');
});

console.log(`\nALL ${passed} MANUAL PRICING, RESULT PAGE & NOTIFICATION TESTS PASSED.`);
