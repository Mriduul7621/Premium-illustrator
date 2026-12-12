/**
 * Send illustration PDF by email (Mahadi, 2026-12-09).
 * Pilot: Gmail SMTP via nodemailer. Env (set in Vercel, never in code):
 *   GMAIL_USER          pilot Gmail address
 *   GMAIL_APP_PASSWORD  Google App Password for that account
 * From = pilot Gmail, Reply-To = employee email from the request.
 *
 * Subject/body are Mahadi's exact template, rendered HERE from the
 * product name + sending employee's name/designation/company/contact
 * (sanitized) — never a client-supplied body, so the pilot Gmail
 * cannot be used as an arbitrary mailer. Same wording as WhatsApp;
 * the Important Note carries no "unofficial" sentence (Mahadi,
 * 2026-12-13 — the attached PDF itself carries that note). Email
 * sends HTML (<strong> bold spans) + plain-text fallback from one
 * segment template. Client copy: src/lib/shareIllustration.ts —
 * tests assert identical plain + HTML output.
 */

const MAX_PDF_BYTES = 3 * 1024 * 1024; // Vercel body cap ~4.5 MB incl. base64
const RATE_LIMIT = 10; // per IP per hour, basic abuse guard
const hits = new Map();

const clean = (v) => String(v ?? '').replace(/[\r\n]+/g, ' ').trim();
/** Honest blank: a missing signature field shows —, never invented. */
const orDash = (v) => clean(v) || '—';

export function illustrationSubject(productName) {
  return `Your "${clean(productName)}" Insurance Policy Illustration`;
}

/**
 * Mahadi's exact template as segments — same wording as WhatsApp,
 * one source so plain/HTML renderings cannot drift. Important Note
 * carries no "unofficial" sentence (Mahadi, 2026-12-13). Bold focus
 * spans: quoted product name, "key features, benefits, and value",
 * "Important Note:", "Relationship Officer or Manager", sender
 * name, "Shanta Life Insurance". Nothing else.
 * Paragraphs of lines of segments; signature is one paragraph.
 */
function illustrationBodySegments(productName, sender = {}) {
  const product = clean(productName);
  const t = (text) => ({ text });
  const b = (text) => ({ text, bold: true });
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

/** Plain-text body (email fallback): no markup, no asterisks. */
export function illustrationBody(productName, sender = {}) {
  return illustrationBodySegments(productName, sender)
    .map((paragraph) => paragraph
      .map((line) => line.map((seg) => seg.text).join(''))
      .join('\n'))
    .join('\n\n');
}

const escapeHtml = (v) => v
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;');

/** Email HTML body: bold spans as <strong>, fields HTML-escaped. */
export function illustrationEmailHtmlBody(productName, sender = {}) {
  return illustrationBodySegments(productName, sender)
    .map((paragraph) => `<p>${paragraph
      .map((line) => line
        .map((seg) => (seg.bold ? `<strong>${escapeHtml(seg.text)}</strong>` : escapeHtml(seg.text)))
        .join(''))
      .join('<br>')}</p>`)
    .join('\n');
}

export function isValidEmail(value) {
  const v = String(value || '').trim();
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v) && v.length <= 254;
}

export function validatePayload(body) {
  if (!body || typeof body !== 'object') return 'Invalid request.';
  if (!isValidEmail(body.to)) return 'Please enter a valid customer email.';
  if (!isValidEmail(body.replyTo)) return 'Please enter your valid email (Reply-To).';
  const productName = clean(body.productName);
  if (!productName || productName.length > 120) return 'Invalid product name.';
  const sender = body.sender && typeof body.sender === 'object' ? body.sender : {};
  for (const field of ['name', 'designation', 'contact']) {
    if (clean(sender[field]).length > 80) return 'Sender details are too long.';
  }
  if (!body.pdfBase64 || typeof body.pdfBase64 !== 'string') return 'PDF not found.';
  const approxBytes = Math.floor((body.pdfBase64.length * 3) / 4);
  if (approxBytes > MAX_PDF_BYTES) return 'The PDF is too large to send by email.';
  if (!/^[A-Za-z0-9._-]+\.pdf$/i.test(String(body.filename || ''))) return 'Invalid PDF filename.';
  let pdf;
  try {
    pdf = Buffer.from(body.pdfBase64, 'base64');
  } catch {
    return 'Invalid PDF.';
  }
  if (pdf.subarray(0, 5).toString('latin1') !== '%PDF-') return 'Invalid PDF.';
  return null;
}

export function buildMail(body, from) {
  const sender = body.sender && typeof body.sender === 'object' ? body.sender : {};
  return {
    from: `"Shanta Life Insurance PLC" <${from}>`,
    to: String(body.to).trim(),
    replyTo: String(body.replyTo).trim(),
    subject: illustrationSubject(body.productName),
    text: illustrationBody(body.productName, sender),
    html: illustrationEmailHtmlBody(body.productName, sender),
    attachments: [{
      filename: String(body.filename),
      content: Buffer.from(body.pdfBase64, 'base64'),
      contentType: 'application/pdf',
    }],
  };
}

function rateLimited(ip, now = Date.now()) {
  const windowStart = now - 60 * 60 * 1000;
  const list = (hits.get(ip) || []).filter((t) => t > windowStart);
  if (list.length >= RATE_LIMIT) {
    hits.set(ip, list);
    return true;
  }
  list.push(now);
  hits.set(ip, list);
  return false;
}

async function defaultTransport() {
  const nodemailer = (await import('nodemailer')).default;
  return nodemailer.createTransport({
    service: 'gmail',
    auth: { user: process.env.GMAIL_USER, pass: process.env.GMAIL_APP_PASSWORD },
  });
}

/** deps injectable for tests: { transport, env, now } */
export function createHandler(deps = {}) {
  return async function handler(req, res) {
    if (req.method !== 'POST') {
      return res.status(405).json({ error: 'Method not allowed.' });
    }
    const env = deps.env || process.env;
    if (!env.GMAIL_USER || !env.GMAIL_APP_PASSWORD) {
      return res.status(503).json({ error: 'Email setup is pending — not configured yet.' });
    }
    const ip = String(req.headers?.['x-forwarded-for'] || 'unknown').split(',')[0].trim();
    if (rateLimited(ip, deps.now ? deps.now() : Date.now())) {
      return res.status(429).json({ error: 'Too many emails sent. Please try again later.' });
    }
    const problem = validatePayload(req.body);
    if (problem) return res.status(400).json({ error: problem });
    try {
      const transport = deps.transport || (await defaultTransport());
      await transport.sendMail(buildMail(req.body, env.GMAIL_USER));
      return res.status(200).json({ ok: true });
    } catch (err) {
      console.error('send-illustration failed:', err?.message || err);
      return res.status(502).json({ error: 'The email could not be sent. Please try again.' });
    }
  };
}

export default createHandler();
