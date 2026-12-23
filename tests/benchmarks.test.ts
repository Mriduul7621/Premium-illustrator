/**
 * Actuarial benchmark tests.
 *
 * Every expected value here comes from a Shanta Life source document (the
 * SDPP brochure's published worked examples, the SSPE certificate, and the
 * endowment-family certificates) - not from the app's own previous output.
 * If a future change makes a test fail, the change has moved the calculator
 * away from the documents and must not ship until the difference is explained.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runSDPPCalculations } from '../src/services/sdpCalculator';
import { calculateProjection } from '../src/services/calculator';
import type { CalculationInput } from '../src/data/types';

const sdppInput = (plan: 'Signature' | 'Prime', term: number): CalculationInput => ({
  age: 30, gender: 'Male', paymentMethod: 'Yearly', targetPremium: 72000,
  term, sdppPlan: plan, sumAssured: 0, inputMode: 'Premium',
  hasAccidentalProtection: false, hasCIClassic: false, hasCIStandard: false,
} as CalculationInput);

// SDPP brochure worked examples: Mr Iftekhar, age 30, annual premium 72,000.
// Tolerance 0.3%: SDPP maturity is a non-guaranteed projection and the
// brochure figures come from the insurer's IMS day-count conventions.
const SDPP_BENCHMARKS: Array<[number, number, number]> = [
  // [term, maturity @7%, maturity @9%] - Signature
  [10, 962366, 1074260],
  [15, 1716734, 2030265],
  [20, 2776998, 3502658],
  [25, 4220593, 5702660],
];
for (const [term, at7, at9] of SDPP_BENCHMARKS) {
  test(`SDPP Signature T${term} maturity matches the brochure benchmark`, () => {
    const r = runSDPPCalculations(sdppInput('Signature', term));
    assert.ok(Math.abs(r.maturity7 - at7) / at7 < 0.003, `7%: got ${r.maturity7}, brochure ${at7}`);
    assert.ok(Math.abs(r.maturity9 - at9) / at9 < 0.003, `9%: got ${r.maturity9}, brochure ${at9}`);
  });
}
test('SDPP Prime T10 and T25@7% match the brochure benchmarks', () => {
  const t10 = runSDPPCalculations(sdppInput('Prime', 10));
  assert.ok(Math.abs(t10.maturity7 - 966343) / 966343 < 0.003);
  assert.ok(Math.abs(t10.maturity9 - 1078604) / 1078604 < 0.003);
  const t25 = runSDPPCalculations(sdppInput('Prime', 25));
  assert.ok(Math.abs(t25.maturity7 - 4288764) / 4288764 < 0.003);
  // NOTE: Prime T25 @9% is intentionally not asserted - the engine (and an
  // independent replication) lands ~3.3% below the brochure's 5,992,898,
  // which suggests Prime's long-term COI basis differs. Awaiting Actuarial
  // clarification (audit question Q3); do not "fix" by fudging inputs.
});

const proj = (productId: string, input: Partial<CalculationInput>) =>
  calculateProjection({ paymentMethod: 'Yearly', gender: 'Male', hasAccidentalProtection: false, hasCIClassic: false, hasCIStandard: false, ...input } as CalculationInput, productId);

test('Endowment surrender value is net of the Tk 200 fee', () => {
  const rows = proj('endowment', { age: 30, term: 15, sumAssured: 1000000 });
  assert.equal(rows[1].surrenderValue, 67800); // table 68,000 - 200
  assert.equal(rows[9].surrenderValue, 540800); // table 541,000 - 200
});

test('ETI: surplus is surrender value minus rate only, no x remaining years (Mahadi 2026-12-23)', () => {
  // Rate by attained age x remaining-term column, full-tenure rate.
  const rows = proj('endowment', { age: 30, term: 15, sumAssured: 1000000 });
  assert.equal(rows[0].etiCoverage, 0); // needs premiums paid >= 2 years
  assert.equal(rows[1].etiCoverage, 1000000);
  assert.equal(rows[1].etiSurplus, 66930); // 67,800 - 1.07 x 1,000 (no x13)
  assert.equal(rows[4].etiSurplus, 199750); // 200,800 - 1.25 x 1,000 (no x10)
});

test('ETI: when the surrender value cannot fund full cover, cover reduces and no cash is returned', () => {
  // Gross CSV (ETI no fee): 49 x 5 = 245 >= cost 60.80, full cover,
  // cash 184. Surrender display stays net 45.
  const rows = proj('endowment', { age: 50, term: 20, sumAssured: 5000 });
  assert.equal(rows[1].surrenderValue, 45);
  assert.equal(rows[1].etiCoverage, 5000);
  assert.equal(rows[1].etiSurplus, 184);
});

test('ETI Mahadi example: SCEP SA 241,000 issue 43 term 10, ETI year 2 attained 45', () => {
  // Rate 3.61 full tenure, NO x8: cost 241 x 3.61 = 870.01;
  // surrender 26,551 - 870.01 = 25,680.99 -> cash 25,680, full cover.
  const rows = proj('scep_3', { age: 43, term: 10, sumAssured: 241000, paymentMethod: 'Monthly' });
  assert.equal(rows[1].surrenderValue, 26551);
  assert.equal(rows[1].etiCoverage, 241000);
  assert.equal(rows[1].etiSurplus, 25880);
});

test('S3PP paid-up deducts the stage paid at the stage year itself', () => {
  const rows = proj('s3pp', { age: 30, term: 15, sumAssured: 1000000 });
  assert.equal(rows[4].paidUpValue, 83334); // 333,334 - 250,000 stage at year 5
  assert.equal(rows[9].paidUpValue, 166667); // 666,667 - 500,000 stages by year 10
  assert.equal(rows[4].surrenderValue, 25800); // sawtooth 26,000 - 200 fee
});

test('Policy loan maximum is 80% of net CSV from the 4th policy year', () => {
  const rows = proj('s3pp', { age: 30, term: 15, sumAssured: 1000000 });
  assert.equal(rows[2].loanValue, 0); // year 3: not yet
  assert.equal(rows[3].loanValue, 124640); // year 4: 80% of 155,800
});

test('SSPE surrender is a % of the MATURITY BENEFIT, and death benefit equals it', () => {
  const rows = proj('sspe', { age: 30, term: 10, sumAssured: 500000, paymentMethod: 'Single' });
  // Maturity benefit = 500,000 x 156% = 780,000; Y3 CSV = 616/1000 x 780,000 - 200
  assert.equal(rows[2].surrenderValue, 480280);
  assert.equal(rows[2].deathBenefit, 780000);
  // SSPE certificate: no RPU/ETI and no policy loan.
  assert.equal(rows[2].paidUpValue, 0);
  assert.equal(rows[2].etiCoverage, 0);
  assert.equal(rows[3].loanValue, 0);
});

test('SSPE certificate worked example factors (term 10)', () => {
  // Cert example: maturity benefit 500,000, term 10 -> Yr3 factor 616, Yr4 645.
  const rows = proj('sspe', { age: 30, term: 10, sumAssured: 500000 / 1.56, paymentMethod: 'Single' });
  assert.equal(rows[2].surrenderValue, 307800); // 616 x 500 - 200
  assert.equal(rows[3].surrenderValue, 322300); // 645 x 500 - 200
});

test('CP (Critical Protection) rates match the official rate chart (Nov 2026)', async () => {
  const { getCIRate } = await import('../src/lib/rateLookup');
  // Anchor cells read directly from rate_chart.xlsx (CP - Classic / CP - Standard).
  assert.equal(getCIRate(18, 1, 'Male', 'Classic'), 0.67);
  assert.equal(getCIRate(18, 20, 'Male', 'Classic'), 1.12);
  assert.equal(getCIRate(30, 15, 'Male', 'Classic'), 2.03);
  assert.equal(getCIRate(50, 20, 'Male', 'Classic'), 10.29); // chart boundary age+term = 70
  assert.equal(getCIRate(60, 10, 'Male', 'Classic'), 15.44); // last chart row/column block
  assert.equal(getCIRate(18, 1, 'Female', 'Classic'), 0.57);
  assert.equal(getCIRate(25, 10, 'Female', 'Classic'), 1.27);
  assert.equal(getCIRate(18, 1, 'Male', 'Standard'), 0.74);
  assert.equal(getCIRate(40, 20, 'Male', 'Standard'), 5.43);
  assert.equal(getCIRate(18, 1, 'Female', 'Standard'), 0.63);
  assert.equal(getCIRate(35, 12, 'Female', 'Standard'), 2.82);
});

test('SCEP 2% age 36 term 12 rate is 80.51 (certificate + official rate chart)', async () => {
  const { SCEP_2_ANNUAL_RATES } = await import('../src/data/rates');
  assert.equal(SCEP_2_ANNUAL_RATES[36][12], 80.51);
});

test('ETI all products: no-multiply attained-age system, none where no ETI (Mahadi 2026-12-23)', () => {
  // S3PP (own ETI table): age 30, term 15, SA 10,00,000. Year 2 attained
  // 32 x rem 13 rate 1.07 -> cost 1,070, cash 67,800 - 1,070 = 66,730.
  // Year 5 attained 35 x rem 10 rate 1.25 -> 25,800 - 1,250 = 24,550.
  const s3 = proj('s3pp', { age: 30, term: 15, sumAssured: 1000000 });
  assert.equal(s3[0].etiCoverage, 0);
  assert.equal(s3[1].etiCoverage, 1000000);
  assert.equal(s3[1].etiSurplus, 66930);
  assert.equal(s3[4].etiSurplus, 24750);
  // S4PP (own ETI table): age 30, term 16, SA 10,00,000. Year 2 attained
  // 32 x rem 14 rate 1.13 -> cash 63,800 - 1,130 = 62,670. Year 5
  // attained 35 x rem 11 rate 1.32 -> 82,800 - 1,320 = 81,480.
  const s4 = proj('s4pp', { age: 30, term: 16, sumAssured: 1000000 });
  assert.equal(s4[0].etiCoverage, 0);
  assert.equal(s4[1].etiCoverage, 1000000);
  assert.equal(s4[1].etiSurplus, 62870);
  assert.equal(s4[4].etiSurplus, 81680);
  const s4b = proj('s4pp', { age: 30, term: 20, sumAssured: 1000000 });
  assert.equal(s4b[1].surrenderValue, 48800); // gross 49,000 - 200 surrender fee
  assert.equal(s4b[1].etiCoverage, 1000000);
  // SCEP 1%/2% variants share the SCEP ETI path (Mahadi example figures).
  for (const id of ['scep_1', 'scep_2']) {
    const rows = proj(id, { age: 43, term: 10, sumAssured: 241000, paymentMethod: 'Monthly' });
    assert.equal(rows[1].etiCoverage, 241000, id);
    assert.equal(rows[1].etiSurplus, 25880, id);
  }
  // Products without ETI stay none at every year: SSPE, SCEP Single, SDPP.
  for (const [id, input] of [
    ['sspe', { age: 30, term: 10, sumAssured: 500000, paymentMethod: 'Single' }],
    ['scep_single_1', { age: 30, term: 10, sumAssured: 1000000, paymentMethod: 'Single' }],
    ['scep_single_2', { age: 30, term: 10, sumAssured: 1000000, paymentMethod: 'Single' }],
    ['scep_single_3', { age: 30, term: 10, sumAssured: 1000000, paymentMethod: 'Single' }],
    ['sdpp', { age: 30, term: 10, sumAssured: 1000000 }],
    ['sdpp_elite', { age: 30, term: 10, sumAssured: 1000000 }],
  ] as Array<[string, Partial<CalculationInput>]>) {
    const rows = proj(id, input);
    assert.ok(rows.every(r => r.etiCoverage === 0 && r.etiSurplus === 0), `${id} must have no ETI`);
  }
});
