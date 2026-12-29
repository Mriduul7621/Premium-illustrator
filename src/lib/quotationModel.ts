import type { CalculationInput, CalculationResult, PlanFrequency, ProjectionRow, SDPPResult } from '../data/types';
import { buildComboQuotation, comboMoney, type ComboQuotation } from './comboQuotation';

export type { ComboQuotation } from './comboQuotation';
import { SDPP_ILLUSTRATION_RATES } from '../services/sdpCalculator';
import {
  CI_MAJOR_BENEFIT_SHARE_AFTER_MINOR, CI_MAJOR_BENEFIT_SHARE_WITHOUT_MINOR, CI_MINOR_BENEFIT_SHARE,
  CI_MINIMUM_SUM_ASSURED, CLASSIC_CI_DISEASES, MAJOR_CI_DISEASES, MINOR_CI_DISEASES,
  ciCoverageAmount, isCiRiderEligible, type CiDisease, type CiRiderType,
} from '../data/ciDiseases';

export interface QuotationOptions {
  input: CalculationInput;
  selectedProduct?: CalculationResult;
  sdppData?: SDPPResult;
  isComboEnabled?: boolean;
  sdppComboData?: SDPPResult;
  comboSdppPlan?: string;
  comboSdppPaymentMethod?: string;
  comboSdppDeposit?: number;
  comboSdppCustomRate?: number;
  projectionData?: ProjectionRow[];
}
export interface QuoteTable {
  title: string;
  /** One-line "when do I get this?" subtitle, printed under the heading. */
  subtitle?: string;
  columns: string[];
  rows: string[][];
  note?: string;
}
/** One of the three benefit parts the preview and the report share. */
export interface QuoteBenefitPart {
  /** e.g. '1. Survival Benefits'. */
  title: string;
  /** One-line "when do I get this?" subtitle. */
  subtitle: string;
  /** [Benefit / detail, Amount / terms] rows. */
  rows: string[][];
  /** Small-print note under the part, e.g. the tax-rebate law citation. */
  note?: string;
}
export interface QuotePolicyBenefits {
  survival: QuoteBenefitPart;
  /** Only present when the policy carries illness or accident cover. */
  uncertainties?: QuoteBenefitPart;
  death: QuoteBenefitPart;
}
export interface QuoteCriticalIllness {
  type: 'classic' | 'standard';
  coverage: number;
}
/** SDPP one-page sheet detail (Mahadi 2026-12-30): the engine figures
 * the clean sample sheet prints (estimated-maturity hero range etc.). */
export interface QuoteSdppDetail {
  plan: string;
  age: number;
  lowerRate: number;
  higherRate: number;
  maturityLower: number;
  maturityHigher: number;
  sumAssured: string | number;
  deathBenefit: string | number;
  accidentalBenefit: number;
  ciCoverage: number;
  hospitalCoverage: number;
  taxRebate: number;
  customMaturity?: number;
  customRate?: number;
  annualPremium: number;
}
export interface QuotePolicy {
  title: string;
  mode: PlanFrequency;
  premium: number;
  totalPaid: number;
  /** Coverage highlighted in the hero: the sum assured for standard plans;
   * for SDPP the death benefit, else the sum assured, else the deposit-derived
   * cover (annual deposit x term) — the same fallback as the preview. */
  coverage: number;
  isSDPP: boolean;
  /** Benefits in the three parts the preview and the report share. */
  benefits: QuotePolicyBenefits;
  summary: QuoteTable[];
  schedules: QuoteTable[];
  criticalIllness?: QuoteCriticalIllness;
  /** SDPP only: one-page sheet detail. */
  sdpp?: QuoteSdppDetail;
}
export interface CiConditionEntry {
  index: number;
  /** Selectable Latin-script condition name. */
  english: string;
  /** Bengali condition name; rasterized with browser shaping in the report. */
  bengali: string;
}
export interface CiConditionGroup {
  heading: string;
  benefit: string;
  entries: CiConditionEntry[];
}
export interface CiRiderSchedule {
  rider: CiRiderType;
  riderName: string;
  intro: string;
  /** Rider coverage shown beside the disease list; undefined when the cover does not apply. */
  coverage?: number;
  coverageNote?: string;
  groups: CiConditionGroup[];
  note: string;
}
export interface QuotationModel {
  input: CalculationInput;
  policies: QuotePolicy[];
  /** Combo only: the preview-matching combo document (shared figures +
   * section order). When present the PDF renders this, not policies. */
  combo?: ComboQuotation;
  notes: string[];
  /** Present only when a Critical Illness rider is selected for the quoted policy. */
  ciSchedule?: CiRiderSchedule;
}

export const paymentsPerYear = (mode: PlanFrequency): number => ({ Monthly: 12, Quarterly: 4, 'Half-yearly': 2, Yearly: 1, Single: 1 })[mode];

/** Income Tax Act 2023 s.78 as amended by the Finance Act 2026 (from 1 July
 * 2026): the rebate is 10% of eligible investment, capped at BDT 7,50,000,
 * and the rebate actually allowed is the lowest of 3% of total income, 10%
 * of eligible investment and BDT 7,50,000. Life-insurance premium counts as
 * eligible investment up to 10% of the sum assured; SDPP deposits count in
 * full (the 10%-of-sum-assured cap is a life-premium rule). The app does not
 * know the customer's income or other investments, so the figure is this
 * policy's own contribution — an "up to" amount, never a promise. */
export const TAX_REBATE_CAP = 750000;
export const TAX_REBATE_RATE = 0.10;
export function taxRebateAmount(yearlyAmount: number, options: { isDeposit: boolean; sumAssured?: number }): number {
  const eligible = options.isDeposit ? yearlyAmount : Math.min(yearlyAmount, (options.sumAssured ?? 0) * 0.10);
  return Math.min(Math.round(eligible * TAX_REBATE_RATE), TAX_REBATE_CAP);
}
const TAX_REBATE_NOTE = 'As per Income Tax Act 2023 (Finance Act 2026). Actual rebate is the lowest of 3% of your total income, 10% of eligible investment and BDT 7,50,000.';
/** Lab-test discount at partner hospitals & diagnostic centres, included with
 * every policy (Mahadi, 2026-11-24). */
const HOSPITAL_LABEL = 'Lab test discount at partner hospitals & diagnostic centres';
const HOSPITAL_VALUE = 'Up to 40% off';
export function quoteMoney(value: number): string {
  return comboMoney(value);
}
const pairTable = (title: string, rows: string[][], note?: string): QuoteTable => ({ title, columns: ['Benefit / detail', 'Amount / terms'], rows, note });

function sdppPolicy(input: CalculationInput, data: SDPPResult, plan: string, mode: PlanFrequency): QuotePolicy {
  if (data.errors.length) throw new Error(data.errors.join('. '));
  const periods = paymentsPerYear(mode);
  const riderYears = Math.max(0, Math.min(input.term, 15, 60 - input.age));
  const rates = SDPP_ILLUSTRATION_RATES;
  const benefits = [
    ['Natural death benefit', typeof data.deathBenefit === 'number' ? `${quoteMoney(data.deathBenefit)} or account value, subject to policy terms` : data.deathBenefit],
    ['Additional accidental benefit', quoteMoney(data.accidentalBenefit)],
  ];
  if (data.ciCoverage > 0) benefits.push(['Critical illness coverage', quoteMoney(data.ciCoverage)]);
  if (data.hospitalCoverage > 0) benefits.push(['Hospital coverage (25 days / year)', quoteMoney(data.hospitalCoverage)]);
  const premiumRows = [['Basic deposit', quoteMoney(data.annualPremium / periods), quoteMoney(data.totalBasicPremiumPaid)]];
  if (data.ciModePremium > 0) premiumRows.push(['Critical illness', quoteMoney(data.ciModePremium), quoteMoney(data.ciMonthlyPremium * 12 * riderYears)]);
  if (data.hiModePremium > 0) premiumRows.push(['Hospital rider', quoteMoney(data.hiModePremium), quoteMoney(data.hiMonthlyPremium * 12 * riderYears)]);
  premiumRows.push(['Total', quoteMoney(data.totalModePremium), quoteMoney(data.totalPremiumPaid)]);
  const maturityRows = [
    [`At ${rates.lower}% crediting rate`, quoteMoney(data.maturity7)],
    [`At ${rates.higher}% crediting rate`, quoteMoney(data.maturity9)],
  ];
  if (data.customMaturity !== undefined && input.customInterestRate) maturityRows.push([`At ${input.customInterestRate}% custom rate`, quoteMoney(data.customMaturity)]);
  const schedules: QuoteTable[] = [];
  if (data.projection.length) schedules.push({
    title: `Year-by-year account projection | ${rates.projection}% assumed rate`,
    columns: ['Year', 'Cumulative basic\npremiums', 'Annual risk /\nadmin charges', 'Annual interest', 'Account value'],
    rows: data.projection.map(row => [String(row.year), quoteMoney(row.premiumPaid), quoteMoney(row.charges), quoteMoney(row.interest), quoteMoney(row.accountValue)]),
    note: 'Account value is not cash surrender value. Premium allocation charges are separate from the annual risk / administration charges shown. All projected values are non-guaranteed.',
  });
  if ((input.projectionMonth ?? 0) > 0) schedules.push(pairTable(`If payments stop / surrender at month ${input.projectionMonth}`, [
    ['Basic premiums paid to this month', quoteMoney(data.totalBasicPremiumPaidAtSurrender)],
    ['Rider premiums paid to this month', quoteMoney(data.totalRiderPremiumPaidAtSurrender)],
    [`Surrender value at ${rates.lower}% / ${rates.higher}%`, `${quoteMoney(data.surrenderValue7)} / ${quoteMoney(data.surrenderValue9)}`],
    [`Stop-payment maturity at ${rates.lower}% / ${rates.higher}%`, `${quoteMoney(data.stopPaymentMaturity7)} / ${quoteMoney(data.stopPaymentMaturity9)}`],
  ], 'Illustrative only. Stopping premiums may affect coverage; surrender charges and policy conditions apply.'));
  const coverage = typeof data.deathBenefit === 'number' ? data.deathBenefit
    : typeof data.sumAssured === 'number' ? data.sumAssured
    : (data.annualPremium || (input.targetPremium || 5000) * 12) * input.term;
  // Benefits in the three parts the preview shows, with the same figures as
  // the summary tables: maturity scenarios + rebate + hospital perk while
  // alive, CI / hospital / disability if illness or an accident strikes,
  // death cover (natural + accidental) for the nominee.
  const sdppRebate = taxRebateAmount(data.annualPremium, { isDeposit: true });
  const sdppSurvivalRows = maturityRows.map(row => [...row]);
  if (sdppRebate > 0) sdppSurvivalRows.push(['Tax rebate (10% of Tax year paid premium)', `Up to ${quoteMoney(sdppRebate)} / year`]);
  sdppSurvivalRows.push([HOSPITAL_LABEL, HOSPITAL_VALUE]);
  const sdppUncertaintyRows: string[][] = [];
  if (data.ciCoverage > 0) sdppUncertaintyRows.push(['Critical illness coverage', `Up to ${quoteMoney(data.ciCoverage)}`]);
  if (data.hospitalCoverage > 0) sdppUncertaintyRows.push(['Hospital coverage (25 days / year)', quoteMoney(data.hospitalCoverage)]);
  if (data.accidentalBenefit > 0) sdppUncertaintyRows.push(['Accidental permanent total disability (APTD)', quoteMoney(data.accidentalBenefit)]);
  const sdppDeathRows: string[][] = [[
    'Natural death benefit',
    typeof data.deathBenefit === 'number' ? `${quoteMoney(data.deathBenefit)} or account value, subject to policy terms` : data.deathBenefit,
  ]];
  sdppDeathRows.push(['Accidental death benefit', plan.toLowerCase().includes('prime')
    ? `${quoteMoney(data.accidentalBenefit)} + death benefit`
    : quoteMoney(data.accidentalBenefit + (typeof data.deathBenefit === 'number' ? data.deathBenefit : 0))]);
  return {
    sdpp: {
      plan, age: data.age,
      lowerRate: rates.lower, higherRate: rates.higher,
      maturityLower: data.maturity7, maturityHigher: data.maturity9,
      sumAssured: data.sumAssured, deathBenefit: data.deathBenefit,
      accidentalBenefit: data.accidentalBenefit,
      ciCoverage: data.ciCoverage, hospitalCoverage: data.hospitalCoverage,
      taxRebate: sdppRebate,
      customMaturity: data.customMaturity, customRate: input.customInterestRate,
      annualPremium: data.annualPremium,
    },
    title: `Shanta Depositor's Protection Plan - ${plan}`, mode,
    premium: data.totalModePremium, totalPaid: data.totalPremiumPaid,
    coverage, isSDPP: true,
    benefits: {
      survival: {
        title: '1. Survival Benefits', subtitle: 'What you receive while alive and healthy.',
        rows: sdppSurvivalRows,
        note: `These scenarios are not promised returns. Actual credited rates and maturity proceeds may be higher or lower.${sdppRebate > 0 ? ` ${TAX_REBATE_NOTE}` : ''}`,
      },
      ...(sdppUncertaintyRows.length ? {
        uncertainties: {
          title: '2. Uncertainties Coverage', subtitle: 'If illness or an accident strikes.',
          rows: sdppUncertaintyRows,
          note: 'Subject to policy definitions, limits and exclusions.',
        },
      } : {}),
      death: {
        title: '3. Death Coverage', subtitle: 'If the policyholder dies — paid to your nominee.',
        rows: sdppDeathRows,
        note: 'The accidental benefit is additional to the applicable death benefit. Benefits are subject to policy definitions, limits and exclusions.',
      },
    },
    summary: [
      { title: 'Premium breakdown', columns: ['Component', `${mode} payment`, 'Over policy term'], rows: premiumRows,
        note: `Basic premiums: ${input.term} years. CI / hospital rider premiums, where applicable: ${riderYears} years; rider premiums are not invested. Amounts are rounded to BDT; totals use unrounded values.` },
      pairTable('Protection at a glance', benefits, 'The accidental benefit is additional to the applicable death benefit. Benefits are subject to policy definitions, limits and exclusions.'),
      pairTable('Illustrated maturity | not guaranteed', maturityRows, 'These scenarios are not promised returns. Actual credited rates and maturity proceeds may be higher or lower.'),
    ], schedules,
  };
}

const conditionEntries = (list: CiDisease[]): CiConditionEntry[] =>
  list.map((disease, index) => ({ index: index + 1, english: disease.english, bengali: disease.bengali }));
const percent = (share: number): string => `${Math.round(share * 100)}%`;
const NO_COVERAGE = 'No coverage amount applies at the selected sum assured.';
const CI_LIST_NOTE = 'Condition names follow the rider wording used in the PremiumPulse app; they are not policy definitions. Any claim depends on the issued rider definitions, severity, waiting and survival periods, limits and exclusions, and on Shanta Life claim approval.';

/** Appendix data for the selected Critical Illness rider: the same shared lists the app dialog shows. */
function ciRiderSchedule(input: CalculationInput, rider: CiRiderType): CiRiderSchedule {
  const eligible = isCiRiderEligible(input.sumAssured);
  const coverage = eligible ? (input.ciCoverage || ciCoverageAmount(input.sumAssured)) : undefined;
  const coverageNote = eligible ? undefined
    : `The selected sum assured of ${quoteMoney(input.sumAssured)} is below the ${quoteMoney(CI_MINIMUM_SUM_ASSURED)} minimum for critical illness cover, so this quotation carries no rider coverage amount.`;
  if (rider === 'classic') {
    return {
      rider, riderName: 'Critical Illness Classic',
      intro: `Rider selected in this quotation: ${CLASSIC_CI_DISEASES.length} covered diseases.`,
      coverage, coverageNote,
      groups: [{
        heading: `Covered diseases (${CLASSIC_CI_DISEASES.length})`,
        benefit: coverage === undefined ? NO_COVERAGE : `CI coverage: ${quoteMoney(coverage)}`,
        entries: conditionEntries(CLASSIC_CI_DISEASES),
      }],
      note: CI_LIST_NOTE,
    };
  }
  return {
    rider, riderName: 'Critical Illness Standard',
    intro: `Rider selected in this quotation: ${MINOR_CI_DISEASES.length} minor and ${MAJOR_CI_DISEASES.length} major diseases.`,
    coverage, coverageNote,
    groups: [
      {
        heading: `Minor critical illness (${MINOR_CI_DISEASES.length})`,
        benefit: coverage === undefined ? NO_COVERAGE : `${percent(CI_MINOR_BENEFIT_SHARE)} of CI coverage: ${quoteMoney(coverage * CI_MINOR_BENEFIT_SHARE)}`,
        entries: conditionEntries(MINOR_CI_DISEASES),
      },
      {
        heading: `Major critical illness (${MAJOR_CI_DISEASES.length})`,
        benefit: coverage === undefined ? NO_COVERAGE
          : `If minor claimed: ${percent(CI_MAJOR_BENEFIT_SHARE_AFTER_MINOR)} - ${quoteMoney(coverage * CI_MAJOR_BENEFIT_SHARE_AFTER_MINOR)}. If minor not claimed: ${percent(CI_MAJOR_BENEFIT_SHARE_WITHOUT_MINOR)} - ${quoteMoney(coverage * CI_MAJOR_BENEFIT_SHARE_WITHOUT_MINOR)}.`,
        entries: conditionEntries(MAJOR_CI_DISEASES),
      },
    ],
    note: CI_LIST_NOTE,
  };
}

export function buildQuotationModel(options: QuotationOptions): QuotationModel {
  const { input, selectedProduct: product } = options;
  if (!product || !product.isApplicable) throw new Error('Please calculate an eligible plan before downloading a quotation.');
  if (!Number.isFinite(input.term) || input.term <= 0 || !paymentsPerYear(input.paymentMethod)) throw new Error('Please select a valid term and payment mode.');
  const isSDPP = product.productId === 'sdpp' || product.productId.startsWith('sdpp_');
  const policies: QuotePolicy[] = [];
  if (isSDPP) {
    if (!options.sdppData) throw new Error('SDPP calculation is missing. Please recalculate.');
    policies.push(sdppPolicy(input, options.sdppData, input.sdppPlan || 'Signature', input.paymentMethod));
  } else {
    if (input.hasCIClassic && input.hasCIStandard) throw new Error('Please select only one Critical Illness rider and recalculate.');
    const mode = input.paymentMethod;
    const count = mode === 'Single' ? 1 : paymentsPerYear(mode) * input.term;
    const noRiderPlan = product.productId === 'sspe' || product.productId.startsWith('scep_single_');
    const hasAccidental = input.hasAccidentalProtection && !noRiderPlan;
    const hasCi = (input.hasCIClassic || input.hasCIStandard) && !noRiderPlan;
    const premiumRows = [['Basic policy', quoteMoney(product.basePremium[mode])]];
    if (hasAccidental) premiumRows.push(['Accidental protection rider', quoteMoney(product.adbPremium?.[mode] ?? 0)]);
    if (input.hasCIClassic && !noRiderPlan) premiumRows.push(['Critical illness - Classic', quoteMoney(product.ciClassicPremium?.[mode] ?? 0)]);
    if (input.hasCIStandard && !noRiderPlan) premiumRows.push(['Critical illness - Standard', quoteMoney(product.ciStandardPremium?.[mode] ?? 0)]);
    premiumRows.push(['Total payable', quoteMoney(product.totalPremium[mode])]);
    // Natural death: SSPE pays its maturity benefit (its input amount is the
    // premium, not a sum assured); other plans pay the sum assured.
    const naturalDeathAmount = product.productId === 'sspe' ? (product.maturityValue ?? input.sumAssured) : input.sumAssured;
    const benefits = [['Natural death cover', quoteMoney(naturalDeathAmount)]];
    if (product.productId === 'sspe') benefits.push(['Accidental death cover (inbuilt, total)', quoteMoney(naturalDeathAmount + Math.min(naturalDeathAmount, 10000000))]);
    if (hasAccidental) benefits.push(
      // Accidental rider pays the rider SA (base SA capped at BDT 50 lakh) on
      // top of the base cover; medical reimbursement is 15% of the main
      // policy amount, capped at BDT 5,00,000 (Rider Brochure).
      ['Accidental death cover (total)', quoteMoney(input.sumAssured + Math.min(input.sumAssured, 5000000))],
      ['Accidental permanent total / partial disability', `${quoteMoney(Math.min(input.sumAssured, 5000000))} each, subject to limits`],
      ['Accidental medical reimbursement', `Up to ${quoteMoney(Math.min(input.sumAssured * 0.15, 500000))}`],
    );
    if (hasCi && input.sumAssured >= 200000) benefits.push(['Critical illness coverage', quoteMoney(input.ciCoverage || ciCoverageAmount(input.sumAssured))]);
    if (product.productId.startsWith('scep')) {
      const stipend = Number(product.productId.split('_').pop()) / 100;
      benefits.push(['Monthly education stipend on covered parental death', quoteMoney(input.sumAssured * stipend)], ['Waiver of premium', 'Subject to covered event and policy terms']);
    }
    let maturity = [['At maturity', quoteMoney(product.maturityValue ?? input.sumAssured)]];
    // Stage rows name both the policy year and its calendar year
    // (Mahadi 2026-12-30), e.g. "At year 5 (2031) — 25%". The calendar
    // year counts from the issue/purchase year, matching stagePayouts.
    const parsedIssueYear = Number((input.issueDate || input.purchaseDate || '').slice(0, 4));
    const issueYear = parsedIssueYear >= 1900 && parsedIssueYear <= 2200 ? parsedIssueYear : new Date().getFullYear();
    const stageLabel = (policyYear: number, percent: number) => `At year ${policyYear} (${issueYear + policyYear}) — ${percent}%`;
    if (product.productId === 's3pp') maturity = [
      [stageLabel(Math.round(input.term / 3), 25), quoteMoney(input.sumAssured * 0.25)],
      [stageLabel(Math.round(input.term * 2 / 3), 25), quoteMoney(input.sumAssured * 0.25)],
      [`At maturity, year ${input.term} (${issueYear + input.term}) — 50%`, quoteMoney(input.sumAssured * 0.5)],
    ];
    if (product.productId === 's4pp') maturity = [1, 2, 3].map(part => [stageLabel(Math.round(input.term * part / 4), 15), quoteMoney(input.sumAssured * 0.15)]).concat([[`At maturity, year ${input.term} (${issueYear + input.term}) — 55%`, quoteMoney(input.sumAssured * 0.55)]]);
    // Benefits in the three parts the preview shows, with the same figures as
    // the summary tables: maturity/stages + rebate + hospital perk while
    // alive, CI / accidental medical / disability if illness or an accident
    // strikes, death cover (natural + accidental + SCEP stipend/waiver) for
    // the nominee. Rider benefits sort into the part they belong to.
    const yearlyForRebate = mode === 'Single' ? product.totalPremium['Single'] : product.totalPremium['Yearly'];
    const rebate = taxRebateAmount(yearlyForRebate, { isDeposit: false, sumAssured: input.sumAssured });
    const survivalRows = maturity.map(row => [...row]);
    if (rebate > 0) survivalRows.push(['Tax rebate (10% of Tax year paid premium)', `Up to ${quoteMoney(rebate)} / year`]);
    survivalRows.push([HOSPITAL_LABEL, HOSPITAL_VALUE]);
    const uncertaintyRows: string[][] = [];
    const ciCover = hasCi && input.sumAssured >= 200000
      ? (input.ciCoverage || ciCoverageAmount(input.sumAssured)) : 0;
    if (ciCover > 0) uncertaintyRows.push([`Critical illness — ${input.hasCIClassic ? 'Classic' : 'Standard'}`, `Up to ${quoteMoney(ciCover)}`]);
    if (product.productId === 'sspe') uncertaintyRows.push(['Accidental death cover (inbuilt, total)', quoteMoney(naturalDeathAmount + Math.min(naturalDeathAmount, 10000000))]);
    if (hasAccidental) uncertaintyRows.push(
      ['Accidental medical reimbursement', `Up to ${quoteMoney(Math.min(input.sumAssured * 0.15, 500000))}`],
      ['Accidental permanent total disability (APTD)', quoteMoney(Math.min(input.sumAssured, 5000000))],
      ['Accidental permanent partial disability (APPD)', `Up to ${quoteMoney(Math.min(input.sumAssured, 5000000))}`],
    );
    const deathRows = [['Natural death cover', quoteMoney(naturalDeathAmount)]];
    if (product.productId === 'sspe') deathRows.push(['Accidental death cover (inbuilt, total)', quoteMoney(naturalDeathAmount + Math.min(naturalDeathAmount, 10000000))]);
    if (hasAccidental) deathRows.push(['Accidental death cover (total)', quoteMoney(input.sumAssured + Math.min(input.sumAssured, 5000000))]);
    if (product.productId.startsWith('scep')) {
      const stipend = Number(product.productId.split('_').pop()) / 100;
      deathRows.push(
        ['Monthly education stipend on covered parental death', `${quoteMoney(input.sumAssured * stipend)} / month`],
        ['Waiver of premium', 'Future premiums waived in full on covered parental death'],
      );
    }
    const benefitParts: QuotePolicyBenefits = {
      survival: {
        title: '1. Survival Benefits', subtitle: 'What you receive while alive and healthy.',
        rows: survivalRows,
        note: `Subject to survival, policy status and official policy terms. Staged payouts are not additional to the full sum assured.${rebate > 0 ? ` ${TAX_REBATE_NOTE}` : ''}`,
      },
      ...(uncertaintyRows.length ? {
        uncertainties: {
          title: '2. Uncertainties Coverage', subtitle: 'If illness or an accident strikes.',
          rows: uncertaintyRows,
          note: 'Subject to policy definitions, limits and exclusions.',
        },
      } : {}),
      death: {
        title: '3. Death Coverage', subtitle: 'If the policyholder dies — paid to your nominee.',
        rows: deathRows,
      },
    };
    const schedules: QuoteTable[] = [];
    if (options.projectionData?.length) schedules.push({
      title: 'Policy value schedule', columns: ['Year', 'Base premium', 'Natural death', 'Surrender value', 'Paid-up value', 'ETI cash back'],
      rows: options.projectionData.map(row => [String(row.year), quoteMoney(row.premium), quoteMoney(row.deathBenefit), quoteMoney(row.surrenderValue), quoteMoney(row.paidUpValue), row.etiDurationStr || '-']),
      note: 'Premium shown is cumulative base premium paid up to that year. Surrender values are net of the BDT 200 processing fee. ETI (Extended Term Insurance) has no processing fee - its cash back is what remains of the gross CSV table value after buying the full cover to the original maturity date. Values are indicative and subject to official verification.',
    });
    const summary: QuoteTable[] = [
      { title: 'Premium breakdown', columns: ['Component', `${mode} payment`], rows: premiumRows, note: 'Amounts are rounded to BDT; totals use unrounded values.' },
      pairTable('Protection at a glance', benefits),
      pairTable('Survival / maturity benefits', maturity, 'Subject to survival, policy status and official policy terms. Staged payouts are not additional to the full sum assured.'),
    ];
    if (mode !== 'Single') schedules.push({ title: 'Other payment frequencies', columns: ['Payment mode', 'Total premium per payment'], rows: (['Monthly', 'Quarterly', 'Half-yearly', 'Yearly'] as const).map(frequency => [frequency === mode ? `${frequency} (selected)` : frequency, quoteMoney(product.totalPremium[frequency])]), note: 'Each mode has its own pricing; annual payment is not necessarily the selected modal premium multiplied by payments per year.' });
    const ciType = noRiderPlan ? undefined : input.hasCIClassic ? 'classic' : input.hasCIStandard ? 'standard' : undefined;
    const ciPremium = ciType === 'classic' ? product.ciClassicPremium?.[mode] : ciType === 'standard' ? product.ciStandardPremium?.[mode] : 0;
    const criticalIllness: QuoteCriticalIllness | undefined = ciType && input.sumAssured >= 200000 && (ciPremium ?? 0) > 0
      ? { type: ciType, coverage: input.ciCoverage || ciCoverageAmount(input.sumAssured) }
      : undefined;
    policies.push({ criticalIllness, title: product.productName, mode, premium: product.totalPremium[mode], totalPaid: product.totalPremium[mode] * count, coverage: naturalDeathAmount, isSDPP: false, benefits: benefitParts, summary, schedules });
  }
  let combo: ComboQuotation | undefined;
  if (options.isComboEnabled && !isSDPP) {
    if (!options.sdppComboData) throw new Error('The combination calculation is missing. Please recalculate.');
    const mode = (options.comboSdppPaymentMethod || 'Monthly') as PlanFrequency;
    if (!['Monthly', 'Quarterly', 'Half-yearly', 'Yearly'].includes(mode)) throw new Error('Invalid combination payment mode.');
    if (options.sdppComboData.errors.length) throw new Error(options.sdppComboData.errors.join('. '));
    // Combo PDF matches the combo preview as-is: one accumulated document
    // from the shared combo lib, not two separate policy reports.
    combo = buildComboQuotation({
      input, selectedProduct: product, sdppComboData: options.sdppComboData,
      comboSdppPlan: options.comboSdppPlan, comboSdppPaymentMethod: options.comboSdppPaymentMethod,
      comboSdppDeposit: options.comboSdppDeposit,
    });
  }
  const model: QuotationModel = { input, policies, combo, notes: [
    'Unofficial sample illustration - not a contract, policy document or offer of insurance. Prepared by PremiumPulse for explanation and discussion only.',
    'Premiums and benefits are indicative calculations. Final premiums, eligibility, coverage, exclusions, waiting periods and rider expiry are determined by Shanta Life underwriting and the issued policy. Verify all figures with the insurer before purchase.',
    'Investment-based projections are non-guaranteed. Actual credited rates, charges and proceeds may differ. Early surrender or stopping premiums may reduce benefits and return less than premiums paid.',
    'Any tax rebate depends on income, qualifying investment limits and applicable Bangladesh / NBR rules. No tax saving is guaranteed by this quotation.',
    ...(combo ? ['This illustration contains two separate policies. Payment modes and rider durations may differ. The amounts shown for each policy are separate obligations; benefits are subject to each policy independently.'] : []),
    'Next step: review the benefits and exclusions with an authorized adviser and request an official insurer quotation before making a decision.',
  ] };
  // The appendix lists only the rider the customer actually selected, on its own final page.
  const ciRider: CiRiderType | undefined = !combo && !isSDPP && (input.hasCIClassic || input.hasCIStandard)
    ? (input.hasCIClassic ? 'classic' : 'standard') : undefined;
  if (ciRider) {
    model.ciSchedule = ciRiderSchedule(input, ciRider);
    model.notes.splice(model.notes.length - 1, 0, `The conditions covered by your selected ${model.ciSchedule.riderName} rider are listed in the appendix at the end of this report.`);
  }
  return model;
}
