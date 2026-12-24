import type { CalculationInput, CalculationResult, PlanFrequency, SDPPResult } from '../data/types';
import { comboExtraPremium, comboPayableOverTerm, comboPayablePerPayment } from './comboPremium';
import { accidentalRiderBenefits } from './quotationPreview';
import { ciCoverageAmount, isCiRiderEligible } from '../data/ciDiseases';
import { formatDateDMY } from './dateFormat';

/**
 * Combo quotation (Policy 1 + SDPP Policy 2): the ONE source of figures and
 * section order for both the on-screen preview (PlanQuotationModal) and the
 * downloaded PDF (quotationPdf via quotationModel). The PDF renders exactly
 * the preview's structure — letterhead, title banner, client/policy grids,
 * combined premium banner, accumulated valuation, accumulated benefits,
 * good-to-know, disclaimer, generated footer — with no year-by-year,
 * separate-policy, premium-breakdown, notes or CI-appendix pages.
 *
 * Figure rules (engine fields win over preview formulas where they exist):
 * - Policy 2 total paid includes the Elite extra premium (CI + hospital
 *   riders, rider term only) via comboPayableOverTerm / engine
 *   totalPremiumPaid; the bare deposit total is kept separately.
 * - SDPP maturity is shown as the 7%-9% scenario range (maturity7 to
 *   maturity9, Mahadi 2026-12-24): the accumulated total is the range
 *   Policy 1 + SDPP at 7% to Policy 1 + SDPP at 9%. Scenarios are never
 *   averaged into a single figure.
 * - SDPP accidental benefit / APTD come from the engine accidentalBenefit
 *   (2x SA capped at BDT 1 crore); accidental death = death cover + that
 *   benefit (Prime: that benefit + paid basic premium / account value).
 *   The old preview 3x SA / 2x SA formulas agree only below the cap.
 * - Policy 1 accidental rider uses the capped rider rules
 *   (accidentalRiderBenefits: rider SA capped at BDT 50 lakh, medical
 *   reimbursement 15% capped at BDT 5 lakh), not uncapped 2x/1x/15%.
 * - Policy 1 CI uses ciCoverageAmount (50% of SA capped at BDT 15 lakh)
 *   and only when the rider is selected and eligible (SA >= BDT 2 lakh),
 *   matching the standard preview and the PDF model.
 * - SDPP Elite CI uses the engine ciCoverage (50% of SA capped at
 *   BDT 30 lakh); Signature/Prime have none.
 * - Child education stipend uses the plan's own percentage
 *   (scep_1/2/3), never a hardcoded 2%.
 * - Tax rebate: 10% of eligible investment capped at BDT 7,50,000
 *   (Income Tax Act 2023 s.78, Finance Act 2026); life premium counts up
 *   to 10% of sum assured, SDPP deposits count in full. Same rule as
 *   quotationModel.taxRebateAmount (kept in sync by tests).
 * - Prime SDPP has no guaranteed sum assured/death benefit (engine returns
 *   a text promise), so its numeric life cover in the combined total is 0,
 *   exactly as the preview has always shown.
 */

export function comboMoney(value: number): string {
  if (!Number.isFinite(value)) throw new Error('A quotation amount is invalid. Please recalculate the plan.');
  return `BDT ${new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 }).format(value)}`;
}

/** Scenario range, e.g. "BDT 10,16,988 - 10,45,123" (7% total to 9% total). */
export function comboMoneyRange(low: number, high: number): string {
  return `${comboMoney(low)} - ${new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 }).format(high)}`;
}

export interface ComboQuotationOptions {
  input: CalculationInput;
  selectedProduct?: CalculationResult;
  sdppComboData?: SDPPResult;
  comboSdppPlan?: string;
  comboSdppPaymentMethod?: string;
  comboSdppDeposit?: number;
}

export interface ComboFigures {
  primaryName: string;
  sdppPlan: string;
  term: number;
  primaryMode: PlanFrequency;
  sdppMode: string;
  multiplier: number;
  isPrime: boolean;
  isElite: boolean;
  isChildPlan: boolean;
  childPercentage: number;
  childStipendMonthly: number;
  primaryPerPayment: number;
  primaryPaid: number;
  primaryMaturity: number;
  sdppDeposit: number;
  sdppExtraPerPayment: number;
  sdppPayablePerPayment: number;
  combinedPerPayment: number;
  sdppDepositTotal: number;
  sdppTotalPaid: number;
  sdppTotalPaidLabel: string;
  combinedTotalPaid: number;
  sdppMaturity7: number;
  sdppMaturity9: number;
  /** Accumulated total at the SDPP 7% scenario (range low end). */
  accumulatedMaturity: number;
  /** Accumulated total at the SDPP 9% scenario (range high end). */
  accumulatedMaturity9: number;
  maturityBenefitTitle: string;
  sdppSa: number;
  sdppDeathBenefit: number;
  policy1LifeCover: number;
  policy2LifeCover: number;
  totalCombinedLifeCoverage: number;
  hasAccidentalRider: boolean;
  policy1AccidentalCover: number;
  policy1DisabilityEach: number;
  policy1MedicalReimbursement: number;
  sdppAccidentalBenefit: number;
  sdppAccidentalDeathCover: number;
  sdppAccidentalDeathNote: string;
  sdppAptdCover: number;
  totalCombinedAccidentalCover: number;
  hasPrimaryCI: boolean;
  primaryCi: number;
  sdppCi: number;
  totalCombinedCI: number;
  primaryTaxRebate: number;
  sdppTaxRebate: number;
  totalTaxRebate: number;
  accidentalDeathLabel: string;
  disabilityLabel: string;
  medicalLabel: string;
  sdppAptdNote: string;
}

const paymentsPerYear = (mode: string): number =>
  ({ Monthly: 12, Quarterly: 4, 'Half-yearly': 2, Yearly: 1, Single: 1 } as Record<string, number>)[mode] ?? 12;

const rebate = (eligible: number): number => Math.min(Math.round(eligible * 0.10), 750000);

export function computeComboFigures(options: ComboQuotationOptions): ComboFigures {
  const { input, selectedProduct, sdppComboData } = options;
  const sdppPlan = options.comboSdppPlan || 'Elite';
  const sdppMode = options.comboSdppPaymentMethod || 'Monthly';
  const deposit = options.comboSdppDeposit || 0;
  const multiplier = paymentsPerYear(sdppMode);
  const term = input.term;

  const primaryPerPayment = selectedProduct?.totalPremium?.[input.paymentMethod] || 0;
  const primaryPaid = primaryPerPayment * (input.paymentMethod === 'Single' ? 1 : paymentsPerYear(input.paymentMethod) * term);
  const primaryMaturity = selectedProduct?.maturityValue || input.sumAssured;

  const sdppExtraPerPayment = comboExtraPremium(sdppComboData);
  const sdppPayablePerPayment = comboPayablePerPayment(sdppComboData, deposit);
  const sdppDepositTotal = deposit * multiplier * term;
  const sdppTotalPaid = comboPayableOverTerm(sdppComboData, deposit, multiplier, term);
  const sdppMaturity7 = sdppComboData ? Math.round(sdppComboData.maturity7) : 0;
  const sdppMaturity9 = sdppComboData ? Math.round(sdppComboData.maturity9) : 0;

  const isPrime = sdppPlan.toLowerCase().includes('prime');
  const isElite = sdppPlan.toLowerCase().includes('elite');
  const sdppSa = typeof sdppComboData?.sumAssured === 'number' && sdppComboData.sumAssured > 0
    ? sdppComboData.sumAssured : sdppDepositTotal;
  const sdppDeathBenefit = typeof sdppComboData?.deathBenefit === 'number' ? sdppComboData.deathBenefit : 0;

  const isChildPlan = Boolean(selectedProduct?.productId?.startsWith('scep'));
  const childPercentage = isChildPlan ? (parseInt(selectedProduct!.productId.split('_').pop() || '0', 10) || 0) / 100 : 0;

  const hasAccidentalRider = Boolean(input.hasAccidentalProtection);
  const rider = accidentalRiderBenefits(input.sumAssured);
  const policy1AccidentalCover = hasAccidentalRider ? rider.deathCoverTotal : input.sumAssured;

  const sdppAccidentalBenefit = sdppComboData && sdppComboData.accidentalBenefit > 0
    ? sdppComboData.accidentalBenefit : Math.min(2 * sdppSa, 10000000);
  const sdppBasicPaid = sdppComboData && sdppComboData.totalBasicPremiumPaid > 0
    ? sdppComboData.totalBasicPremiumPaid : sdppDepositTotal;
  const sdppAccidentalDeathCover = isPrime
    ? sdppAccidentalBenefit + sdppBasicPaid
    : sdppDeathBenefit + sdppAccidentalBenefit;
  const sdppAccidentalDeathNote = isPrime
    ? 'Accidental benefit + Paid Premium or Account Value'
    : (sdppAccidentalBenefit >= 10000000 ? 'Death cover + accidental benefit (capped)' : '3x SDPP Sum Assured');

  const hasPrimaryCI = Boolean((input.hasCIClassic || input.hasCIStandard) && isCiRiderEligible(input.sumAssured));
  const primaryCi = hasPrimaryCI ? (input.ciCoverage || ciCoverageAmount(input.sumAssured)) : 0;
  const sdppCi = isElite ? (sdppComboData?.ciCoverage || Math.min(Math.round(sdppSa * 0.5), 3000000)) : 0;

  const yearlyPremium = input.paymentMethod === 'Single'
    ? (selectedProduct?.totalPremium?.['Single'] || 0)
    : (selectedProduct?.totalPremium?.['Yearly'] || 0);
  const primaryTaxRebate = rebate(Math.min(yearlyPremium, input.sumAssured * 0.10));
  const sdppTaxRebate = rebate(deposit * multiplier);

  return {
    primaryName: selectedProduct?.productName || 'Primary Plan',
    sdppPlan, term, primaryMode: input.paymentMethod, sdppMode, multiplier,
    isPrime, isElite, isChildPlan, childPercentage,
    childStipendMonthly: input.sumAssured * childPercentage,
    primaryPerPayment, primaryPaid, primaryMaturity,
    sdppDeposit: deposit, sdppExtraPerPayment, sdppPayablePerPayment,
    combinedPerPayment: primaryPerPayment + sdppPayablePerPayment,
    sdppDepositTotal, sdppTotalPaid,
    sdppTotalPaidLabel: sdppExtraPerPayment > 0 ? 'Total Paid (deposit + extra premium):' : 'Total Deposit Paid:',
    combinedTotalPaid: primaryPaid + sdppTotalPaid,
    sdppMaturity7, sdppMaturity9,
    accumulatedMaturity: primaryMaturity + sdppMaturity7,
    accumulatedMaturity9: primaryMaturity + sdppMaturity9,
    maturityBenefitTitle: 'ACCUMULATED MATURITY BENEFIT (SDPP 7% - 9% SCENARIO)',
    sdppSa, sdppDeathBenefit,
    policy1LifeCover: input.sumAssured, policy2LifeCover: sdppDeathBenefit,
    totalCombinedLifeCoverage: input.sumAssured + sdppDeathBenefit,
    hasAccidentalRider, policy1AccidentalCover,
    policy1DisabilityEach: rider.disabilityEach,
    policy1MedicalReimbursement: rider.medicalReimbursementMax,
    sdppAccidentalBenefit, sdppAccidentalDeathCover, sdppAccidentalDeathNote,
    sdppAptdCover: sdppAccidentalBenefit,
    totalCombinedAccidentalCover: policy1AccidentalCover + sdppAccidentalDeathCover,
    hasPrimaryCI, primaryCi, sdppCi, totalCombinedCI: primaryCi + sdppCi,
    primaryTaxRebate, sdppTaxRebate,
    totalTaxRebate: Math.min(primaryTaxRebate + sdppTaxRebate, 750000),
    // Rider caps only change the wording when they actually bite.
    accidentalDeathLabel: input.sumAssured > 5000000 ? 'Accidental Death Benefit (SA + capped rider SA):' : 'Accidental Death Benefit (2x SA):',
    disabilityLabel: input.sumAssured > 5000000 ? '(capped rider SA)' : '(100% SA)',
    medicalLabel: input.sumAssured * 0.15 > 500000 ? 'Accidental Medical Reimbursement (AMR - capped):' : 'Accidental Medical Reimbursement (AMR - 15% SA):',
    sdppAptdNote: sdppAccidentalBenefit >= 10000000 ? 'Accidental benefit (capped)' : '2x SDPP Sum Assured (200% SA)',
  };
}

export interface ComboRow { label: string; value: string }
export interface ComboCard { kicker: string; badge: string; title: string; rows: ComboRow[]; dark?: boolean }
export interface ComboBenefitBlock {
  id: string; title: string; subtitle: string; value: string;
  groups?: { heading: string; badge?: string; rows: ComboRow[] }[];
}
export type ComboSection =
  | { id: 'combined-premium'; kind: 'banner'; badge: string; termLabel: string; headlineLabel: string; headlineSubLabel: string; headlineValue: string; cards: { title: string; subtitle: string; value: string }[] }
  | { id: 'accumulated-valuation'; kind: 'cards'; badge: string; title: string; termLabel: string; cards: ComboCard[] }
  | { id: 'accumulated-benefits'; kind: 'benefits'; title: string; subtitle: string; blocks: ComboBenefitBlock[] }
  | { id: 'good-to-know' | 'disclaimer'; kind: 'notes'; title: string; bullets: string[] }
  | { id: 'generated'; kind: 'footer'; text: string };

export interface ComboQuotation {
  title: string;
  term: number;
  clientName: string;
  clientRows: ComboRow[];
  parameterRows: ComboRow[];
  figures: ComboFigures;
  sections: ComboSection[];
}

export const COMBO_GOOD_TO_KNOW: string[] = [
  'You get 31 days of grace to pay a due premium. If premiums stop after at least 2 years, most plans let you keep a reduced paid-up cover instead of surrendering.',
  'If you surrender early, the amount you receive is in the early years less than the premiums you have paid. For stage-paying plans the value also falls just after a stage payment, because that money has already been paid to you.',
  'Where the plan allows, you may take a policy loan of up to 80% of the surrender value from the 4th policy year; interest applies as set by the company from time to time.',
  'ETI (where available) uses part of your surrender value to keep the full death cover until the original maturity date and returns the rest in cash. It is protection only - if you survive to maturity, nothing further is payable under ETI.',
  'Any income-tax rebate depends on your income, the approved investment limit and the NBR rules in force, which can change. No tax saving is guaranteed by this illustration.',
  'Keep your nominee information updated - benefits on death are paid to your nominee. Questions? Call the Shanta Life hotline 16758.',
];

export const COMBO_DISCLAIMER: string[] = [
  'Unofficial Sample Document: This illustration is not an official document. It is prepared solely for educational, training, and sales pitching purposes for better understanding.',
  'Indicative Calculations: Premium amounts, maturity values, surrender values, and benefit figures are calculated from the current actuarial certificate tables. If any figure differs from your issued policy document, the policy document will prevail.',
  'Official Verification: Final policy issuance, actual premium rates, and coverage terms will strictly be determined according to the official Shanta Life Insurance website calculator and company underwriting policies.',
  'Tax Rebates: Tax benefits and rebates are subject to the Income Tax Act of Bangladesh and applicable National Board of Revenue (NBR) rules.',
];

export const COMBO_GENERATED_FOOTER = 'Generated via T&D Team PremiumPulse Engine • Sample Proposal Document';

export function buildComboQuotation(options: ComboQuotationOptions): ComboQuotation {
  const { input } = options;
  const f = computeComboFigures(options);
  const m = comboMoney;
  const issueDate = input.issueDate || new Date().toISOString().split('T')[0];
  const sdppAccidentalDisplay = f.isPrime
    ? `${m(f.sdppAccidentalBenefit)} + Paid Premium or Account Value`
    : m(f.sdppAccidentalDeathCover);

  const lifeRows: ComboRow[] = [
    { label: `Policy 1 (${f.primaryName} Sum Assured at Maturity):`, value: m(input.sumAssured) },
    ...(f.isChildPlan ? [{ label: 'Policy 1 (Monthly Education Stipend):', value: `${m(f.childStipendMonthly)} / Month` }] : []),
    { label: `Policy 2 (Shanta SDPP - ${f.sdppPlan} Life Cover):`, value: m(f.sdppDeathBenefit) },
    { label: 'Total Cumulative Death Benefit (Policy 1 SA + Policy 2 SDPP SA):', value: m(f.totalCombinedLifeCoverage) },
  ];

  const policy1AccidentalRows: ComboRow[] = f.hasAccidentalRider ? [
    { label: f.accidentalDeathLabel, value: m(f.policy1AccidentalCover) },
    { label: `Permanent Total Disability (PTD - ${f.disabilityLabel.slice(1, -1)}):`, value: m(f.policy1DisabilityEach) },
    { label: `Accidental Permanent Partial Disability (PPD - ${f.disabilityLabel.slice(1, -1)}):`, value: m(f.policy1DisabilityEach) },
    { label: f.medicalLabel, value: m(f.policy1MedicalReimbursement) },
  ] : [
    { label: 'Policy 1 Natural Death Coverage:', value: m(input.sumAssured) },
    { label: 'Accidental Rider Not Opted (Natural Death Cover applies)', value: '' },
  ];

  return {
    title: `${f.primaryName} + SDPP (${f.sdppPlan}) Combo Package`,
    term: f.term,
    clientName: input.name || 'Valued Client',
    clientRows: [
      { label: 'Applicant Name', value: input.name || 'Valued Client' },
      { label: 'Gender / Age', value: `${input.gender}, ${input.age} Years` },
      { label: 'Date of Birth', value: formatDateDMY(input.dob) || 'N/A' },
      { label: 'Phone / Contact', value: input.phone || 'N/A' },
      ...(input.email ? [{ label: 'Email Address', value: input.email }] : []),
    ],
    parameterRows: [
      { label: 'Payment Mode', value: input.paymentMethod },
      { label: 'Policy Duration', value: `${f.term} Years` },
      { label: 'Target Sum Assured', value: m(input.sumAssured || 0) },
      { label: 'Issue Date', value: formatDateDMY(issueDate) },
    ],
    figures: f,
    sections: [
      {
        id: 'combined-premium', kind: 'banner',
        badge: 'COMBINED PREMIUM / DEPOSIT',
        termLabel: `POLICY TERM ${f.term} Years`,
        headlineLabel: `TOTAL PAYABLE PREMIUM (${f.primaryMode.toUpperCase()})`,
        headlineSubLabel: `COMBINED TOTAL (${f.primaryMode.toUpperCase()})`,
        headlineValue: m(f.combinedPerPayment),
        cards: [
          { title: `POLICY 1: ${f.primaryName.toUpperCase()}`, subtitle: `${f.primaryMode} Premium`, value: m(f.primaryPerPayment) },
          {
            title: `POLICY 2: SHANTA SDPP - ${f.sdppPlan.toUpperCase()}`,
            subtitle: `${f.sdppMode} Deposit${f.sdppExtraPerPayment > 0 ? ` ${m(f.sdppDeposit)} + Extra premium ${m(f.sdppExtraPerPayment)}` : ''}`,
            value: m(f.sdppPayablePerPayment),
          },
        ],
      },
      {
        id: 'accumulated-valuation', kind: 'cards',
        badge: 'COMBO PACKAGE ACTIVE', title: 'ACCUMULATED COMBO VALUATION',
        termLabel: `POLICY TERM ${f.term} Years`,
        cards: [
          {
            kicker: 'POLICY 1', badge: 'Primary', title: f.primaryName.toUpperCase(),
            rows: [
              { label: 'Total Premium Paid:', value: m(f.primaryPaid) },
              { label: 'Maturity Benefit:', value: m(f.primaryMaturity) },
            ],
          },
          {
            kicker: 'POLICY 2', badge: 'SDPP', title: `SHANTA SDPP - ${f.sdppPlan.toUpperCase()}`,
            rows: [
              { label: f.sdppTotalPaidLabel, value: m(f.sdppTotalPaid) },
              { label: 'Maturity (7% - 9% scenario):', value: comboMoneyRange(f.sdppMaturity7, f.sdppMaturity9) },
            ],
          },
          {
            kicker: 'ACCUMULATED RESULT', badge: 'TOTAL', title: 'TOTAL COMBO BENEFIT', dark: true,
            rows: [
              { label: `Total Paid (${f.term} yrs):`, value: m(f.combinedTotalPaid) },
              { label: 'ACCUMULATED MATURITY (7% - 9%):', value: comboMoneyRange(f.accumulatedMaturity, f.accumulatedMaturity9) },
            ],
          },
        ],
      },
      {
        id: 'accumulated-benefits', kind: 'benefits',
        title: 'ACCUMULATED COMBO BENEFITS',
        subtitle: 'Combined coverage and benefits across both Policy 1 and SDPP Package',
        blocks: [
          {
            id: 'accumulated-maturity', title: f.maturityBenefitTitle,
            subtitle: `At 7%: Policy 1 (${m(f.primaryMaturity)}) + SDPP (${m(f.sdppMaturity7)}) = ${m(f.accumulatedMaturity)} · At 9%: Policy 1 (${m(f.primaryMaturity)}) + SDPP (${m(f.sdppMaturity9)}) = ${m(f.accumulatedMaturity9)}`,
            value: comboMoneyRange(f.accumulatedMaturity, f.accumulatedMaturity9),
          },
          {
            id: 'combined-life', title: 'TOTAL COMBINED LIFE COVERAGE (DEATH BENEFIT)',
            subtitle: `Policy 1 SA (${m(input.sumAssured)}) + Policy 2 SDPP Cover (${m(f.sdppDeathBenefit)})${f.isChildPlan ? ' + Monthly Stipend' : ''}`,
            value: m(f.totalCombinedLifeCoverage),
            groups: [{ heading: `${f.primaryName.toUpperCase()} & SDPP DEATH BENEFITS BREAKDOWN`, rows: lifeRows }],
          },
          {
            id: 'combined-accidental', title: 'COMBINED ACCIDENTAL COVERAGE (POLICY 1 & POLICY 2)',
            subtitle: 'Detailed accidental coverage breakdowns for Primary Policy and SDPP',
            value: m(f.totalCombinedAccidentalCover),
            groups: [
              {
                heading: 'POLICY 1: PRIMARY POLICY COVERAGE',
                badge: f.hasAccidentalRider ? 'Accidental Rider (2x SA)' : 'Natural Death Cover (1x SA)',
                rows: policy1AccidentalRows,
              },
              {
                heading: 'POLICY 2: SHANTA SDPP ACCIDENTAL PROTECTION', badge: `${f.sdppPlan} Plan`,
                rows: [
                  { label: 'SDPP Accidental Death Coverage:', value: sdppAccidentalDisplay },
                  { label: f.sdppAccidentalDeathNote, value: '' },
                  { label: 'SDPP Permanent Total Disability (APTD):', value: m(f.sdppAptdCover) },
                  { label: f.sdppAptdNote, value: '' },
                ],
              },
              {
                heading: 'CUMULATIVE ACCIDENTAL DEATH COVERAGE BREAKDOWN', badge: 'Policy 1 + Policy 2',
                rows: [
                  { label: `Policy 1 Coverage (${f.hasAccidentalRider ? '2x SA Accidental' : '1x SA Natural'}):`, value: m(f.policy1AccidentalCover) },
                  { label: 'Policy 2 (SDPP) Accidental Death Coverage:', value: sdppAccidentalDisplay },
                  { label: 'Total Cumulative Accidental Death Benefit:', value: m(f.totalCombinedAccidentalCover) },
                ],
              },
            ],
          },
          {
            id: 'combined-ci', title: 'TOTAL COMBINED CRITICAL ILLNESS COVERAGE',
            subtitle: `Policy 1 (${m(f.primaryCi)}) + Policy 2 SDPP (${m(f.sdppCi)})`,
            value: m(f.totalCombinedCI),
            groups: [{
              heading: 'CRITICAL ILLNESS COVERAGE BREAKDOWN',
              rows: [
                { label: `Policy 1 (${f.primaryName} Rider):`, value: f.hasPrimaryCI ? m(f.primaryCi) : 'Not Selected (BDT 0)' },
                { label: `Policy 2 (Shanta SDPP - ${f.sdppPlan} Plan):`, value: f.isElite ? `${m(f.sdppCi)} (In-built 50% SA)` : 'No Coverage (BDT 0)' },
                { label: 'Total Cumulative Critical Illness Coverage:', value: m(f.totalCombinedCI) },
              ],
            }],
          },
          {
            id: 'tax-rebate', title: 'ESTIMATED TOTAL TAX REBATE (10%)',
            subtitle: `Primary Rebate (${m(f.primaryTaxRebate)}) + SDPP Rebate (${m(f.sdppTaxRebate)}) · As per Income Tax Act 2023 (Finance Act 2026)`,
            value: `Up to ${m(f.totalTaxRebate)}`,
          },
          {
            id: 'hospital-discount', title: 'PARTNER HOSPITAL LAB TEST DISCOUNT',
            subtitle: 'At partner hospitals & diagnostic centers',
            value: 'Up to 40%',
          },
        ],
      },
      { id: 'good-to-know', kind: 'notes', title: 'Good to know before you decide', bullets: COMBO_GOOD_TO_KNOW },
      { id: 'disclaimer', kind: 'notes', title: 'Important Disclaimer & Notes', bullets: COMBO_DISCLAIMER },
      { id: 'generated', kind: 'footer', text: COMBO_GENERATED_FOOTER },
    ],
  };
}
