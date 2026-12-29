// Shanta Assurance (Term Policy) — prototype logic (Mahadi 2026-12-30).
// Annual premium (Tk) by age nearest birthday 18-55, [Self, Plus, Family],
// from Agent-Hub-Prototype.html CP_TERM_RATES (verified against the
// screenshot: age 33 Self Tk 1,061 = Health 690 + AcciShield 265 +
// Telemedicine 106; Plus Tk 1,554; Family Tk 2,267).
// Half-Yearly = round(annual * 0.53). Breakdown of the payable total:
// Telemedicine = round(total * 0.10), Health = round(total * 0.65),
// AcciShield = total - Health - Telemedicine (always sums to total).

export type TermOption = 'Self' | 'Plus' | 'Family';
export type TermPolicyTerm = 'Yearly' | 'Half-Yearly';

export const TERM_OPTIONS: TermOption[] = ['Self', 'Plus', 'Family'];
export const TERM_POLICY_TERMS: TermPolicyTerm[] = ['Yearly', 'Half-Yearly'];
export const TERM_MIN_AGE = 18;
export const TERM_MAX_AGE = 55;

/** Hospital cashback night cap per option (Tk 1,000/night). */
export const TERM_HOSPITAL_NIGHTS: Record<TermOption, number> = {
  Self: 25,
  Plus: 40,
  Family: 70,
};

export const TERM_ANNUAL_RATES: Record<number, [number, number, number]> = {
  18: [792, 1069, 1345], 19: [798, 1079, 1360], 20: [804, 1089, 1375],
  21: [809, 1106, 1396], 22: [819, 1126, 1421], 23: [829, 1141, 1441],
  24: [839, 1156, 1461], 25: [849, 1176, 1486], 26: [872, 1216, 1589],
  27: [897, 1256, 1709], 28: [922, 1306, 1809], 29: [947, 1356, 1909],
  30: [972, 1396, 2029], 31: [1001, 1444, 2147], 32: [1031, 1494, 2217],
  33: [1061, 1554, 2267], 34: [1091, 1614, 2317], 35: [1121, 1664, 2387],
  36: [1153, 1721, 2503], 37: [1185, 1781, 2643], 38: [1213, 1831, 2803],
  39: [1241, 1881, 2963], 40: [1272, 1941, 3103], 41: [1315, 2019, 3260],
  42: [1365, 2099, 3420], 43: [1425, 2219, 3560], 44: [1485, 2339, 3700],
  45: [1535, 2419, 3860], 46: [1587, 2510, 4069], 47: [1647, 2610, 4279],
  48: [1707, 2740, 4599], 49: [1767, 2870, 4919], 50: [1827, 2970, 5129],
  51: [1925, 3100, 5398], 52: [2025, 3240, 5698], 53: [2105, 3480, 6098],
  54: [2185, 3722, 6498], 55: [2285, 3860, 6798],
};

export function isTermAgeEligible(age: number): boolean {
  return Number.isInteger(age) && age >= TERM_MIN_AGE && age <= TERM_MAX_AGE;
}

/** Premium for one option at the selected policy term; null if age ineligible. */
export function termPremium(age: number, option: TermOption, policyTerm: TermPolicyTerm): number | null {
  if (!isTermAgeEligible(age)) return null;
  const annual = TERM_ANNUAL_RATES[age][TERM_OPTIONS.indexOf(option)];
  return policyTerm === 'Yearly' ? annual : Math.round(annual * 0.53);
}

export interface TermBreakdown {
  health: number;
  acciShield: number;
  telemedicine: number;
  total: number;
}

export function termBreakdown(total: number): TermBreakdown {
  const telemedicine = Math.round(total * 0.10);
  const health = Math.round(total * 0.65);
  const acciShield = total - health - telemedicine;
  return { health, acciShield, telemedicine, total };
}

/** Benefit facts as supplied — nothing beyond these is claimed. */
export function termBenefits(option: TermOption): string[] {
  return [
    `HospiCash: hospital cashback Tk 1,000 per night, up to ${TERM_HOSPITAL_NIGHTS[option]} nights (${option} option)`,
    'Telemedicine service included',
    'Accident Shield Tk 1,00,000 for the main holder',
    'Hospital discount at healthcare partners',
  ];
}

// AcciShield coverage detail (Mahadi 2026-12-30; policy-kit verified):
// Tk 1,00,000 cover for the main policyholder only, every option
// (Self/Plus/Family). AD 100%, APTD 100%, AMR/AIC 15% including OPD
// up to Tk 1,500, presented positively as included within AMR
// (Mahadi correction 2026-12-30: no deduction/negative wording).
export const ACCISHIELD_COVERAGE = 100000;

export interface AcciShieldBenefit {
  code: string;
  name: string;
  amount: number;
  amountLabel: string;
  meaning: string;
}

export const ACCISHIELD_BENEFITS: AcciShieldBenefit[] = [
  {
    code: 'AD',
    name: 'Accidental Death',
    amount: 100000,
    amountLabel: 'Tk 1,00,000',
    meaning: 'Death from an accident within 90 days of the accident',
  },
  {
    code: 'APTD',
    name: 'Accidental Permanent Total Disability',
    amount: 100000,
    amountLabel: 'Tk 1,00,000',
    meaning: 'Permanent total disability from an accident, lasting 6 months (within 180 days)',
  },
  {
    code: 'AMR',
    name: 'Accident Medical Reimbursement',
    amount: 15000,
    amountLabel: 'Up to Tk 15,000',
    meaning: 'Accident treatment cost paid back, including OPD up to Tk 1,500',
  },
  {
    code: 'OPD',
    name: 'Outpatient Treatment',
    amount: 1500,
    amountLabel: 'Up to Tk 1,500',
    meaning: 'Outpatient treatment, covered within the AMR benefit',
  },
];

export const ACCISHIELD_NOTE =
  'AcciShield covers the main policyholder only, in Self, Plus and Family options.';
