import { test } from 'node:test';
import assert from 'node:assert/strict';
import { inflateSync } from 'node:zlib';
import { createQuotationPdf } from '../src/lib/quotationPdf';
import { buildQuotationModel } from '../src/lib/quotationModel';
import { comboFixture, quotationFixture } from './fixtures';

const onePixelPng = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVR4nGNgAAIAAAUAAXpeqz8AAAAASUVORK5CYII=';
const stubBytes = Buffer.from(onePixelPng.split(',')[1], 'base64');
Object.assign(globalThis, {
  fetch: async () => ({ ok: true, arrayBuffer: async () => stubBytes.buffer.slice(stubBytes.byteOffset, stubBytes.byteOffset + stubBytes.byteLength) }),
  FontFace: class { async load() { /* stub */ } },
  document: { fonts: { add() { /* stub */ } }, createElement: () => ({ width: 0, height: 0, getContext: () => ({ scale() {}, font: '', fillStyle: '', textBaseline: '', fillText() {}, measureText: (v: string) => ({ width: v.length * 8 }) }), toDataURL: () => onePixelPng }) },
});

function pdfText(pdf: { output: (type: 'arraybuffer') => ArrayBuffer }): string {
  const bytes = Buffer.from(pdf.output('arraybuffer'));
  const latin = bytes.toString('latin1');
  const out: string[] = [];
  let cursor = 0;
  for (;;) {
    const a = latin.indexOf('stream\n', cursor); if (a < 0) break;
    const start = a + 7; const end = latin.indexOf('endstream', start); if (end < 0) break;
    cursor = end + 9;
    let content: string;
    try { content = inflateSync(bytes.subarray(start, end)).toString('latin1'); } catch { continue; }
    if (!content.includes(' Tj')) continue;
    for (const m of content.matchAll(/\((?:\\.|[^\\()])*\)/g)) out.push(m[0].slice(1, -1).replace(/\\([()\\])/g, '$1'));
  }
  return out.join(' ').replace(/\s+/g, ' ');
}

function pdfStreams(pdf: { output: (type: 'arraybuffer') => ArrayBuffer }): string {
  const bytes = Buffer.from(pdf.output('arraybuffer'));
  const latin = bytes.toString('latin1');
  const out: string[] = [];
  let cursor = 0;
  for (;;) {
    const a = latin.indexOf('stream\n', cursor); if (a < 0) break;
    const start = a + 7; const end = latin.indexOf('endstream', start); if (end < 0) break;
    cursor = end + 9;
    try { out.push(inflateSync(bytes.subarray(start, end)).toString('latin1')); } catch { /* non-text stream */ }
  }
  return out.join('\n');
}

test('standard illustration PDF: sample sheet sections in order, DRAFT watermark, figures unchanged', async () => {
  const options = quotationFixture('endowment');
  options.input = { ...options.input, name: 'Sample Proposer', age: 30, gender: 'Male', term: 15, sumAssured: 1000000 };
  const { calculatePremiums, calculateProjection } = await import('../src/services/calculator');
  options.selectedProduct = calculatePremiums(options.input).find(r => r.productId === 'endowment')!;
  options.projectionData = calculateProjection(options.input, 'endowment');
  const model = buildQuotationModel(options);
  const pdf = await createQuotationPdf(options, new Date('2026-12-29T00:00:00Z'));
  const text = pdfText(pdf);
  const order = ['Illustration', 'Proposer', 'YOU PAY', 'YOU ARE COVERED FOR', 'Premium Breakdown', '1. Survival Benefits', '3. Death Coverage', 'Other Payment Frequencies', 'Your Agent / RO'];
  let from = 0;
  for (const item of order) { const i = text.indexOf(item, from); assert.notEqual(i, -1, `missing/out of order: ${item}`); from = i + item.length; }
  const premium = model.policies[0].premium.toLocaleString('en-IN');
  assert.match(text, new RegExp(`Tk ${premium.replace(/,/g, ',')}`));
  assert.match(text, /DRAFT/);
  assert.match(pdfStreams(pdf), /104(?:\.0+)? Tf[\s\S]{0,240}\(DRAFT\)/);
  assert.match(text, /Tax rebate \(10% of Tax year paid premium\)/);
  assert.doesNotMatch(text, /yearly (deposit|premium)/);
  const raw = Buffer.from(pdf.output('arraybuffer')).toString('latin1');
  assert.doesNotMatch(raw, /\/Subtype \/Image/, 'no logo image embedded');
});

test('S3PP/S4PP survival rows mention the calendar year beside each policy year (preview model + PDF)', async () => {
  // Fixture issue date is in 2026, so policy year 5 falls in 2031.
  const cases = [
    { productId: 's3pp', term: 15, labels: ['At year 5 (2031) — 25%', 'At year 10 (2036) — 25%', 'At maturity, year 15 (2041) — 50%'] },
    { productId: 's4pp', term: 20, labels: ['At year 5 (2031) — 15%', 'At year 10 (2036) — 15%', 'At year 15 (2041) — 15%', 'At maturity, year 20 (2046) — 55%'] },
  ] as const;
  for (const { productId, term, labels } of cases) {
    const options = quotationFixture(productId, 'Monthly', term);
    const policy = buildQuotationModel(options).policies[0];
    assert.deepEqual(policy.benefits.survival.rows.slice(0, labels.length).map(row => row[0]), [...labels]);
    const summary = policy.summary.find(block => block.title === 'Survival / maturity benefits')!;
    assert.deepEqual(summary.rows.map(row => row[0]), [...labels]);
    const pdf = await createQuotationPdf(options, new Date('2026-12-29T00:00:00Z'));
    const text = pdfText(pdf);
    for (const label of labels) {
      const pattern = label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace('—', '.');
      assert.match(text, new RegExp(pattern), `${productId} PDF missing: ${label}`);
    }
  }
});

test('SDPP illustration PDF: clean sample sheet, one page, DRAFT, no surrender section', async () => {
  const options = quotationFixture('sdpp_signature');
  const pdf = await createQuotationPdf(options, new Date('2026-12-29T00:00:00Z'));
  const text = pdfText(pdf);
  assert.equal(pdf.getNumberOfPages(), 1);
  const order = ['Illustration', 'Proposer', 'Age / Gender', 'YOU PAY', 'ESTIMATED MATURITY', 'Premium Breakdown', '1. Survival Benefits', '3. Death Coverage', 'Your Agent / RO'];
  let from = 0;
  for (const item of order) { const i = text.indexOf(item, from); assert.notEqual(i, -1, `missing/out of order: ${item}`); from = i + item.length; }
  assert.match(text, /DRAFT/);
  assert.match(pdfStreams(pdf), /104(?:\.0+)? Tf[\s\S]{0,240}\(DRAFT\)/);
  assert.match(text, /Tax rebate \(10% of Tax year paid premium\)/);
  assert.doesNotMatch(text, /yearly (deposit|premium)/);
  assert.doesNotMatch(text, /PREPARED FOR|Protection at a glance|MONTHLY PAYMENT/);
  // Mahadi 2026-12-30: no Surrender / Stop Premium section in the SDPP
  // illustration, even though the fixture sets a projection month.
  assert.doesNotMatch(text, /Surrender & Stop Premium|Paid so far|Paid-up maturity|Surrender value|If payments stop/);
  const raw = Buffer.from(pdf.output('arraybuffer')).toString('latin1');
  assert.doesNotMatch(raw, /\/Subtype \/Image/, 'no logo image embedded');
});

test('combo illustration PDF: same accumulated sheet layout, DRAFT watermark every page, no logo', async () => {
  const options = comboFixture();
  const model = buildQuotationModel(options);
  assert.ok(model.combo);
  const pdf = await createQuotationPdf(options, new Date('2026-12-29T00:00:00Z'));
  const text = pdfText(pdf);
  const order = ['Illustration', 'UNOFFICIAL SAMPLE ILLUSTRATION', 'PROPOSAL QUOTATION STATEMENT',
    model.combo.title.toUpperCase(), 'CLIENT PROFILE DETAILS', 'POLICY PARAMETERS',
    'COMBINED PREMIUM / DEPOSIT', 'ACCUMULATED COMBO VALUATION', 'ACCUMULATED COMBO BENEFITS',
    'GOOD TO KNOW BEFORE YOU DECIDE', 'IMPORTANT DISCLAIMER & NOTES'];
  let from = 0;
  for (const item of order) { const i = text.indexOf(item, from); assert.notEqual(i, -1, `missing/out of order: ${item}`); from = i + item.length; }
  assert.equal((text.match(/DRAFT/g) ?? []).length, pdf.getNumberOfPages());
  assert.equal((pdfStreams(pdf).match(/104(?:\.0+)? Tf[\s\S]{0,240}\(DRAFT\)/g) ?? []).length, pdf.getNumberOfPages());
  const raw = Buffer.from(pdf.output('arraybuffer')).toString('latin1');
  assert.doesNotMatch(raw, /\/Subtype \/Image/);
});
