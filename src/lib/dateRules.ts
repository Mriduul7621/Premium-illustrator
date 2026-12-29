// Mahadi date logic (2026-12-30, prototype calculator rules):
// client/proposer DOB minimum 17 years 5 months (nearest birthday 18) for
// every policy; child DOB minimum 30 days. Dates outside the range cannot
// be selected in the picker or typed.
const toISO = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const parseISO = (iso: string) => { const [y, m, d] = iso.split('-').map(Number); return new Date(y, m - 1, d); };

/** Latest client DOB allowed on the issue date (exactly 17y5m old). */
export function maxClientDob(issueISO: string): string {
  const d = parseISO(issueISO || toISO(new Date()));
  d.setMonth(d.getMonth() - (17 * 12 + 5));
  return toISO(d);
}
export function isClientDobAllowed(dobISO: string, issueISO: string): boolean {
  return !!dobISO && dobISO <= maxClientDob(issueISO);
}
/** Latest child DOB allowed on the issue date (exactly 30 days old). */
export function maxChildDob(issueISO: string): string {
  const d = parseISO(issueISO || toISO(new Date()));
  d.setDate(d.getDate() - 30);
  return toISO(d);
}
export function isChildDobAllowed(dobISO: string, issueISO: string): boolean {
  return !!dobISO && dobISO <= maxChildDob(issueISO);
}
/** Child age label: years + months live from DOB. */
export function childAgeText(childDob: string, issueISO: string): string {
  if (!childDob) return '';
  const birth = parseISO(childDob), ref = parseISO(issueISO || toISO(new Date()));
  let months = (ref.getFullYear() - birth.getFullYear()) * 12 + (ref.getMonth() - birth.getMonth()) - (ref.getDate() < birth.getDate() ? 1 : 0);
  if (months < 0) return '';
  const years = Math.floor(months / 12), rem = months % 12;
  if (years === 0) return `${rem} months`;
  return rem ? `${years} years ${rem} months` : `${years} years`;
}
