import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatDateDMY, formatDateObjDMY, parseDateDMY, maskDateDMYInput, dobFromAge } from '../src/lib/dateFormat';
import { ageNearestBirthday } from '../src/services/calculator';

test('formatDateDMY converts ISO to dd/mm/yyyy', () => {
  assert.equal(formatDateDMY('1990-05-17'), '17/05/1990');
  assert.equal(formatDateDMY('2026-12-09'), '09/12/2026');
  assert.equal(formatDateDMY('2000-02-29'), '29/02/2000');
});

test('formatDateDMY rejects empty/invalid', () => {
  assert.equal(formatDateDMY(''), '');
  assert.equal(formatDateDMY(undefined), '');
  assert.equal(formatDateDMY(null), '');
  assert.equal(formatDateDMY('17/05/1990'), '');
  assert.equal(formatDateDMY('1990-02-31'), '');
  assert.equal(formatDateDMY('not-a-date'), '');
});

test('formatDateObjDMY uses local calendar day', () => {
  assert.equal(formatDateObjDMY(new Date(2026, 11, 9)), '09/12/2026');
  assert.equal(formatDateObjDMY(new Date('invalid')), '');
});

test('parseDateDMY converts dd/mm/yyyy to ISO with real-date validation', () => {
  assert.equal(parseDateDMY('17/05/1990'), '1990-05-17');
  assert.equal(parseDateDMY('29/02/2000'), '2000-02-29'); // leap year
  assert.equal(parseDateDMY('29/02/1900'), null); // 1900 not leap
  assert.equal(parseDateDMY('31/04/2026'), null); // April has 30 days
  assert.equal(parseDateDMY('00/05/1990'), null);
  assert.equal(parseDateDMY('17/13/1990'), null);
  assert.equal(parseDateDMY('7/5/1990'), null); // incomplete
  assert.equal(parseDateDMY(''), null);
});

test('maskDateDMYInput inserts slashes while typing digits', () => {
  assert.equal(maskDateDMYInput(''), '');
  assert.equal(maskDateDMYInput('1'), '1');
  assert.equal(maskDateDMYInput('17'), '17');
  assert.equal(maskDateDMYInput('170'), '17/0');
  assert.equal(maskDateDMYInput('17051990'), '17/05/1990');
  assert.equal(maskDateDMYInput('17/05/1990'), '17/05/1990');
  assert.equal(maskDateDMYInput('170519901234'), '17/05/1990'); // capped at 8 digits
  assert.equal(maskDateDMYInput('ab17cd05'), '17/05');
});

test('dobFromAge: typed age -> DOB same day/month, ANB equals typed age', () => {
  const issue = '2026-12-09';
  for (const age of [0, 1, 18, 35, 55, 65, 99]) {
    const dob = dobFromAge(age, issue);
    assert.equal(dob, `${2026 - age}-12-09`);
    const anb = ageNearestBirthday(new Date(`${dob}T00:00:00`), new Date(`${issue}T00:00:00`));
    assert.equal(anb, age, `age ${age}`);
  }
});

test('dobFromAge: birthday-today and leap-day edges', () => {
  // Issue date on a leap day, birth year not leap: clamp to 28 Feb, ANB still exact.
  const dob = dobFromAge(35, '2028-02-29');
  assert.equal(dob, '1993-02-28');
  assert.equal(ageNearestBirthday(new Date('1993-02-28T00:00:00'), new Date('2028-02-29T00:00:00')), 35);
  // Leap birth year keeps 29 Feb.
  assert.equal(dobFromAge(28, '2028-02-29'), '2000-02-29');
});

test('dobFromAge rejects out-of-range age / invalid reference', () => {
  assert.equal(dobFromAge(-1, '2026-12-09'), '');
  assert.equal(dobFromAge(100, '2026-12-09'), '');
  assert.equal(dobFromAge(35.5, '2026-12-09'), '');
  assert.equal(dobFromAge(35, ''), '');
  assert.equal(dobFromAge(35, '09/12/2026'), '');
});

test('DOB -> age -> DOB round trip keeps engine age stable', () => {
  // Customer born 17/05/1990, issue 09/12/2026: ANB = 37 (past half-year).
  const anb = ageNearestBirthday(new Date(1990, 4, 17), new Date(2026, 11, 9));
  assert.equal(anb, 37);
  // Typing that age back derives a DOB whose ANB is the same 37.
  const derived = dobFromAge(anb, '2026-12-09');
  assert.equal(ageNearestBirthday(new Date(`${derived}T00:00:00`), new Date('2026-12-09T00:00:00')), 37);
});
