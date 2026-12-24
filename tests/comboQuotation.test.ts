import { test } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToString } from 'react-dom/server';
import PlanQuotationModal from '../src/components/PlanQuotationModal';
import { buildComboQuotation, comboMoneyRange, computeComboFigures, COMBO_GOOD_TO_KNOW, COMBO_DISCLAIMER } from '../src/lib/comboQuotation';
import { buildQuotationModel, taxRebateAmount } from '../src/lib/quotationModel';
import { formatCurrency } from '../src/lib/utils';
import { calculatePremiums } from '../src/services/calculator';
import { runSDPPCalculations } from '../src/services/sdpCalculator';
import type { CalculationInput } from '../src/data/types';
import { comboFixture, quotationFixture } from './fixtures';

const renderPreview = (options: any): string =>
  renderToString(React.createElement(PlanQuotationModal, {
    ...options, isOpen: true, embedded: true, showProjection: false,
    onClose: () => {}, onViewPremiumBreakdown: () => {}, onViewModeComparison: () => {},
  })).replace(/<!-- -->/g, '');

/** Elite combo: primary endowment + SDPP Elite 5,000/month, age 30, 12 years. */
function eliteCombo() {
  const primary = quotationFixture('endowment');
  const input: CalculationInput = {
    ...primary.input, age: 30, dob: '1996-01-01', sumAssured: 720000,
    sdppPlan: 'Elite', targetPremium: 5000, dailyHospitalCoverage: 5000,
  };
  const selectedProduct = calculatePremiums(input).find(r => r.productId === 'endowment')!;
  const sdppComboData = runSDPPCalculations({ ...input, inputMode: 'Premium', monthlyPremium: 5000 });
  return {
    input, selectedProduct, isComboEnabled: true, sdppComboData,
    comboSdppPlan: 'Elite', comboSdppPaymentMethod: 'Monthly', comboSdppDeposit: 5000,
  };
}

test('combo PDF model: section order matches the preview sheet', () => {
  const combo = buildComboQuotation(comboFixture());
  assert.deepEqual(combo.sections.map(s => s.id),
    ['combined-premium', 'accumulated-valuation', 'accumulated-benefits', 'good-to-know', 'disclaimer', 'generated']);
  const benefits = combo.sections.find(s => s.kind === 'benefits')!;
  assert.deepEqual(benefits.blocks.map(b => b.id),
    ['accumulated-maturity', 'combined-life', 'combined-accidental', 'combined-ci', 'tax-rebate', 'hospital-discount']);
  assert.match(combo.title, /Combo Package$/);
  const text = JSON.stringify(combo);
  assert.doesNotMatch(text, /Your policy, year by year|Premium breakdown|Important information & next steps|Covered diseases|8% AVG/);
  // Mahadi 2026-12-24: combo preview/PDF-e value schedule / year-by-year projection nai.
  assert.doesNotMatch(text, /Policy value schedule|Year-by-year account projection|see the year-by-year values/);
});

test('combo preview renders the same headings in the same order as the PDF model', () => {
  const options = eliteCombo();
  const html = renderPreview(options);
  const combo = buildComboQuotation(options);
  const headings = [
    'UNOFFICIAL SAMPLE ILLUSTRATION', 'Proposal Quotation Statement',
    'Client Profile Details', 'Policy Parameters',
    'COMBINED PREMIUM / DEPOSIT', 'ACCUMULATED COMBO VALUATION', 'ACCUMULATED COMBO BENEFITS',
    ...combo.sections.flatMap(s => s.kind === 'benefits' ? s.blocks.map(b => b.title) : []),
    'Good to know before you decide', 'Important Disclaimer & Notes',
    'Generated via T&D Team PremiumPulse Engine',
  ];
  let at = -1;
  for (const heading of headings) {
    const next = html.indexOf(heading.replace(/&/g, '&amp;'), at + 1);
    assert.ok(next > at, `preview heading in order: ${heading}`);
    at = next;
  }
  const normalize = (value: string) => value.replace(/\s+([,.])/g, '$1').replace(/\s+/g, ' ');
  const plain = normalize(html.replace(/<[^>]+>/g, ' '));
  for (const bullet of [...COMBO_GOOD_TO_KNOW, ...COMBO_DISCLAIMER]) {
    assert.ok(plain.includes(normalize(bullet)), `preview bullet matches PDF text: ${bullet.slice(0, 40)}`);
  }
});

test('combo Elite: total paid includes extra premium; combined = primary + deposit + extra', () => {
  const options = eliteCombo();
  const f = computeComboFigures(options);
  assert.ok(Math.abs(f.sdppExtraPerPayment - 378.58) < 0.5, String(f.sdppExtraPerPayment));
  assert.equal(f.sdppDepositTotal, 720000);
  assert.equal(f.sdppTotalPaid, options.sdppComboData.totalPremiumPaid);
  assert.ok(f.sdppTotalPaid > f.sdppDepositTotal, 'extra premium is in the total paid');
  assert.equal(f.sdppTotalPaidLabel, 'Total Paid (deposit + extra premium):');
  assert.equal(f.combinedTotalPaid, f.primaryPaid + f.sdppTotalPaid);
  assert.ok(Math.abs(f.combinedPerPayment - (f.primaryPerPayment + 5000 + f.sdppExtraPerPayment)) < 0.01);
  const html = renderPreview(options);
  assert.ok(html.includes('Total Paid (deposit + extra premium):'));
  assert.ok(html.includes(formatCurrency(f.sdppTotalPaid)));
  assert.ok(html.includes(formatCurrency(f.combinedTotalPaid)));
  assert.ok(html.includes(formatCurrency(f.combinedPerPayment)));
});

test('combo Signature/Prime: no extra premium, deposit label unchanged', () => {
  const f = computeComboFigures(comboFixture()); // Prime
  assert.equal(f.sdppExtraPerPayment, 0);
  assert.equal(f.sdppTotalPaid, f.sdppDepositTotal);
  assert.equal(f.sdppTotalPaidLabel, 'Total Deposit Paid:');
});

test('combo maturity: SDPP 7%-9% range total, never averaged (Mahadi 2026-12-24)', () => {
  const options = eliteCombo();
  const f = computeComboFigures(options);
  assert.equal(f.sdppMaturity7, Math.round(options.sdppComboData.maturity7));
  assert.equal(f.sdppMaturity9, Math.round(options.sdppComboData.maturity9));
  assert.ok(f.sdppMaturity9 > f.sdppMaturity7, '9% scenario above 7%');
  assert.equal(f.accumulatedMaturity, f.primaryMaturity + f.sdppMaturity7);
  assert.equal(f.accumulatedMaturity9, f.primaryMaturity + f.sdppMaturity9);
  assert.equal(f.maturityBenefitTitle, 'ACCUMULATED MATURITY BENEFIT (SDPP 7% - 9% SCENARIO)');
  const range = comboMoneyRange(f.accumulatedMaturity, f.accumulatedMaturity9);
  const combo = buildComboQuotation(options);
  const benefits = combo.sections.find(s => s.kind === 'benefits')!;
  const block = benefits.blocks.find(b => b.id === 'accumulated-maturity')!;
  assert.equal(block.value, range);
  assert.ok(block.subtitle.includes(`At 7%:`) && block.subtitle.includes(`At 9%:`));
  const cards = combo.sections.find(s => s.kind === 'cards')!;
  assert.ok(JSON.stringify(cards).includes(comboMoneyRange(f.sdppMaturity7, f.sdppMaturity9)));
  assert.ok(JSON.stringify(cards).includes(range));
  const html = renderPreview(options);
  assert.ok(html.includes(f.maturityBenefitTitle));
  assert.ok(!html.includes('8% AVG'));
});

test('combo child stipend uses the plan percentage, not a hardcoded 2%', () => {
  for (const [id, pct] of [['scep_1', 0.01], ['scep_3', 0.03]] as const) {
    const primary = quotationFixture('scep_3');
    const options = {
      ...comboFixture(), input: primary.input,
      selectedProduct: { ...primary.selectedProduct!, productId: id },
    };
    const f = computeComboFigures(options);
    assert.equal(f.childPercentage, pct);
    assert.equal(f.childStipendMonthly, primary.input.sumAssured * pct);
    assert.ok(renderPreview(options).includes(`${formatCurrency(primary.input.sumAssured * pct)} / Month`), id);
  }
});

test('combo accidental/CI figures use engine fields and caps', () => {
  const options = eliteCombo();
  const f = computeComboFigures(options);
  assert.equal(f.sdppAccidentalBenefit, options.sdppComboData.accidentalBenefit);
  assert.equal(f.sdppAptdCover, options.sdppComboData.accidentalBenefit);
  assert.equal(f.sdppAccidentalDeathCover, f.sdppDeathBenefit + f.sdppAccidentalBenefit);
  assert.equal(f.sdppCi, options.sdppComboData.ciCoverage);

  // Large sums assured: rider caps bite instead of uncapped 2x/15%/3x.
  const bigInput = { ...options.input, sumAssured: 10000000, hasAccidentalProtection: true, hasCIClassic: true };
  const bigProduct = calculatePremiums(bigInput).find(r => r.productId === 'endowment')!;
  const big = computeComboFigures({ ...options, input: bigInput, selectedProduct: bigProduct });
  assert.equal(big.policy1AccidentalCover, 15000000); // SA + 50 lakh capped rider SA
  assert.equal(big.policy1DisabilityEach, 5000000);
  assert.equal(big.policy1MedicalReimbursement, 500000);
  assert.equal(big.primaryCi, 1500000); // 50% of SA capped at 15 lakh

  // Below the CI rider minimum sum assured there is no CI cover.
  const lowInput = { ...options.input, sumAssured: 150000, hasCIClassic: true };
  const lowProduct = calculatePremiums(lowInput).find(r => r.productId === 'endowment')!;
  assert.equal(computeComboFigures({ ...options, input: lowInput, selectedProduct: lowProduct }).primaryCi, 0);
});

test('combo tax rebate matches the shared rebate rule', () => {
  const options = comboFixture();
  const f = computeComboFigures(options);
  assert.equal(f.primaryTaxRebate, taxRebateAmount(options.selectedProduct!.totalPremium.Yearly,
    { isDeposit: false, sumAssured: options.input.sumAssured }));
  assert.equal(f.sdppTaxRebate, taxRebateAmount(120000, { isDeposit: true }));
});

test('combo model: no CI appendix; non-combo model unchanged', () => {
  const options = comboFixture();
  const comboModel = buildQuotationModel({ ...options, input: { ...options.input, hasCIClassic: true } });
  assert.ok(comboModel.combo);
  assert.equal(comboModel.ciSchedule, undefined);
  const single = buildQuotationModel({
    ...quotationFixture('endowment'),
    input: { ...quotationFixture('endowment').input, hasCIClassic: true },
  });
  assert.equal(single.combo, undefined);
  assert.equal(single.ciSchedule!.rider, 'classic');
});
