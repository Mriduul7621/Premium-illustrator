import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  TERM_ANNUAL_RATES,
  TERM_OPTIONS,
  isTermAgeEligible,
  termPremium,
  termBreakdown,
  termBenefits,
  ACCISHIELD_COVERAGE,
  ACCISHIELD_BENEFITS,
  ACCISHIELD_NOTE,
} from '../src/lib/termAssurance.ts';

// Shanta Assurance (Term Policy) prototype chart pins (Mahadi 2026-12-30).
test('age 33 chart matches screenshot: Self 1061, Plus 1554, Family 2267', () => {
  assert.equal(termPremium(33, 'Self', 'Yearly'), 1061);
  assert.equal(termPremium(33, 'Plus', 'Yearly'), 1554);
  assert.equal(termPremium(33, 'Family', 'Yearly'), 2267);
});

test('age 33 Self breakdown is Health 690 + AcciShield 265 + Telemedicine 106', () => {
  assert.deepEqual(termBreakdown(1061), {
    health: 690,
    acciShield: 265,
    telemedicine: 106,
    total: 1061,
  });
});

test('half-yearly is round(annual * 0.53)', () => {
  assert.equal(termPremium(33, 'Self', 'Half-Yearly'), Math.round(1061 * 0.53));
  assert.equal(termPremium(33, 'Family', 'Half-Yearly'), Math.round(2267 * 0.53));
  assert.equal(termPremium(18, 'Self', 'Half-Yearly'), Math.round(792 * 0.53));
  assert.equal(termPremium(55, 'Family', 'Half-Yearly'), Math.round(6798 * 0.53));
});

test('breakdown always sums to total for every age, option and policy term', () => {
  for (let age = 18; age <= 55; age++) {
    for (const option of TERM_OPTIONS) {
      for (const policyTerm of ['Yearly', 'Half-Yearly'] as const) {
        const total = termPremium(age, option, policyTerm);
        assert.ok(total !== null && total > 0, `${age} ${option} ${policyTerm}`);
        const parts = termBreakdown(total);
        assert.equal(parts.health + parts.acciShield + parts.telemedicine, total);
        assert.equal(parts.telemedicine, Math.round(total * 0.10));
        assert.equal(parts.health, Math.round(total * 0.65));
      }
    }
  }
});

test('chart covers exactly ages 18-55 and eligibility matches', () => {
  assert.deepEqual(
    Object.keys(TERM_ANNUAL_RATES).map(Number).sort((a, b) => a - b),
    Array.from({ length: 38 }, (_, i) => i + 18),
  );
  assert.equal(isTermAgeEligible(17), false);
  assert.equal(isTermAgeEligible(18), true);
  assert.equal(isTermAgeEligible(55), true);
  assert.equal(isTermAgeEligible(56), false);
  assert.equal(termPremium(17, 'Self', 'Yearly'), null);
  assert.equal(termPremium(56, 'Self', 'Yearly'), null);
});

test('benefits carry only the supplied facts per option', () => {
  assert.ok(termBenefits('Self')[0].includes('up to 25 nights'));
  assert.ok(termBenefits('Plus')[0].includes('up to 40 nights'));
  assert.ok(termBenefits('Family')[0].includes('up to 70 nights'));
  for (const option of TERM_OPTIONS) {
    const text = termBenefits(option).join(' ');
    assert.ok(text.includes('Tk 1,000 per night'));
    assert.ok(text.includes('Telemedicine'));
    assert.ok(text.includes('Accident Shield Tk 1,00,000'));
    assert.ok(text.includes('Hospital discount'));
  }
});

// AcciShield detail pins (Mahadi 2026-12-30, policy-kit verified).
test('AcciShield detail: AD/APTD 1,00,000, AMR 15,000 including OPD 1,500', () => {
  assert.equal(ACCISHIELD_COVERAGE, 100000);
  assert.deepEqual(ACCISHIELD_BENEFITS.map(b => b.code), ['AD', 'APTD', 'AMR', 'OPD']);
  const by = Object.fromEntries(ACCISHIELD_BENEFITS.map(b => [b.code, b]));
  assert.equal(by.AD.amount, 100000);
  assert.ok(by.AD.meaning.includes('90 days'));
  assert.equal(by.APTD.amount, 100000);
  assert.ok(by.APTD.meaning.includes('6 months'));
  assert.ok(by.APTD.meaning.includes('180 days'));
  assert.equal(by.AMR.amount, 15000);
  assert.equal(by.OPD.amount, 1500);
  assert.ok(by.AMR.meaning.includes('including OPD up to Tk 1,500'));
  assert.ok(by.OPD.meaning.includes('within the AMR benefit'));
  const allText = ACCISHIELD_BENEFITS.map(b => `${b.name} ${b.meaning}`).join(' ');
  assert.ok(!/deduct|not extra|alada/i.test(allText));
  assert.ok(ACCISHIELD_NOTE.includes('main policyholder only'));
});
