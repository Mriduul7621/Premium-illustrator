/**
 * Illustration PDF share helpers (Mahadi, 2026-12-09): WhatsApp +
 * Email share for the quotation PDF, same system across calculators
 * and Agent Hub. Subject/body are Mahadi's exact template; the
 * signature is the SENDING employee's own name, designation,
 * company (Shanta Life Insurance, same for every sender) and
 * contact (collected once, remembered locally — standalone app has
 * no login/profile). Same body for email and WhatsApp; the
 * Important Note carries no "unofficial" sentence (Mahadi,
 * 2026-12-13 — the PDF itself carries that note). Bold focus spans
 * render per channel from one segment template: WhatsApp *span*,
 * email HTML <strong>span</strong> + plain-text fallback. Server
 * renders the same template in api/send-illustration.js; tests
 * assert identical plain + HTML text.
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

/**
 * Mahadi's exact template body — same wording for email and
 * WhatsApp, one segment source so channel renderings cannot drift.
 * Important Note wording updated 2026-12-13: no "unofficial"
 * sentence (the PDF itself carries that note). Bold focus spans
 * (Mahadi, 2026-12-13): quoted product name, "key features,
 * benefits, and value", "Important Note:", "Relationship Officer
 * or Manager", sender name, "Shanta Life Insurance". Nothing else.
 * Renderings: plain text (email fallback, no markup), WhatsApp
 * (*span*), email HTML (<strong>span</strong>). Message Preview
 * renders these same segments so it matches what customers get.
 */
export interface BodySegment {
  text: string;
  bold?: boolean;
}

/** Paragraphs of lines of segments; signature is one paragraph, 5 lines. */
export function illustrationBodySegments(
  productName: string,
  sender: IllustrationSender,
): BodySegment[][][] {
  const product = clean(productName);
  const t = (text: string): BodySegment => ({ text });
  const b = (text: string): BodySegment => ({ text, bold: true });
  return [
    [[t('Dear Valued Customer,')]],
    [[t('Thank you for your interest in our insurance products.')]],
    [[
      t('Please find attached the '),
      b(`"${product}"`),
      t(' insurance policy illustrations, highlighting the '),
      b('key features, benefits, and value'),
      t(' of each product to help you make an informed decision based on your financial goals and protection needs.'),
    ]],
    [[
      b('Important Note:'),
      t(' Before making any payment or proceeding with the policy, please consult with your concerned '),
      b('Relationship Officer or Manager'),
      t(' to verify the final policy details and benefits.'),
    ]],
    [[t('We sincerely value your trust and look forward to serving you.')]],
    [
      [t('Best Regards,')],
      [b(orDash(sender.name))],
      [t(orDash(sender.designation))],
      [b('Shanta Life Insurance')],
      [t(orDash(sender.contact))],
    ],
  ];
}

function renderTextBody(
  productName: string,
  sender: IllustrationSender,
  bold: (text: string) => string,
): string {
  return illustrationBodySegments(productName, sender)
    .map((paragraph) => paragraph
      .map((line) => line.map((seg) => (seg.bold ? bold(seg.text) : seg.text)).join(''))
      .join('\n'))
    .join('\n\n');
}

/** Plain-text body (email fallback): no markup, no asterisks. */
export function illustrationBody(productName: string, sender: IllustrationSender): string {
  return renderTextBody(productName, sender, (text) => text);
}

/** WhatsApp body: bold spans wrapped in WhatsApp *markup*. */
export function illustrationWhatsAppBody(productName: string, sender: IllustrationSender): string {
  return renderTextBody(productName, sender, (text) => `*${text}*`);
}

const escapeHtml = (v: string): string => v
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;');

/** Email HTML body: bold spans as <strong>, fields HTML-escaped. */
export function illustrationEmailHtmlBody(productName: string, sender: IllustrationSender): string {
  return illustrationBodySegments(productName, sender)
    .map((paragraph) => `<p>${paragraph
      .map((line) => line
        .map((seg) => (seg.bold ? `<strong>${escapeHtml(seg.text)}</strong>` : escapeHtml(seg.text)))
        .join(''))
      .join('<br>')}</p>`)
    .join('\n');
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
