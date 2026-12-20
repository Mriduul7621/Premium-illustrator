import type { SDPPResult } from '../data/types';

/**
 * Combo (Policy 2 = SDPP) payable figures.
 *
 * SDPP Elite carries two extra premiums on top of the basic deposit:
 * the inbuilt Critical Illness rider and the daily-hospital rider.
 * The engine already prices them (ciModePremium / hiModePremium) and
 * folds them into totalModePremium / totalPremiumPaid — the combo UI
 * must use those totals, never the bare deposit, or the extra premium
 * silently disappears from the customer's payable amount.
 * Signature / Prime have no extra premium, so their totals equal the
 * deposit and nothing changes for them.
 */

/** Extra premium per payment (Elite CI + hospital), 0 for Signature/Prime. */
export function comboExtraPremium(data: SDPPResult | null | undefined): number {
  if (!data) return 0;
  return (data.ciModePremium || 0) + (data.hiModePremium || 0);
}

/** SDPP amount payable per payment: basic deposit + extra premium. */
export function comboPayablePerPayment(
  data: SDPPResult | null | undefined,
  deposit: number,
): number {
  if (data && data.totalModePremium > 0) return data.totalModePremium;
  return deposit || 0;
}

/**
 * SDPP total payable over the whole term: basic deposits for the full
 * term plus extra premiums for the rider term only (engine-computed).
 * Falls back to deposit x payments x term before a result exists.
 */
export function comboPayableOverTerm(
  data: SDPPResult | null | undefined,
  deposit: number,
  paymentsPerYear: number,
  term: number,
): number {
  if (data && data.totalPremiumPaid > 0) return data.totalPremiumPaid;
  return (deposit || 0) * paymentsPerYear * term;
}
