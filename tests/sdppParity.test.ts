import test from 'node:test';
import assert from 'node:assert/strict';
import { runSDPPCalculations } from '../src/services/sdpCalculator';
import { maxClientDob, maxChildDob, isClientDobAllowed, isChildDobAllowed, childAgeText } from '../src/lib/dateRules';

// Standalone SDPP (SDPP-Value-Projection) figures, same inputs — parity pins.
const base = { dob: '1996-06-15', purchaseDate: '2026-06-15', gender: 'Male' as const, projectionMonth: 36 };
test('SDPP parity Elite 30/15 Monthly 5000 HI1000', () => {
  const r = runSDPPCalculations({ ...base, sdppPlan: 'Elite', paymentMethod: 'Monthly', term: 15, targetPremium: 5000, dailyHospitalCoverage: 1000 } as any);
  assert.equal(r.maturity7, 1383647);
  // Projection is a 7%-9% range: final year-end values equal maturity7/9.
  assert.equal(r.projection.at(-1)!.accountValue7, r.maturity7);
  assert.equal(r.projection.at(-1)!.accountValue9, r.maturity9);
  assert.ok(r.maturity9 > r.maturity7);
  assert.equal((r as any).customMaturity, undefined);
});
test('SDPP parity Prime 40/15 Monthly 10000', () => {
  const r = runSDPPCalculations({ ...base, dob: '1986-06-15', sdppPlan: 'Prime', paymentMethod: 'Monthly', term: 15, targetPremium: 10000, projectionMonth: 60 } as any);
  assert.equal(r.maturity7, 2804363); assert.equal(r.maturity9, 3287117);
});
test('SDPP CI cap 15 lakh standalone', () => {
  const r = runSDPPCalculations({ ...base, sdppPlan: 'Elite', paymentMethod: 'Monthly', term: 15, targetPremium: 20000, dailyHospitalCoverage: 2000 } as any);
  assert.equal(r.ciCoverage, 1500000);
});
test('hospital rider premium parity with standalone (age/daily/mode matrix)', () => {
  // HI annual premium = (daily/1000) x HI_TABLE[age][riderTerm-5];
  // mode premium = annual x months/12, modal factor applied once.
  const cases: Array<[number, number, string, number, number]> = [
    // age, daily, mode, hiMonthly, hiMode — standalone SDPP same inputs
    [30, 1000, 'Monthly', 70, 70], [30, 2000, 'Quarterly', 140, 420],
    [30, 5000, 'Yearly', 350, 4200], [40, 1000, 'Half-yearly', 842 / 12, 421],
    [40, 5000, 'Monthly', 4210 / 12, 4210 / 12],
  ];
  for (const [age, daily, mode, monthly, modePremium] of cases) {
    const dep = { Monthly: 5000, Quarterly: 15000, 'Half-yearly': 30000, Yearly: 60000 }[mode];
    const r = runSDPPCalculations({ age, gender: 'Male', sdppPlan: 'Elite', paymentMethod: mode, term: 15, targetPremium: dep, dailyHospitalCoverage: daily } as any);
    assert.ok(Math.abs(r.hiMonthlyPremium - monthly) < 0.01, `${age}/${daily}/${mode} monthly ${r.hiMonthlyPremium}`);
    assert.ok(Math.abs(r.hiModePremium - modePremium) < 0.01, `${age}/${daily}/${mode} mode ${r.hiModePremium}`);
  }
  // Screenshot case: daily 5,000 (Tk 1,25,000/yr), term 10, Yearly deposit
  // 50,000, FA 5,00,000 -> HI Tk 3,995/yr (rate 799 x 5), Tk 332.92/month.
  const shot = runSDPPCalculations({ age: 25, gender: 'Male', sdppPlan: 'Elite', paymentMethod: 'Yearly', term: 10, targetPremium: 50000, dailyHospitalCoverage: 5000 } as any);
  assert.equal(shot.hospitalCoverage, 125000);
  assert.ok(Math.abs(shot.hiModePremium - 3995) < 0.01);
  assert.ok(Math.abs(shot.hiMonthlyPremium - 3995 / 12) < 0.01);
});
test('client DOB 17y5m boundary', () => {
  assert.equal(maxClientDob('2026-12-30'), '2009-07-30');
  assert.equal(isClientDobAllowed('2009-07-30', '2026-12-30'), true);
  assert.equal(isClientDobAllowed('2009-07-31', '2026-12-30'), false);
});
test('child DOB 30 days boundary + age label', () => {
  assert.equal(maxChildDob('2026-12-30'), '2026-11-30');
  assert.equal(isChildDobAllowed('2026-11-30', '2026-12-30'), true);
  assert.equal(isChildDobAllowed('2026-12-01', '2026-12-30'), false);
  assert.equal(childAgeText('2025-12-31', '2026-12-30'), '11 months');
  assert.equal(childAgeText('2020-06-15', '2026-12-30'), '6 years 6 months');
});
