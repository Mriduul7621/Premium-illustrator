import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const calculator = readFileSync(path.join(root, 'src/components/Calculator.tsx'), 'utf8');

// Mahadi 2026-12-30: the 3-step wizard became one screenshot-style input
// section, so there is no wizard step state or step-change scroll left.
test('wizard is replaced by the single input section', () => {
  assert.ok(!calculator.includes('wizardStep'), 'no wizard step state remains');
  assert.ok(calculator.includes('Single screenshot-style input section'), 'single input section present');
});

test('appState scroll behaviour is unchanged', () => {
  assert.ok(
    calculator.includes("window.scrollTo({ top: 0, behavior: 'smooth' })"),
    'inputs/results state change keeps its existing smooth scroll',
  );
  assert.ok(calculator.includes('}, [appState]);'), 'appState scroll effect remains');
});
