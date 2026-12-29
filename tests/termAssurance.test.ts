import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  TERM_ANNUAL_RATES,
  TERM_OPTIONS,
  isTermAgeEligible,
  termPremium,
  termBreakdown,
  termBenefits,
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
