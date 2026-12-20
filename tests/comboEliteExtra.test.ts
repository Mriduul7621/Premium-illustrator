import test from 'node:test';
import assert from 'node:assert/strict';
import { runSDPPCalculations } from '../src/services/sdpCalculator';
import { calculatePremiums } from '../src/services/calculator';
import { comboExtraPremium, comboPayablePerPayment, comboPayableOverTerm } from '../src/lib/comboPremium';
import { buildQuotationModel } from '../src/lib/quotationModel';
import type { CalculationInput } from '../src/data/types';

const base: CalculationInput = { dob:'1996-01-01', age:30, term:12, sumAssured:720000, gender:'Male', paymentMethod:'Monthly', hasAccidentalProtection:false, hasCIClassic:false, hasCIStandard:false, inputMode:'Premium', sdppPlan:'Elite', targetPremium:5000, monthlyPremium:5000, dailyHospitalCoverage:5000 };

test('combo Elite extra premium shown in payable (5000 + 378.58 = 5378.58)', () => {
  const data = runSDPPCalculations(base);
  assert.ok(Math.abs(comboExtraPremium(data) - 378.58) < 0.5, String(comboExtraPremium(data)));
  assert.ok(Math.abs(comboPayablePerPayment(data, 5000) - 5378.58) < 0.5);
  assert.ok(comboPayableOverTerm(data, 5000, 12, 12) > 720000);
});
test('combo Signature extra 0, payable = deposit', () => {
  const data = runSDPPCalculations({ ...base, sdppPlan:'Signature' });
  assert.equal(comboExtraPremium(data), 0);
  assert.equal(comboPayablePerPayment(data, 5000), 5000);
});
test('no riders priced on SSPE or SCEP single even with stale flags', () => {
  const input = { ...base, term:15, sumAssured:100000, paymentMethod:'Single' as const, inputMode:'SumAssured' as const, hasAccidentalProtection:true, hasCIClassic:true };
  for (const id of ['sspe','scep_single_3']) {
    const r = calculatePremiums(input).find(x=>x.productId===id);
    assert.equal(r.riderPremium.Single, 0, id);
    assert.equal(r.totalPremium.Single, r.basePremium.Single, id);
  }
});
test('SSPE quotation death = maturity, accidental inbuilt total, coverage = maturity', () => {
  const input = { ...base, term:15, sumAssured:100000, paymentMethod:'Single' as const, inputMode:'SumAssured' as const, hasAccidentalProtection:true, hasCIClassic:true };
  const product = calculatePremiums(input).find(x=>x.productId==='sspe');
  const model = buildQuotationModel({ input, selectedProduct: product });
  const text = JSON.stringify(model.policies[0]);
  assert.equal(model.policies[0].coverage, product.maturityValue);
  assert.ok(text.includes('Accidental death cover (inbuilt, total)'));
  assert.ok(!text.includes('Critical illness - Classic'));
  assert.ok(!text.includes('Accidental protection rider'));
});
