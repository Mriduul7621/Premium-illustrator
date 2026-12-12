import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const calculator = readFileSync(path.join(root, 'src/components/Calculator.tsx'), 'utf8');

// Mahadi 2026-12-13: each wizard step (About you -> Your plan ->
// Extra cover) must open from the top of the page; the previous
// step's scroll position must not carry over.
test('wizard step change scrolls instantly to the top of the page', () => {
  assert.ok(
    calculator.includes("window.scrollTo({ top: 0, behavior: 'auto' })"),
    'step change must scroll to top instantly (auto, not smooth)',
  );
  assert.ok(
    calculator.includes('}, [wizardStep]);'),
    'scroll effect must run on wizardStep change (Next, Back, step-bar)',
  );
  assert.ok(
    calculator.includes('wizardStepMountedRef'),
    'first mount must be skipped so initial render is untouched',
  );
});

test('appState scroll behaviour is unchanged', () => {
  assert.ok(
    calculator.includes("window.scrollTo({ top: 0, behavior: 'smooth' })"),
    'inputs/results state change keeps its existing smooth scroll',
  );
  assert.ok(calculator.includes('}, [appState]);'), 'appState scroll effect remains');
});
