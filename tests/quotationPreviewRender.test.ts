import { test } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToString } from 'react-dom/server';
import PlanQuotationModal from '../src/components/PlanQuotationModal';
import PremiumBreakdownModal from '../src/components/PremiumBreakdownModal';
import ModeComparisonModal from '../src/components/ModeComparisonModal';
import CriticalIllnessDialog from '../src/components/CriticalIllnessDialog';
import { calculatePremiums } from '../src/services/calculator';
import { formatCurrency } from '../src/lib/utils';
import { ciCoverageAmount, CI_MINOR_BENEFIT_SHARE, CI_MAJOR_BENEFIT_SHARE_AFTER_MINOR } from '../src/data/ciDiseases';
import { quotationFixture, comboFixture, ciQuotationFixture } from './fixtures';

/** Renders the quotation preview to static HTML with real engine data. */
const renderPreview = (options: any, extra: any = {}): string =>
  // React SSR inserts <!-- --> between text and expressions; strip them so
  // checks match the text a browser user actually sees.
  renderToString(React.createElement(PlanQuotationModal, { ...options, isOpen: true, embedded: true, showProjection: false, onClose: () => {}, onViewPremiumBreakdown: () => {}, onViewModeComparison: () => {}, ...extra })).replace(/<!-- -->/g, '');

/** Renders the premium breakdown dialog to static HTML. */
const renderBreakdown = (options: any, isOpen: boolean): string =>
  renderToString(React.createElement(PremiumBreakdownModal, { isOpen, onClose: () => {}, input: options.input, selectedProduct: options.selectedProduct })).replace(/<!-- -->/g, '');

/** Renders the mode comparison dialog to static HTML. */
const renderCompare = (options: any, isOpen: boolean): string =>
  renderToString(React.createElement(ModeComparisonModal, { isOpen, onClose: () => {}, input: options.input, selectedProduct: options.selectedProduct })).replace(/<!-- -->/g, '');

/** Renders the critical illness disease dialog to static HTML. */
const renderCiDialog = (options: any, view: 'classic' | 'standard' | null): string =>
  renderToString(React.createElement(CriticalIllnessDialog, { view, onClose: () => {}, input: options.input, onDownload: () => {} })).replace(/<!-- -->/g, '');


test('standard preview: hero and three-part benefits in order, with engine figures', () => {
  const options = quotationFixture('endowment', 'Monthly', 15);
  const html = renderPreview(options);
  const product = options.selectedProduct!;
  // Sample-sheet illustration first (Mahadi 2026-12-30), then the
  // detailed preview sections in their existing order.
  const sheetAt = html.indexOf('Illustration');
  const youPayAt = html.indexOf('You Pay');
  const coveredAt = html.indexOf('You Are Covered For');
  const breakdownAt = html.indexOf('Premium Breakdown');
  const heroAt = html.indexOf('1. Your Plan at a Glance');
  const benefitsAt = html.indexOf('1. Survival Benefits', heroAt);
  assert.ok(sheetAt > -1 && youPayAt > sheetAt && coveredAt > youPayAt && breakdownAt > coveredAt,
    'sample sheet reads Illustration, You Pay, You Are Covered For, Premium Breakdown');
  assert.ok(html.includes('DRAFT'), 'sample sheet carries the DRAFT watermark');
  assert.ok(!html.includes('shanta-life-logo'), 'no logo on the illustration preview');
  assert.ok(heroAt > breakdownAt && benefitsAt > heroAt, 'detailed sections follow the sheet: glance, benefits');
  assert.ok(html.includes(formatCurrency(product.totalPremium.Monthly)));
  assert.ok(html.includes(formatCurrency(product.totalPremium.Monthly * 180)));
  assert.ok(html.includes(formatCurrency(1440000)));
  assert.ok(html.includes('per payment'), 'premium carries the per-payment label');
  assert.ok(html.includes('Total payable over 15 years'));
  assert.ok(html.includes('Your coverage (sum assured)'));
  assert.ok(html.includes('the amount your family is protected for'));
  assert.ok(!html.includes('Your riders'), 'no rider section when no rider is selected');
  // Final design: Uncertainties only exists when a rider is selected.
  assert.ok(html.includes('1. Survival Benefits'));
  assert.ok(!html.includes('2. Uncertainties Coverage'), 'no uncertainties panel without riders');
  assert.ok(html.includes('3. Death Coverage'));
  assert.ok(html.includes('Tax rebate (10% of Tax year paid premium)'));
  assert.ok(html.includes(formatCurrency(8718)), 'rebate is 10% of the 87,178 yearly premium');
  assert.ok(html.includes('Income Tax Act 2023 (Finance Act 2026)'));
  assert.ok(html.includes('Lab test discount at partner hospitals'));
  assert.ok(html.includes('Up to 40%'));
  assert.ok(html.includes('View hospital list'));
  assert.ok(!html.includes('Premium Commitment &amp; Deposit Summary'), 'old premium table is replaced');
  assert.ok(!html.includes('Premium by Payment Frequency'), 'old frequency cards are replaced');
  const disclaimerAt = html.indexOf('Important Disclaimer');
  const footerAt = html.indexOf('Generated via T&amp;D Team');
  const downloadAt = html.indexOf('Download PDF');
  assert.ok(downloadAt > -1, 'PDF download button is kept');
  assert.ok(downloadAt > disclaimerAt && downloadAt > footerAt, 'Download PDF sits after the disclaimer and footer notice');
  assert.ok(html.indexOf('Share') > disclaimerAt, 'Share sits at the end too');
  assert.ok(html.includes('Unofficial sample illustration'), 'unofficial marking is kept');
  assert.ok(html.includes(product.productName), 'heading shows the product name');
  assert.ok(html.includes('15 Years'), 'heading shows the policy term');
  assert.ok(html.includes('Breakdown'), 'Breakdown button is present in the premium tile');
  assert.ok(html.includes('Compare →'), 'Compare button sits beside the Breakdown button');
  assert.ok(!html.includes('What your premium includes'), 'breakdown table is hidden by default');
  assert.ok(!html.includes('Compare Payment Modes'), 'mode comparison table is hidden by default');
});


test('standard preview: S3PP stage payouts table — years and amounts', () => {
  const options = quotationFixture('s3pp', 'Yearly', 15);
  const html = renderPreview(options);
  assert.ok(html.includes('Stage 1 (25%)'));
  assert.ok(html.includes('Stage 2 (25%)'));
  assert.ok(html.includes('At maturity (50%)'));
  assert.ok(html.includes('Year 5') && html.includes('2031'));
  assert.ok(html.includes('Year 10') && html.includes('2036'));
  assert.ok(html.includes('Year 15') && html.includes('2041'));
  assert.ok(html.includes(formatCurrency(360000)));
  assert.ok(html.includes(formatCurrency(720000)));
  assert.ok(html.includes('Total you will receive'));
  assert.ok(html.includes(formatCurrency(1440000)), 'stages add up to the full cover');
  assert.ok(html.includes('Stage payouts are part of the full sum assured'));
  assert.ok(html.indexOf('Stage 1 (25%)') < html.indexOf('Stage 2 (25%)'));
  assert.ok(html.indexOf('Stage 2 (25%)') < html.indexOf('At maturity (50%)'));
});


test('standard preview: S4PP stage payouts render all four stages', () => {
  const options = quotationFixture('s4pp', 'Yearly', 20);
  const html = renderPreview(options);
  assert.ok(html.includes('Stage 1 (15%)'));
  assert.ok(html.includes('Stage 2 (15%)'));
  assert.ok(html.includes('Stage 3 (15%)'));
  assert.ok(html.includes('At maturity (55%)'));
  assert.ok(html.includes('2031') && html.includes('2036') && html.includes('2041') && html.includes('2046'));
  assert.ok(html.includes(formatCurrency(216000)));
  assert.ok(html.includes(formatCurrency(792000)), 'final amount is 55% of SA');
  assert.ok(html.includes('Total you will receive'));
  assert.ok(html.indexOf('Stage 1 (15%)') < html.indexOf('At maturity (55%)'));
});

test('standard preview: Child Education stipend is highlighted and the death story shows all three parts', () => {
  const options = quotationFixture('scep_3', 'Monthly', 15);
  const html = renderPreview(options);
  assert.ok(html.includes('Monthly education stipend'));
  assert.ok(html.includes(formatCurrency(43200)));
  assert.ok(html.includes('border-[#F37021]'), 'stipend panel carries the orange highlight');
  assert.ok(html.includes('full sum assured again'));
  assert.ok(html.includes('Future premiums are waived'));
  assert.ok(html.includes('even after the stipend starts'));
  assert.ok(html.includes(options.selectedProduct!.productName), 'slim heading shows the child plan name');
});

test('standard preview: selected riders sort into Uncertainties and Death parts', () => {
  const options = ciQuotationFixture('classic');
  options.input.hasAccidentalProtection = true;
  options.selectedProduct = calculatePremiums(options.input).find(result => result.productId === 'endowment')!;
  const html = renderPreview(options);
  assert.ok(!html.includes('Your riders'), 'the old combined rider panel is gone');
  // Scope to the detailed preview below the sample sheet.
  const detailAt = html.indexOf('1. Your Plan at a Glance');
  const uncAt = html.indexOf('2. Uncertainties Coverage', detailAt);
  const deathAt = html.indexOf('3. Death Coverage', detailAt);
  assert.ok(uncAt > -1 && deathAt > uncAt, 'Uncertainties comes before Death');
  // Critical illness lives in Uncertainties.
  assert.ok(html.includes('Critical Illness — Classic rider'));
  const ciAt = html.indexOf('Critical Illness — Classic rider');
  assert.ok(ciAt > uncAt && ciAt < deathAt, 'CI rider sits in Uncertainties');
  assert.ok(html.includes(formatCurrency(720000)), 'CI coverage is 50% of SA');
  assert.ok(html.includes('full coverage amount'));
  // Accidental disability + medical live in Uncertainties; accidental death in Death.
  const amrAt = html.indexOf(formatCurrency(216000), detailAt);
  assert.ok(amrAt > uncAt && amrAt < deathAt, 'accidental medical reimbursement sits in Uncertainties');
  const adbAt = html.indexOf(formatCurrency(2880000), detailAt);
  assert.ok(adbAt > deathAt, 'accidental death cover total sits in Death');
  assert.ok(html.includes('Accidental Protection rider'));
});

test('standard preview: single-premium SSPE rebate is capped at 10% of the sum assured', () => {
  const html = renderPreview(quotationFixture('sspe', 'Single', 10));
  assert.ok(html.includes(formatCurrency(14400)), 'SSPE rebate is 10% of the 1,44,000 eligible premium (10% of SA cap)');
  assert.ok(html.includes('https://shantalife.com/support#hospitals'), 'hospital list link is present');
});


test('standard preview: single-premium plans show no Compare button, and SSPE death cover is the maturity benefit', () => {
  const options = quotationFixture('sspe', 'Single', 10);
  const html = renderPreview(options);
  const product = options.selectedProduct!;
  assert.ok(html.includes('1. Your Plan at a Glance'));
  assert.ok(html.includes('Your coverage (sum assured)'));
  assert.ok(!html.includes('Compare Payment Modes'), 'one mode only, so there is nothing to compare');
  assert.ok(!html.includes('Compare →'), 'no Compare button when there is only one mode');
  assert.ok(html.includes('Breakdown'), 'the Breakdown button still shows for single-premium plans');
  assert.ok(html.includes('1. Survival Benefits'), 'benefits still open with Survival');
  assert.ok(html.includes(formatCurrency(product.totalPremium.Single)));
  assert.ok(html.includes(formatCurrency(product.maturityValue!)), 'death/maturity benefit figure shows');
  assert.ok(html.includes('3. Death Coverage'));
  const detail = html.slice(html.indexOf('1. Your Plan at a Glance'));
  assert.ok(!detail.includes('2. Uncertainties Coverage'), 'no riders on single-payment plans, no uncertainties panel in the detailed preview');
});


test('standard preview: projection is a flowing section with the Liquidity columns', () => {
  const options = quotationFixture('endowment', 'Monthly', 15);
  const html = renderPreview(options, { showProjection: true });
  const benefitsAt = html.indexOf('1. Survival Benefits');
  const projectionAt = html.indexOf('Policy Value Projection Trajectory');
  assert.ok(benefitsAt > -1 && projectionAt > benefitsAt, 'projection follows the benefits section');
  for (const header of ['END OF YEAR', 'BASE PREMIUM', 'NATURAL DEATH', 'SURRENDER VALUE', 'PAID UP VALUE', 'ETI BENEFITS']) {
    assert.ok(html.includes(header), `projection table has the ${header} column`);
  }
  assert.equal((html.match(/<tr/g) || []).length, 16, 'full projection table renders all 15 years');
  assert.ok(html.includes('Good to know before you decide'));
  assert.ok(html.includes('Important Disclaimer &amp; Notes'));
});


test('standard preview: projection preview shows the full year-by-year table', () => {
  const options = quotationFixture('endowment', 'Monthly', 15);
  const html = renderPreview(options, { showProjection: true, projectionPreview: true });
  assert.ok(html.includes('Policy Value Projection Trajectory'));
  assert.equal((html.match(/<tr/g) || []).length, 16, 'header row + all 15 year rows render');
});


test('standard preview: Print, Share and Download PDF are the end buttons', () => {
  const options = quotationFixture('endowment', 'Monthly', 15);
  const html = renderPreview(options);
  const printAt = html.indexOf('Print');
  const shareAt = html.indexOf('Share');
  const downloadAt = html.indexOf('Download PDF');
  assert.ok(printAt > -1 && shareAt > printAt && downloadAt > shareAt, 'end bar reads Print, Share, Download PDF in order');
  assert.ok(html.includes('aria-label="Print quotation"'));
  assert.ok(html.includes('aria-label="Share illustration"') || html.includes('Share'));
});

test('SDPP preview is the standalone SDPP app view; combo keeps its layout with DRAFT', () => {
  const sdppHtml = renderPreview(quotationFixture('sdpp_elite', 'Monthly', 12));
  assert.ok(sdppHtml.includes('Estimated Maturity Value'), 'SDPP app maturity hero');
  assert.ok(sdppHtml.includes('Scenario (7% CIR)') && sdppHtml.includes('Scenario (9% CIR)'), '7%/9% scenarios');
  assert.ok(sdppHtml.includes('Total Premium Paid') && sdppHtml.includes('Benefit Summary'), 'SDPP app sections');
  assert.ok(sdppHtml.includes('Yearly Projection Table (7% - 9%)'), 'SDPP app projection');
  assert.ok(sdppHtml.includes('DRAFT'), 'SDPP view carries the DRAFT watermark');
  assert.ok(!sdppHtml.includes('shanta-life-logo'), 'no logo on the SDPP view');
  assert.ok(!sdppHtml.includes('1. Survival Benefits'), 'generic illustration view replaced');
  assert.ok(!sdppHtml.includes('Your Plan at a Glance'));
  assert.ok(sdppHtml.includes('Download PDF'), 'SDPP keeps the download button');
  assert.ok(sdppHtml.indexOf('Download PDF') > sdppHtml.indexOf('Benefit Summary'), 'buttons sit at the end for SDPP too');
  assert.ok(sdppHtml.includes('Share'), 'SDPP keeps the Share button');
  // Mahadi 2026-12-30 redesign order: You Pay (mode-wise) + Insurance
  // Coverage, Estimated Maturity, Total Premium Paid, Benefit Summary,
  // Payment Mode Comparison last; native colours, no blue hero.
  const order = ['You Pay (Monthly)', 'Insurance Coverage', 'Estimated Maturity Value', 'Total Premium Paid', 'Benefit Summary', 'Payment Mode Comparison'];
  const positions = order.map((label) => sdppHtml.indexOf(label));
  assert.ok(positions.every((p) => p > -1), 'SDPP redesign sections present');
  assert.ok(positions.every((p, i) => i === 0 || p > positions[i - 1]), 'SDPP redesign section order');
  assert.ok(!sdppHtml.includes('#034a91') && !sdppHtml.includes('#0359b3'), 'no blue hero — app-native colours');
  // Mahadi 2026-12-30 tweak: Total Premium Paid card less highlight —
  // muted cream-olive tint, not the solid olive fill.
  assert.ok(sdppHtml.includes('bg-[#f7f8ef]'), 'Total Premium Paid card is muted');
  assert.ok(!sdppHtml.includes('bg-[#9a8f1d] px-3.5 py-3 text-white'), 'no solid-olive Total Premium Paid card');
  assert.ok(sdppHtml.includes('Tax Rebate (10%)'), 'SDPP shows tax rebate');
  assert.ok(sdppHtml.includes('12,000'), 'SDPP rebate is 10% of the 1,20,000 yearly deposit');
  const comboHtml = renderPreview(comboFixture());
  assert.ok(comboHtml.includes('COMBINED PREMIUM / DEPOSIT'));
  assert.ok(!comboHtml.includes('Your Plan at a Glance'));
  assert.ok(comboHtml.includes('Illustration') && comboHtml.includes('Combo Package'), 'combo letterhead is the sample-sheet header');
  assert.ok(comboHtml.includes('DRAFT'), 'combo preview carries the DRAFT watermark');
  assert.ok(!comboHtml.includes('shanta-life-logo'), 'no logo on the combo preview');
  assert.ok(comboHtml.includes('Proposal Quotation Statement'), 'combo keeps the document banner');
  assert.ok(comboHtml.includes('Download PDF'), 'combo keeps the download button');
  assert.ok(comboHtml.indexOf('Download PDF') > comboHtml.indexOf('COMBINED PREMIUM / DEPOSIT'), 'buttons sit at the end for combo too');
  assert.ok(comboHtml.includes('Share'), 'combo keeps the Share button');
  assert.ok(comboHtml.includes('PARTNER HOSPITAL LAB TEST DISCOUNT'), 'combo shows the hospital perk too');
  assert.ok(comboHtml.includes('Income Tax Act 2023 (Finance Act 2026)'), 'combo rebate cites the law');
  assert.ok(comboHtml.includes(`Primary Rebate (${formatCurrency(11569)})`), 'combo primary rebate is 10% of the 1,15,690 yearly premium');
  assert.ok(comboHtml.includes(`SDPP Rebate (${formatCurrency(12000)})`), 'combo SDPP rebate is 10% of the 1,20,000 yearly deposit');
  assert.ok(comboHtml.includes(`Up to ${formatCurrency(23569)}`), 'combo total rebate adds both parts');
});

test('combo preview uses the sample-sheet colours; SDPP uses app-native colours', () => {
  const comboHtml = renderPreview(comboFixture());
  // Sample-sheet palette (Mahadi 2026-12-30): peach header, light-green
  // benefit blocks with orange left bar, deep-green banners, orange accent.
  for (const hex of ['bg-[#fdf1e7]', 'bg-[#eef3d8]', 'border-l-[#f37021]', 'bg-[#17453a]', 'bg-[#1e5546]', 'text-[#F37021]', 'bg-[#f7f2e9]']) {
    assert.ok(comboHtml.includes(hex), `combo preview carries ${hex}`);
  }
  const comboDoc = comboHtml.slice(comboHtml.indexOf('UNOFFICIAL SAMPLE ILLUSTRATION'), comboHtml.indexOf('Generated via'));
  assert.ok(!comboDoc.includes('bg-slate-900'), 'no navy banner left in the combo document');
  assert.ok(!comboDoc.includes('bg-slate-800'), 'no slate inner card left in the combo document');
  // SDPP preview (Mahadi 2026-12-30 redesign): app-native olive/orange/
  // cream/deep-green, compact — no blue hero.
  const sdppHtml = renderPreview(quotationFixture('sdpp_elite', 'Monthly', 12));
  for (const hex of ['bg-[#1e4634]', 'bg-[#f7f8ef]', 'text-[#f37021]', 'bg-[#fff6ee]']) {
    assert.ok(sdppHtml.includes(hex), `SDPP view carries native ${hex}`);
  }
  assert.ok(!sdppHtml.includes('#034a91') && !sdppHtml.includes('#022f5a'), 'no blue hero left');
});

test('premium breakdown and compare buttons only render when the parent provides the callbacks', () => {
  const options = quotationFixture('endowment', 'Monthly', 15);
  const html = renderToString(React.createElement(PlanQuotationModal, { ...options, isOpen: true, embedded: true, showProjection: false, onClose: () => {} })).replace(/<!-- -->/g, '');
  assert.ok(!html.includes('Breakdown →'), 'no Breakdown button without the callback, mirroring View Diseases');
  assert.ok(!html.includes('Compare →'), 'no Compare button without the callback');
});

test('premium breakdown dialog: hidden when closed, table with engine figures when open', () => {
  const options = quotationFixture('endowment', 'Monthly', 15);
  assert.equal(renderBreakdown(options, false), '', 'closed dialog renders nothing');
  const html = renderBreakdown(options, true);
  const product = options.selectedProduct!;
  assert.ok(html.includes('Premium Breakdown'));
  assert.ok(html.includes('What your premium includes'));
  assert.ok(html.includes('Basic policy'));
  assert.ok(html.includes(formatCurrency(product.basePremium.Monthly)));
  assert.ok(html.includes(formatCurrency(product.basePremium.Monthly * 180)));
  assert.ok(html.includes('Total payable'));
  assert.ok(html.includes(formatCurrency(product.totalPremium.Monthly * 180)));
  assert.ok(html.includes('Close premium breakdown'), 'dialog has a close button');
  assert.ok(html.includes('role="dialog"'), 'dialog uses the same dialog pattern as View Diseases');
});

test('premium breakdown dialog: rider rows appear only for selected riders', () => {
  const options = ciQuotationFixture('classic');
  options.input.hasAccidentalProtection = true;
  options.selectedProduct = calculatePremiums(options.input).find(result => result.productId === 'endowment')!;
  const html = renderBreakdown(options, true);
  assert.ok(html.includes('Accidental Protection rider'));
  assert.ok(html.includes('Critical Illness — Classic rider'));
  assert.ok(!html.includes('Critical Illness — Standard rider'));
});

test('mode comparison dialog: hidden when closed, table with engine figures and Selected marker when open', () => {
  const options = quotationFixture('endowment', 'Monthly', 15);
  assert.equal(renderCompare(options, false), '', 'closed dialog renders nothing');
  const html = renderCompare(options, true);
  const product = options.selectedProduct!;
  assert.ok(html.includes('Compare Payment Modes'));
  assert.ok(html.includes('Monthly'));
  assert.ok(html.includes('Quarterly'));
  assert.ok(html.includes('Half-yearly'));
  assert.ok(html.includes('Yearly'));
  assert.ok(!html.includes('Single'), 'Single is not offered on regular plans');
  assert.ok(html.includes('Selected'), 'the selected mode is marked');
  assert.ok(html.includes(formatCurrency(product.totalPremium.Monthly)));
  assert.ok(html.includes(formatCurrency(product.totalPremium.Monthly * 180)));
  assert.ok(html.includes(formatCurrency(product.maturityValue!)));
  assert.ok(html.includes('Close mode comparison'), 'dialog has a close button');
  assert.ok(html.includes('role="dialog"'), 'dialog uses the same dialog pattern as the breakdown dialog');
});

test('critical illness dialog: hidden when closed, restyled disease table with the same data when open', () => {
  const options = ciQuotationFixture('classic');
  assert.equal(renderCiDialog(options, null), '', 'closed dialog renders nothing');
  const html = renderCiDialog(options, 'classic');
  const coverage = ciCoverageAmount(options.input.sumAssured);
  assert.ok(html.includes('Critical Illness Classic'));
  assert.ok(html.includes(formatCurrency(coverage)), 'coverage amount is unchanged');
  assert.ok(html.includes('Cancer (ক্যান্সার)'), 'disease names are unchanged');
  assert.ok(html.includes('Covered disease'), 'diseases render in the breakdown-style table');
  assert.ok(!html.includes('<ol'), 'the plain numbered list is replaced by the table');
  assert.ok(html.includes('Download disease list'), 'the Download button is kept');
  assert.ok(html.includes('Close disease list'), 'dialog has a close button');
  assert.ok(html.includes('role="dialog"'), 'dialog pattern is unchanged');
  assert.ok(html.includes('ci-disease-content'), 'the download target id is kept');
});

test('critical illness dialog: Standard shows minor and major sections with the same benefit split', () => {
  const options = ciQuotationFixture('standard');
  const html = renderCiDialog(options, 'standard');
  const coverage = ciCoverageAmount(options.input.sumAssured);
  assert.ok(html.includes('Critical Illness Standard'));
  assert.ok(html.includes('Minor Critical Illness'));
  assert.ok(html.includes('Major Critical Illness'));
  assert.ok(html.includes('Cerebral Shunt Insertion (সেরিব্রাল শান্ট ইনসার্শন)'), 'minor disease names are unchanged');
  assert.ok(html.includes('Kidney Failure (কিডনি ফেইলর)'), 'major disease names are unchanged');
  assert.ok(html.includes(formatCurrency(coverage * CI_MINOR_BENEFIT_SHARE)), 'minor benefit is 30% of coverage');
  assert.ok(html.includes(formatCurrency(coverage * CI_MAJOR_BENEFIT_SHARE_AFTER_MINOR)), 'major benefit after a minor claim is 70% of coverage');
  assert.ok(!html.includes('<ol'), 'the plain numbered lists are replaced by tables');
});
