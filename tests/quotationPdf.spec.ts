import { test, expect, type Page } from '@playwright/test';
import { readFile, writeFile } from 'node:fs/promises';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { CLASSIC_CI_DISEASES, MAJOR_CI_DISEASES, MINOR_CI_DISEASES } from '../src/data/ciDiseases';

async function inspectPdf(bytes: Uint8Array) {
  // pdf.js takes ownership of (detaches) the buffer it is given, so inspect a copy
  // and let callers keep using their bytes afterwards.
  const document = await getDocument({ data: new Uint8Array(bytes), useSystemFonts: true }).promise;
  const pages: string[] = [];
  for (let number = 1; number <= document.numPages; number++) {
    const page = await document.getPage(number);
    const content = await page.getTextContent();
    const items = content.items.filter(item => 'str' in item);
    pages.push(items.map(item => item.str).join(' '));
    // Check content stays inside the A4 media box, including continued tables.
    for (const item of items) {
      if (!item.str.trim()) continue;
      // The diagonal DRAFT watermark (104pt, rotated) reports a text box
      // beyond the content bounds; it is clipped by the page itself.
      if (item.str.trim() === 'DRAFT') continue;
      expect(item.transform[4], item.str).toBeGreaterThanOrEqual(40);
      expect(item.transform[4] + item.width, item.str).toBeLessThanOrEqual(555);
      expect(item.transform[5], item.str).toBeGreaterThan(15);
      // Sample-sheet top line sits 10mm from the edge (813pt); A4 is 841.89pt tall.
      expect(item.transform[5], item.str).toBeLessThan(830);
    }
    expect(pages.at(-1)).toContain(`${number} / ${document.numPages}`);
    expect(pages.at(-1)!.match(/PERSONALIZED ILLUSTRATION|UNOFFICIAL SAMPLE ILLUSTRATION|DRAFT/g)?.length ?? 0).toBeGreaterThanOrEqual(1);
    expect(pages.at(-1)).toContain('Not a contract');
  }
  await document.destroy();
  return pages;
}

async function quotationBytes(page: Page, scenario: string) {
  return page.evaluate(async ([renderer, fixtures, scenario]) => {
    const { createQuotationPdf } = await import(renderer);
    const { quotationFixture, comboFixture } = await import(fixtures);
    const options = scenario === 'combo-classic' ? comboFixture() : quotationFixture('endowment');
    if (scenario === 'ci-classic' || scenario === 'combo-classic') options.input.hasCIClassic = true;
    if (scenario === 'ci-standard') options.input.hasCIStandard = true;
    if (scenario === 'ci-low-sum') { options.input.hasCIClassic = true; options.input.sumAssured = 150000; }
    const pdf = await createQuotationPdf(options, new Date('2026-10-15T16:00:00Z'));
    return Array.from(new Uint8Array(pdf.output('arraybuffer')));
  }, ['/src/lib/quotationPdf.ts', '/tests/fixtures.ts', scenario] as const);
}

test('CI Classic: the report ends with one appendix page listing only its 19 diseases', async ({ page }, testInfo) => {
  await page.goto('/');
  const pdf = new Uint8Array(await quotationBytes(page, 'ci-classic'));
  await writeFile(testInfo.outputPath('ci-classic.pdf'), pdf);
  const pages = await inspectPdf(pdf);
  // 3 core pages (sample sheet + year-by-year + Important information) + appendix.
  expect(pages).toHaveLength(4);
  const appendix = pages.at(-1)!;
  expect(appendix).toContain('Critical Illness Classic');
  expect(appendix).toContain('Covered diseases (19)');
  expect(appendix).toContain('BDT 7,20,000');
  expect(appendix).toContain('4 / 4');
  for (const disease of CLASSIC_CI_DISEASES) expect(appendix, disease.english).toContain(disease.english);
  const foreign = [...MINOR_CI_DISEASES, ...MAJOR_CI_DISEASES]
    .filter(disease => !CLASSIC_CI_DISEASES.some(shared => shared.english === disease.english));
  for (const disease of foreign) expect(appendix, disease.english).not.toContain(disease.english);
  expect(pages.slice(0, -1).join(' ')).not.toContain('Benign Brain Tumour');
  // The Bengali column ships as browser-shaped rasters, so the appendix is far
  // heavier than the text-only pages of a rider-less report.
  expect(appendix).toContain('BENGALI NAME');
  expect(pdf.length).toBeGreaterThan(100000);
  // Page 1 sample sheet carries the breakdown and the rider in the
  // Uncertainties part; page 3 holds the notes whole.
  expect(pages[0]).toContain('DRAFT');
  expect(pages[0]).toContain('2. Uncertainties Coverage');
  expect(pages[0]).toContain('Critical illness — Classic');
  expect(pages[0]).toContain('Up to Tk 7,20,000');
  expect(pages[0]).toContain('Premium Breakdown');
  expect(pages[0]).toContain('Critical illness - Classic');
  expect(pages[0]).toContain('Total payable');
  expect(pages[2]).toContain('Important information & next steps');
  expect(pages[1]).not.toContain('Important information & next steps');
});

test('CI Standard: minor and major diseases share the single appendix page, in separate sections', async ({ page }, testInfo) => {
  await page.goto('/');
  const pdf = new Uint8Array(await quotationBytes(page, 'ci-standard'));
  await writeFile(testInfo.outputPath('ci-standard.pdf'), pdf);
  const pages = await inspectPdf(pdf);
  // 3 core pages (sample sheet + year-by-year + Important information) + appendix.
  expect(pages).toHaveLength(4);
  const appendix = pages.at(-1)!;
  expect(appendix).toContain('Critical Illness Standard');
  expect(appendix).toContain('Minor critical illness (10)');
  expect(appendix).toContain('Major critical illness (15)');
  expect(appendix).toContain('30% of CI coverage: BDT 2,16,000');
  expect(appendix).toContain('If minor claimed: 70% - BDT 5,04,000');
  for (const disease of [...MINOR_CI_DISEASES, ...MAJOR_CI_DISEASES]) expect(appendix, disease.english).toContain(disease.english);
  for (const name of ['Benign Brain Tumour', 'Pulmonary Hypertension', 'Coma', 'Heart Attack']) expect(appendix, name).not.toContain(name);
  expect(appendix).toContain('BENGALI NAME');
  expect(pdf.length).toBeGreaterThan(150000);
});

test('without a selected CI rider the report keeps its original pages and no appendix', async ({ page }, testInfo) => {
  await page.goto('/');
  const pdf = new Uint8Array(await quotationBytes(page, 'ci-none'));
  await writeFile(testInfo.outputPath('ci-none.pdf'), pdf);
  const pages = await inspectPdf(pdf);
  // 3 core pages: sample sheet, year-by-year, Important information.
  expect(pages).toHaveLength(3);
  const content = pages.join(' ');
  expect(content).not.toContain('CRITICAL ILLNESS RIDER');
  expect(content).not.toContain('Covered diseases (19)');
  expect(content).not.toContain('Benign Brain Tumour');
  expect(content).not.toContain('Carcinoma in Situ');
});

test('3-page structure: page 1 sample sheet, page 2 year-by-year, page 3 notes whole', async ({ page }, testInfo) => {
  await page.goto('/');
  const pdf = new Uint8Array(await quotationBytes(page, 'ci-none'));
  await writeFile(testInfo.outputPath('structure.pdf'), pdf);
  const pages = await inspectPdf(pdf);
  expect(pages).toHaveLength(3);
  const [first, second, third] = pages;
  // Page 1: clean sample sheet (Mahadi 2026-12-30), DRAFT, no logo.
  expect(first).toContain('Illustration');
  expect(first).toContain('DRAFT');
  expect(first).toContain('Shanta Endowment Plan');
  expect(first).toContain('Mahadi Hasan');
  expect(first).toContain('YOU PAY');
  expect(first).toContain('Tk 10,216');
  expect(first).toContain('Total payable over 12 yrs: Tk 14,71,104');
  expect(first).toContain('YOU ARE COVERED FOR');
  expect(first).toContain('Tk 14,40,000');
  expect(first).toContain('Premium Breakdown');
  expect(first).toContain('Basic policy');
  expect(first).toContain('1. Survival Benefits');
  expect(first).toContain('3. Death Coverage');
  expect(first).toContain('Tax rebate (10% of Tax year paid premium)');
  expect(first).toContain('Up to Tk 11,569 / year');
  expect(first).toContain('Up to 40% off');
  expect(first).toContain('Other Payment Frequencies');
  expect(first).toContain('Your Agent / RO');
  expect(first).not.toContain('2. Uncertainties Coverage');
  // Page 2: year-by-year only.
  expect(second).toContain('Your policy, year by year');
  expect(second).toContain('Policy value schedule');
  expect(second).not.toContain('Important information & next steps');
  // Page 3: the whole notes section, never split across pages.
  expect(third).toContain('Important information & next steps');
  expect(third).toContain('Next step: review the benefits');
  expect(first).not.toContain('Important information & next steps');
});

test('below the rider minimum sum assured the appendix explains that no cover applies', async ({ page }) => {
  await page.goto('/');
  const pdf = new Uint8Array(await quotationBytes(page, 'ci-low-sum'));
  const pages = await inspectPdf(pdf);
  expect(pages).toHaveLength(4);
  const appendix = pages.at(-1)!;
  expect(appendix).toContain('Not applicable');
  expect(appendix).toContain('BDT 2,00,000');
  expect(appendix).toContain('Benign Brain Tumour');
});

test('combination quotation: PDF matches the combo preview, no appendix or extra pages', async ({ page }) => {
  await page.goto('/');
  const pdf = new Uint8Array(await quotationBytes(page, 'combo-classic'));
  const pages = await inspectPdf(pdf);
  const content = pages.join(' ');
  // Preview structure only: no separate policy pages, year-by-year,
  // premium-breakdown, notes or CI appendix pages.
  expect(content).not.toContain('POLICY 1 OF 2');
  expect(content).not.toContain('Your policy, year by year');
  expect(content).not.toContain('Premium breakdown');
  expect(content).not.toContain('Important information & next steps');
  expect(content).not.toContain('Covered diseases');
  expect(content).toContain('DRAFT');
  const order = [
    'Illustration', 'UNOFFICIAL SAMPLE ILLUSTRATION', 'PROPOSAL QUOTATION STATEMENT',
    'CLIENT PROFILE DETAILS', 'POLICY PARAMETERS', 'COMBINED PREMIUM / DEPOSIT',
    'ACCUMULATED COMBO VALUATION', 'ACCUMULATED COMBO BENEFITS',
    'ACCUMULATED MATURITY BENEFIT (SDPP 7% - 9% SCENARIO)',
    'TOTAL COMBINED LIFE COVERAGE (DEATH BENEFIT)',
    'COMBINED ACCIDENTAL COVERAGE (POLICY 1 & POLICY 2)',
    'TOTAL COMBINED CRITICAL ILLNESS COVERAGE',
    'ESTIMATED TOTAL TAX REBATE (10%)', 'PARTNER HOSPITAL LAB TEST DISCOUNT',
    'GOOD TO KNOW BEFORE YOU DECIDE', 'IMPORTANT DISCLAIMER & NOTES',
    'Generated via T&D Team PremiumPulse Engine',
  ];
  let at = -1;
  for (const heading of order) {
    const next = content.indexOf(heading, at + 1);
    expect(next, heading).toBeGreaterThan(at);
    at = next;
  }
});

test('combo quotation: Bengali client name shapes while report text stays searchable', async ({ page }, testInfo) => {
  await page.goto('/');
  await page.route('https://**/*', route => route.abort());
  const bytes = await page.evaluate(async () => {
    const renderer = '/src/lib/quotationPdf.ts', fixtures = '/tests/fixtures.ts';
    const { createQuotationPdf } = await import(renderer);
    const { comboFixture } = await import(fixtures);
    const options = comboFixture();
    options.input.name = 'মাহাদী হাসান';
    const pdf = await createQuotationPdf(options, new Date('2026-10-15T16:00:00Z'));
    return Array.from(new Uint8Array(pdf.output('arraybuffer')));
  });
  const pdf = new Uint8Array(bytes);
  await writeFile(testInfo.outputPath('combo-bengali.pdf'), pdf);
  const pages = await inspectPdf(pdf);
  expect(pages.join(' ')).toContain('COMBINED PREMIUM / DEPOSIT');
  expect(pages.join(' ')).toContain('ACCUMULATED COMBO BENEFITS');
});

for (const scenario of ['elite', 'prime', 'signature', 'long', 'combo', 'single', 'child', 'staged']) {
  test(`${scenario}: selectable, bounded A4 report with complete data and page numbering`, async ({ page }, testInfo) => {
    await page.goto('/');
    const bytes = await page.evaluate(async scenario => {
      const renderer = '/src/lib/quotationPdf.ts', fixtures = '/tests/fixtures.ts';
      const { createQuotationPdf } = await import(renderer);
      const { quotationFixture, comboFixture } = await import(fixtures);
      const options = scenario === 'combo' ? comboFixture()
        : scenario === 'long' ? quotationFixture('sdpp_elite', 'Monthly', 25)
        : scenario === 'single' ? quotationFixture('sspe', 'Single')
        : scenario === 'child' ? quotationFixture('scep_3')
        : scenario === 'staged' ? quotationFixture('s4pp')
        : quotationFixture(`sdpp_${scenario}`);
      const pdf = await createQuotationPdf(options, new Date('2026-10-15T16:00:00Z'));
      return Array.from(new Uint8Array(pdf.output('arraybuffer')));
    }, scenario);
    const pdf = new Uint8Array(bytes);
    await writeFile(testInfo.outputPath(`${scenario}.pdf`), pdf);
    const pages = await inspectPdf(pdf);
    const content = pages.join(' ');
    expect(content).toContain('Mahadi Hasan');
    if (!['combo', 'elite', 'prime', 'signature', 'long'].includes(scenario)) expect(content).toContain('Important information & next steps');
    if (['elite', 'prime', 'signature'].includes(scenario)) {
      // SDPP is exactly one clean sample-sheet page (Mahadi 2026-12-30).
      expect(pages).toHaveLength(1);
      expect(pages[0]).toContain('Illustration');
      expect(pages[0]).toContain('DRAFT');
      expect(pages[0]).toContain('YOU PAY');
      expect(pages[0]).toContain('ESTIMATED MATURITY');
      expect(pages[0]).toContain('Premium Breakdown');
      expect(pages[0]).toContain('Tax rebate (10% of Tax year paid premium)');
      expect(pages[0]).toContain('Up to Tk 12,000 / year');
      expect(pages[0]).not.toContain('Your policy, year by year');
      expect(pages[0]).not.toContain('Surrender');
      expect(content).toContain('7%');
      expect(content).toContain('9%');
    }
    if (scenario === 'combo') {
      // Preview-matching combo document only.
      expect(pages).toHaveLength(3);
      expect(content).not.toContain('Premium breakdown');
      expect(content).toContain('COMBINED PREMIUM / DEPOSIT');
      expect(content).toContain('ACCUMULATED COMBO BENEFITS');
    }
    if (scenario === 'long') {
      // Even a 25-year SDPP stays on the one sample-sheet page.
      expect(pages).toHaveLength(1);
      expect(pages[0]).toContain('ESTIMATED MATURITY');
    }
    if (['single', 'child', 'staged'].includes(scenario)) {
      expect(pages).toHaveLength(3);
    }
    if (scenario === 'elite') {
      expect(content).toContain('Tk 15,87,941');
      expect(content).toContain('Tk 19,17,219');
      expect(content).toContain('Tk 21,69,904');
    }
    if (scenario === 'combo') {
      expect(content).toContain('COMBO PACKAGE');
      expect(content).not.toContain('10% custom rate');
      expect(content).toContain('BDT 40,216'); // combined: 10,216 monthly + 30,000 quarterly deposit
      expect(content).toContain('BDT 34,50,538'); // accumulated maturity at 7% SDPP scenario
    }
  });
}

test('Bengali personal details render with a bundled font while report text stays searchable', async ({ page }, testInfo) => {
  await page.goto('/');
  await page.route('https://**/*', route => route.abort());
  const bytes = await page.evaluate(async () => {
    const renderer = '/src/lib/quotationPdf.ts', fixtures = '/tests/fixtures.ts';
    const { createQuotationPdf } = await import(renderer);
    const { quotationFixture } = await import(fixtures);
    const options = quotationFixture();
    options.input.name = 'মাহাদী হাসান';
    const pdf = await createQuotationPdf(options);
    return Array.from(new Uint8Array(pdf.output('arraybuffer')));
  });
  const pdf = new Uint8Array(bytes);
  await writeFile(testInfo.outputPath('bengali.pdf'), pdf);
  const pages = await inspectPdf(pdf);
  // Default fixture is SDPP Elite: exactly one sample-sheet page, and the
  // long Bengali name must not push it over.
  expect(pages).toHaveLength(1);
  expect(pages.join(' ')).toContain('1. Survival Benefits');
  expect(pages.join(' ')).toContain('3. Death Coverage');
});

for (const width of [390, 1280]) {
  test(`actual download button works at ${width}px, independent of preview zoom`, async ({ page }) => {
    await page.setViewportSize({ width, height: 850 });
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto('/tests/quotation.html');
    await expect(page.getByRole('button', { name: 'Download PDF', exact: true })).toBeVisible();
    await page.locator('[data-page="1"]').evaluate(element => { element.style.zoom = '0.3'; });
    const downloadPromise = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Download PDF', exact: true }).click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toMatch(/Quotation_.*\.pdf$/);
    const bytes = new Uint8Array(await readFile((await download.path())!));
    // Harness fixture is SDPP Elite: one sample-sheet page.
    expect(await inspectPdf(bytes)).toHaveLength(1);
    await expect(page.getByRole('button', { name: 'Download PDF', exact: true })).toBeEnabled();
    expect(errors).toEqual([]);
  });
}

test('illustration PDF has no logo dependency: a failed logo load cannot break the download', async ({ page }) => {
  await page.goto('/tests/quotation.html');
  await page.route('**/shanta-life-logo.png', route => route.fulfill({ status: 503, body: 'Unavailable' }));
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download PDF', exact: true }).click();
  await download;
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('full customer journey: calculate an endowment plan, download the report and retain editable inputs', async ({ page }) => {
  await page.goto('/');
  await calculateEndowment(page, 'Mahadi Hasan');
  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download PDF', exact: true }).click();
  const download = await downloadPromise;
  const content = (await inspectPdf(new Uint8Array(await readFile((await download.path())!)))).join(' ');
  expect(content).toContain('Shanta Endowment Plan');
  expect(content).toContain('Mahadi Hasan');
  expect(content).toContain('Tk 10,216');
  expect(content).toContain('Tk 14,71,104');
  await page.getByRole('button', { name: 'Back', exact: true }).click();
  await expect(page.getByPlaceholder('Enter customer name')).toHaveValue('Mahadi Hasan');
});

async function calculateEndowment(page: Page, name: string, options: { ciRider?: 'classic' | 'standard' } = {}) {
  // Single screenshot-style input section (Mahadi 2026-12-30): Name/Mobile/
  // Issue Date first, then DOB/Age, Plan, Term/Mode, SA/Gender, riders.
  // Calculate -> premium bar -> Illustration Preview -> results view.
  await page.getByRole('button', { name: 'Start Valuation' }).click();
  await expect(page.getByPlaceholder('Enter customer name')).toBeVisible();
  await page.getByPlaceholder('Enter customer name').fill(name);
  await page.getByLabel('Issue Date', { exact: true }).fill('15/10/2026');
  await page.getByLabel('Date of Birth', { exact: true }).fill('24/12/1979');
  await page.getByRole('button', { name: '-- Select Insurance Product --' }).click();
  await page.getByRole('button', { name: 'Shanta Endowment Plan', exact: true }).click();
  await page.getByRole('button', { name: 'Sum Assured', exact: true }).click();
  await page.getByLabel('Term in years').selectOption('12');
  await page.getByLabel('Payment Mode').selectOption('Monthly');
  await page.getByPlaceholder('Enter amount').fill('1440000');
  await page.getByLabel('Gender').selectOption('Female');
  if (options.ciRider) {
    await page.getByRole('checkbox', { name: options.ciRider === 'classic' ? /Critical Illness — Classic/ : /Critical Illness — Standard/ }).click();
  }
  await page.getByRole('button', { name: 'Calculate', exact: true }).click();
  await expect(page.getByText(/Shanta Endowment Plan — 12 Years/)).toBeVisible();
  await expect(page.getByRole('button', { name: /Illustration Preview/ })).toBeEnabled();
  await page.getByRole('button', { name: /Illustration Preview/ }).click();
  await expect(page.getByRole('button', { name: 'Download PDF', exact: true })).toBeVisible();
}

test('production app exports Bengali customer details offline and reloads from the updated app cache', async ({ page, context }) => {
  await page.route('https://**/*', route => route.abort());
  await page.goto('http://localhost:3001');
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller));
  expect(await page.evaluate(() => caches.keys())).toContain('premium-pulse-offline-v5');
  await calculateEndowment(page, 'মাহাদী হাসান');
  await context.setOffline(true);
  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download PDF', exact: true }).click();
  const download = await downloadPromise;
  const content = (await inspectPdf(new Uint8Array(await readFile((await download.path())!)))).join(' ');
  expect(content).toContain('Shanta Endowment Plan');
  expect(content).toContain('Tk 10,216');
  await expect(page.getByRole('alert')).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole('button', { name: 'Start Valuation' })).toBeVisible();
});

test('full journey with the CI rider selected: the downloaded report ends with the disease appendix', async ({ page }) => {
  await page.goto('/');
  await calculateEndowment(page, 'Mahadi Hasan', { ciRider: 'standard' });
  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download PDF', exact: true }).click();
  const download = await downloadPromise;
  const bytes = new Uint8Array(await readFile((await download.path())!));
  const pages = await inspectPdf(bytes);
  // 3 core pages + appendix.
  expect(pages).toHaveLength(4);
  const appendix = pages.at(-1)!;
  expect(appendix).toContain('Critical Illness Standard');
  expect(appendix).toContain('Carcinoma in Situ');
  expect(appendix).toContain('Fulminant Viral Hepatitis');
  expect(appendix).not.toContain('Benign Brain Tumour');
});

test('the in-app disease dialog reads the same shared lists as the report', async ({ page }) => {
  await page.goto('/');
  await calculateEndowment(page, 'Mahadi Hasan', { ciRider: 'classic' });
  await page.getByRole('button', { name: /View Diseases/ }).first().click();
  const dialog = page.getByRole('dialog', { name: 'Critical illness diseases' });
  await expect(dialog).toContainText('19 covered diseases');
  await expect(dialog).toContainText('Cancer (ক্যান্সার)');
  await expect(dialog).toContainText('Fulminant Viral Hepatitis (ফালমিনেন্ট ভাইরাল হেপাটাইটিস)');
  await page.getByRole('button', { name: 'Close disease list' }).click();
  await expect(dialog).toHaveCount(0);
});

for (const type of ['classic', 'standard', 'none'] as const) {
  test(`CI ${type}: a dedicated disease page contains only the selected rider list`, async ({ page }, testInfo) => {
    await page.goto('/');
    const bytes = await page.evaluate(async type => {
      const renderer = '/src/lib/quotationPdf.ts', fixtures = '/tests/fixtures.ts';
      const { createQuotationPdf } = await import(renderer);
      const { ciQuotationFixture } = await import(fixtures);
      const pdf = await createQuotationPdf(ciQuotationFixture(type));
      return Array.from(new Uint8Array(pdf.output('arraybuffer')));
    }, type);
    const pdf = new Uint8Array(bytes);
    await writeFile(testInfo.outputPath(`ci-${type}.pdf`), pdf);
    const pages = await inspectPdf(pdf);
    const appendix = pages.filter(content => content.includes('Covered disease list'));
    if (type === 'none') {
      expect(appendix).toHaveLength(0);
      expect(pages.join(' ')).not.toContain('Covered disease / condition');
      return;
    }
    expect(appendix).toHaveLength(1);
    expect(appendix[0]).toContain(`Critical Illness ${type === 'classic' ? 'Classic' : 'Standard'}`);
    expect(appendix[0]).toContain('CI coverage: BDT 7,20,000');
    expect(appendix[0]).not.toContain('Premium breakdown');
    expect(appendix[0]).not.toContain('Important information & next steps');
    const { CLASSIC_CI_DISEASES, MINOR_CI_DISEASES, MAJOR_CI_DISEASES } = await import('../src/data/criticalIllness');
    const diseases = type === 'classic' ? CLASSIC_CI_DISEASES : [...MINOR_CI_DISEASES, ...MAJOR_CI_DISEASES];
    for (const disease of diseases) expect(appendix[0]).toContain(disease.split(' (')[0]);
    if (type === 'classic') {
      expect(appendix[0]).not.toContain('Minor critical illness');
      expect(appendix[0]).not.toContain('Cerebral Shunt Insertion');
    } else {
      expect(appendix[0]).toContain('Minor critical illness | 10 conditions');
      expect(appendix[0]).toContain('Major critical illness | 15 conditions');
      expect(appendix[0]).toContain('BDT 2,16,000');
      expect(appendix[0]).toContain('BDT 5,04,000');
      expect(appendix[0]).not.toContain('Coma');
    }
  });
}
