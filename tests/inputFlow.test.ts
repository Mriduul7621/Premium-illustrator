import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const calculator = readFileSync(path.join(root, 'src/components/Calculator.tsx'), 'utf8');

// Mahadi 2026-12-30: input section like the Agent Hub prototype
// proposal-create calculator; Calculate shows the premium, the
// Illustration button below it opens the existing results view.
test('Calculate snapshots inputs and premium card is gated on it', () => {
  assert.ok(calculator.includes('calculatedSignature'), 'calculate snapshot state exists');
  assert.ok(calculator.includes('const handleCalculate'), 'Calculate handler exists');
  assert.ok(
    calculator.includes('setCalculatedSignature(inputSignature)'),
    'Calculate snapshots the current inputs',
  );
  assert.ok(
    calculator.includes("wizardStep === 3 && calculatedSignature !== null"),
    'premium card shows only after Calculate on the final step',
  );
});

test('changing inputs after Calculate invalidates the premium', () => {
  assert.ok(
    calculator.includes('const isCalculated = calculatedSignature !== null && calculatedSignature === inputSignature'),
    'premium is current only while inputs match the snapshot',
  );
  assert.ok(
    calculator.includes('inputsChangedAfterCalculate'),
    'changed-input state is surfaced to the user',
  );
  assert.ok(
    calculator.includes('disabled={!isCalculated}'),
    'Illustration button is disabled while premium is stale',
  );
});

test('Illustration button opens the existing results view', () => {
  assert.ok(
    calculator.includes("setPreviewSection('quotation'); setAppState('results')"),
    'Illustration opens results on the Quotation tab as before',
  );
  assert.ok(
    calculator.includes("setAppState('inputs');setWizardStep(3)"),
    'results Back returns to the input step',
  );
});

test('premium is not shown live before Calculate', () => {
  assert.ok(
    !calculator.includes('View Calculation Result'),
    'old direct-to-results button is gone',
  );
  const barStart = calculator.indexOf('Bottom Action Bar');
  const cardStart = calculator.indexOf('Premium result card');
  assert.ok(barStart > -1 && cardStart > barStart, 'premium card sits below the action bar');
  assert.ok(
    !calculator.slice(barStart, cardStart).includes('formatCurrency(totalPayableAmount)'),
    'action bar no longer shows a live premium total',
  );
});
