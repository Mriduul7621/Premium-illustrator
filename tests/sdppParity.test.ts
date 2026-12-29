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
