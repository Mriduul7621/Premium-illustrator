import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const calculator = readFileSync(path.join(root, 'src/components/Calculator.tsx'), 'utf8');
const inputs = calculator.slice(
  calculator.indexOf('const renderInputs'),
  calculator.indexOf('const renderCompareMode'),
);

// Mahadi 2026-12-30: single screenshot-style input section — Customer
// Name, Mobile, Issue Date first, then prototype fills per plan.
// Calculate shows the premium bar; Illustration Preview below it opens
// the existing results view (term plan: its own preview).
test('input order: name, mobile, issue date, then DOB/Age and plan', () => {
  const fills = inputs.slice(inputs.indexOf('Screenshot-style fills'));
  const order = ['Customer Name', 'Mobile Number', 'Issue Date', 'Date Of Birth', 'Age', 'Insurance Plan'];
  const positions = order.map(label => fills.indexOf(label));
  positions.forEach((pos, i) => assert.ok(pos > -1, `${order[i]} present`));
  assert.deepEqual([...positions].sort((a, b) => a - b), positions, 'labels in Mahadi order');
});

test('screenshot fills per plan are present', () => {
  for (const label of [
    'Term (Years) *', 'Payment Mode *', 'Sum Assured (Tk) *', 'Gender *',
    'Child Date Of Birth *', 'Child Age', 'Choose Supplementaries / Riders',
    'Shanta Accidental Coverage', 'Select Option *', 'Policy Term *',
  ]) {
    assert.ok(inputs.includes(label), `${label} present`);
  }
  assert.ok(calculator.includes("name: 'Shanta Assurance (Term Policy)'"), 'term plan in plan list');
  assert.ok(!inputs.includes('Configuration steps'), 'wizard step bar is gone');
});

test('Calculate snapshots inputs and premium bar is gated on it', () => {
  assert.ok(calculator.includes('calculatedSignature'), 'calculate snapshot state exists');
  assert.ok(inputs.includes('const handleCalculate'), 'Calculate handler exists');
  assert.ok(
    inputs.includes('setCalculatedSignature(inputSignature)'),
    'Calculate snapshots the current inputs',
  );
  assert.ok(
    inputs.includes('calculatedSignature !== null && ('),
    'premium bar shows only after Calculate',
  );
  assert.ok(inputs.includes('Total Payable Amount'), 'term premium bar label');
  assert.ok(inputs.includes('Illustration Preview'), 'Illustration Preview button below premium');
});

test('changing inputs after Calculate invalidates the premium', () => {
  assert.ok(
    inputs.includes('const isCalculated = calculatedSignature !== null && calculatedSignature === inputSignature'),
    'premium is current only while inputs match the snapshot',
  );
  assert.ok(inputs.includes('inputsChangedAfterCalculate'), 'changed-input state is surfaced');
  assert.ok(inputs.includes('disabled={!isCalculated}'), 'Illustration Preview disabled while stale');
  assert.ok(
    inputs.includes('termOption, termPolicyTerm'),
    'term selection is part of the snapshot signature',
  );
});

test('Illustration Preview opens existing results; term opens its preview', () => {
  assert.ok(
    inputs.includes("setPreviewSection('quotation'); setAppState('results')"),
    'existing plans open results on the Quotation tab as before',
  );
  assert.ok(inputs.includes('if (isTerm) setShowTermPreview(true);'), 'term plan opens term preview');
  assert.ok(calculator.includes('TermAssurancePreview'), 'term preview component wired');
  assert.ok(
    calculator.includes("onClick={() => setAppState('inputs')}"),
    'results Back returns to the input section',
  );
});

test('premium is not shown live before Calculate', () => {
  assert.ok(!calculator.includes('View Calculation Result'), 'old direct-to-results button is gone');
  const calcStart = inputs.indexOf('Calculate -> premium bar');
  assert.ok(calcStart > -1, 'calculate section present');
  const beforeCalc = inputs.slice(0, calcStart);
  assert.ok(
    !beforeCalc.includes('tk(totalPayableAmount)'),
    'no live premium total above the Calculate button',
  );
});

test('no auto preview/information on input screen; details only via Illustration Preview', () => {
  const beforeCalc = inputs.slice(0, inputs.indexOf('Calculate -> premium bar'));
  for (const label of ['Health Assurance Premium', 'AcciShield Premium', 'Telemedicine Fee', 'Extra premium (CI + hospital)', 'SDPP total payable']) {
    assert.ok(!beforeCalc.includes(label), `${label} not auto-shown on input screen`);
  }
  assert.ok(!beforeCalc.includes('rider.amount'), 'rider amounts not auto-shown');
  assert.ok(inputs.includes('disabled={!isCalculated}'), 'stale Illustration Preview disabled');
});
