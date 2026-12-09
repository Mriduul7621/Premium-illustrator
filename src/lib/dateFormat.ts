/**
 * Date display/entry helpers (Mahadi, 2026-12-09): every date shown or
 * entered in PremiumPulse is dd/mm/yyyy. Internal engine/storage stays
 * ISO (yyyy-mm-dd); these helpers convert at the edges only.
 */

const ISO_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const DMY_RE = /^(\d{2})\/(\d{2})\/(\d{4})$/;

const pad = (n: number) => String(n).padStart(2, '0');

const isLeapYear = (year: number) => (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;

const daysInMonth = (year: number, month: number) =>
  [31, isLeapYear(year) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1] ?? 0;

const isRealDate = (year: number, month: number, day: number) =>
  year >= 1 && month >= 1 && month <= 12 && day >= 1 && day <= daysInMonth(year, month);

/** ISO (yyyy-mm-dd) -> dd/mm/yyyy. Empty/invalid input returns ''. */
export function formatDateDMY(iso: string | null | undefined): string {
  if (!iso) return '';
  const m = ISO_RE.exec(iso.trim());
  if (!m) return '';
  const [, y, mo, d] = m;
  if (!isRealDate(Number(y), Number(mo), Number(d))) return '';
  return `${d}/${mo}/${y}`;
}

/** Date object -> dd/mm/yyyy (local calendar day). */
export function formatDateObjDMY(date: Date): string {
  if (Number.isNaN(date.getTime())) return '';
  return `${pad(date.getDate())}/${pad(date.getMonth() + 1)}/${date.getFullYear()}`;
}

/** dd/mm/yyyy -> ISO (yyyy-mm-dd), or null when incomplete/not a real date. */
export function parseDateDMY(text: string | null | undefined): string | null {
  if (!text) return null;
  const m = DMY_RE.exec(text.trim());
  if (!m) return null;
  const [, d, mo, y] = m;
  if (!isRealDate(Number(y), Number(mo), Number(d))) return null;
  return `${y}-${mo}-${d}`;
}

/**
 * Mask raw typing into dd/mm/yyyy: keeps digits only (max 8) and inserts
 * the slashes, so on a phone numeric keypad the user just types 8 digits.
 */
export function maskDateDMYInput(raw: string): string {
  const digits = raw.replace(/\D/g, '').slice(0, 8);
  if (digits.length <= 2) return digits;
  if (digits.length <= 4) return `${digits.slice(0, 2)}/${digits.slice(2)}`;
  return `${digits.slice(0, 2)}/${digits.slice(2, 4)}/${digits.slice(4)}`;
}

/**
 * Date of birth for a directly typed age: reference date minus `age` years,
 * same day/month (29 Feb clamps to 28 Feb in a non-leap year). With the
 * birthday falling exactly on the reference date, Age Nearest Birthday
 * equals the typed age, so displayed age and engine age always match.
 * Returns '' for an out-of-range age or invalid reference.
 */
export function dobFromAge(age: number, referenceIso: string): string {
  if (!Number.isInteger(age) || age < 0 || age > 99) return '';
  const m = ISO_RE.exec((referenceIso || '').trim());
  if (!m) return '';
  const refYear = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (!isRealDate(refYear, month, day)) return '';
  const birthYear = refYear - age;
  const birthDay = Math.min(day, daysInMonth(birthYear, month));
  return `${birthYear}-${pad(month)}-${pad(birthDay)}`;
}
