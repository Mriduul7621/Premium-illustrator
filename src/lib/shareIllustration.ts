/**
 * Illustration PDF share helpers (Mahadi, 2026-12-09): WhatsApp +
 * Email share for the quotation PDF, same system across calculators
 * and Agent Hub. Subject/body are Mahadi's exact template; the
 * signature is the SENDING employee's own name, designation,
 * company (Shanta Life Insurance, same for every sender) and
 * contact (collected once, remembered locally — standalone app has
 * no login/profile). Server renders the same template in
 * api/send-illustration.js; tests assert identical text.
 * UI copy is English (Mahadi, 2026-12-09).
 */

export const EMPLOYEE_EMAIL_KEY = 'pp-employee-email';
export const SENDER_PROFILE_KEY = 'pp-sender-profile';
/** Vercel serverless request bodies cap at ~4.5 MB; keep PDF ≤ 3 MB. */
export const MAX_PDF_BYTES = 3 * 1024 * 1024;

export function isValidEmail(value: string): boolean {
  const v = value.trim();
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v) && v.length <= 254;
}

export interface IllustrationSender {
  name?: string | null;
  designation?: string | null;
  contact?: string | null;
}

/** Designation dropdown (Mahadi's list, 2026-12-09) + free-text Other. */
export const DESIGNATIONS = [
  'Relationship Officer',
  'Relationship Manager',
  'Assistant Sales Manager',
  'Assistant General Manager',
  'General Manager',
  'Retail Business Manager',
] as const;

const clean = (v: string | null | undefined): string => String(v ?? '').replace(/[\r\n]+/g, ' ').trim();
/** Honest blank: a missing signature field shows —, never invented. */
const orDash = (v: string | null | undefined): string => clean(v) || '—';

export function illustrationSubject(productName: string): string {
  return `Your "${clean(productName)}" Insurance Policy Illustration`;
}

export function illustrationBody(productName: string, sender: IllustrationSender): string {
  const product = clean(productName);
  return [
    'Dear Valued Customer,',
    '',
    'Thank you for your interest in our insurance products.',
    '',
    `Please find attached the "${product}" insurance policy illustrations, highlighting the key features, benefits, and value of each product to help you make an informed decision based on your financial goals and protection needs.`,
    '',
    'Important Note: This is an unofficial illustration for reference purposes only. Before making any payment or proceeding with the policy, please consult with your concerned Relationship Officer to verify the final policy details and benefits.',
    '',
    'We sincerely value your trust and look forward to serving you.',
    '',
    'Best Regards,',
    orDash(sender.name),
    orDash(sender.designation),
    'Shanta Life Insurance',
    orDash(sender.contact),
  ].join('\n');
}

export interface SenderProfile {
  name: string;
  /** One of DESIGNATIONS, 'Other', or ''. */
  designation: string;
  designationOther: string;
  contact: string;
}

export const EMPTY_SENDER_PROFILE: SenderProfile = {
  name: '', designation: '', designationOther: '', contact: '',
};

/** Effective signature designation (Other → free text). */
export function senderDesignation(profile: SenderProfile): string {
  return profile.designation === 'Other' ? profile.designationOther.trim() : profile.designation;
}

export function profileToSender(profile: SenderProfile): IllustrationSender {
  return { name: profile.name, designation: senderDesignation(profile), contact: profile.contact };
}

export function loadSenderProfile(storage: Pick<Storage, 'getItem'> | undefined): SenderProfile {
  try {
    const raw = storage?.getItem(SENDER_PROFILE_KEY);
    if (!raw) return { ...EMPTY_SENDER_PROFILE };
    const parsed = JSON.parse(raw);
    return {
      name: String(parsed?.name || ''),
      designation: String(parsed?.designation || ''),
      designationOther: String(parsed?.designationOther || ''),
      contact: String(parsed?.contact || ''),
    };
  } catch {
    return { ...EMPTY_SENDER_PROFILE };
  }
}

export function saveSenderProfile(storage: Pick<Storage, 'setItem'> | undefined, profile: SenderProfile): void {
  try {
    storage?.setItem(SENDER_PROFILE_KEY, JSON.stringify(profile));
  } catch {
    /* private mode — remembering is best-effort */
  }
}

/**
 * Normalise a Bangladeshi mobile number for WhatsApp.
 * Accepts 01[3-9]XXXXXXXX, 8801[3-9]XXXXXXXX and +8801[3-9]XXXXXXXX
 * (spaces/dashes ignored); returns 8801XXXXXXXXX, or null if invalid.
 */
export function normalizeBdWhatsAppNumber(value: string | null | undefined): string | null {
  const digits = String(value ?? '').replace(/\D/g, '');
  if (/^01[3-9]\d{8}$/.test(digits)) return `88${digits}`;
  if (/^8801[3-9]\d{8}$/.test(digits)) return digits;
  return null;
}

/** wa.me link; phone optional (picker opens when omitted/invalid). BD numbers normalised. */
export function whatsAppUrl(message: string, phone?: string): string {
  const intl = normalizeBdWhatsAppNumber(phone);
  const base = intl ? `https://wa.me/${intl}` : 'https://wa.me/';
  return `${base}?text=${encodeURIComponent(message)}`;
}

interface ShareNavigator {
  share?: (data: { files?: File[]; title?: string; text?: string }) => Promise<void>;
  canShare?: (data: { files?: File[] }) => boolean;
}

/** True only when the browser can share the actual PDF file. */
export function canSharePdfFile(nav: ShareNavigator, file: File): boolean {
  try {
    return Boolean(nav.share && nav.canShare && nav.canShare({ files: [file] }));
  } catch {
    return false;
  }
}

export function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1] || '');
    reader.onerror = () => reject(new Error('Could not read the PDF'));
    reader.readAsDataURL(blob);
  });
}

export function loadEmployeeEmail(storage: Pick<Storage, 'getItem'> | undefined): string {
  try {
    return storage?.getItem(EMPLOYEE_EMAIL_KEY) || '';
  } catch {
    return '';
  }
}

export function saveEmployeeEmail(storage: Pick<Storage, 'setItem'> | undefined, email: string): void {
  try {
    storage?.setItem(EMPLOYEE_EMAIL_KEY, email.trim());
  } catch {
    /* private mode — remembering is best-effort */
  }
}
