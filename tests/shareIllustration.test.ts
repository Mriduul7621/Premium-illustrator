import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  DESIGNATIONS, canSharePdfFile, illustrationBody, illustrationSubject, isValidEmail,
  loadEmployeeEmail, loadSenderProfile, profileToSender, saveEmployeeEmail,
  saveSenderProfile, senderDesignation, whatsAppUrl,
} from '../src/lib/shareIllustration';
import {
  buildMail, createHandler, illustrationBody as serverBody,
  illustrationSubject as serverSubject, validatePayload,
} from '../api/send-illustration.js';

const sender = { name: 'Md Ariful Islam', designation: 'Relationship Officer', contact: '01712345678' };

test('email validation', () => {
  assert.equal(isValidEmail('customer@example.com'), true);
  assert.equal(isValidEmail('  a.b+c@shantalife.com '), true);
  assert.equal(isValidEmail('not-an-email'), false);
  assert.equal(isValidEmail('a@b'), false);
  assert.equal(isValidEmail(''), false);
});

test('exact subject template (Mahadi 2026-12-09)', () => {
  assert.equal(
    illustrationSubject('Shanta Surakkha'),
    'Your "Shanta Surakkha" Insurance Policy Illustration',
  );
});

test('exact body template with sender signature', () => {
  assert.equal(illustrationBody('Shanta Surakkha', sender), [
    'Dear Valued Customer,',
    '',
    'Thank you for your interest in our insurance products.',
    '',
    'Please find attached the "Shanta Surakkha" insurance policy illustrations, highlighting the key features, benefits, and value of each product to help you make an informed decision based on your financial goals and protection needs.',
    '',
    'Important Note: This is an unofficial illustration for reference purposes only. Before making any payment or proceeding with the policy, please consult with your concerned Relationship Officer to verify the final policy details and benefits.',
    '',
    'We sincerely value your trust and look forward to serving you.',
    '',
    'Best Regards,',
    'Md Ariful Islam',
    'Relationship Officer',
    '01712345678',
  ].join('\n'));
});

test('missing signature fields show —, never invented; newlines sanitized', () => {
  const body = illustrationBody('Plan', { name: '', designation: null, contact: undefined });
  assert.ok(body.endsWith('Best Regards,\n—\n—\n—'));
  const injected = illustrationBody('Plan\nBcc: x@y.com', { name: 'A\nB', designation: 'RO', contact: '01' });
  assert.ok(!injected.includes('\nBcc:'));
  assert.match(injected, /Best Regards,\nA B\nRO\n01$/);
});

test('client and server templates produce identical text', () => {
  assert.equal(illustrationSubject('Shanta Surakkha'), serverSubject('Shanta Surakkha'));
  assert.equal(illustrationBody('Shanta Surakkha', sender), serverBody('Shanta Surakkha', sender));
  assert.equal(illustrationBody('Plan', {}), serverBody('Plan', {}));
});

test('designation dropdown is Mahadi list in order', () => {
  assert.deepEqual([...DESIGNATIONS], [
    'Relationship Officer',
    'Relationship Manager',
    'Assistant Sales Manager',
    'Assistant General Manager',
    'General Manager',
    'Retail Business Manager',
  ]);
});

test('sender profile remembered; Other designation uses free text', () => {
  const store = new Map<string, string>();
  const storage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => { store.set(k, v); },
  };
  saveSenderProfile(storage, {
    name: 'Md Ariful Islam', designation: 'Other', designationOther: 'Deputy General Manager', contact: '01712345678',
  });
  const loaded = loadSenderProfile(storage);
  assert.equal(loaded.name, 'Md Ariful Islam');
  assert.equal(senderDesignation(loaded), 'Deputy General Manager');
  assert.deepEqual(profileToSender(loaded), {
    name: 'Md Ariful Islam', designation: 'Deputy General Manager', contact: '01712345678',
  });
  assert.equal(loadSenderProfile(undefined).name, '');
});

test('whatsAppUrl normalises BD numbers, picker without phone', () => {
  assert.ok(whatsAppUrl('hi', '01712345678').startsWith('https://wa.me/8801712345678?text='));
  assert.ok(whatsAppUrl('hi', '+880 1712-345678').startsWith('https://wa.me/8801712345678?text='));
  assert.ok(whatsAppUrl('hi').startsWith('https://wa.me/?text='));
  // WhatsApp message body is the same template text.
  const url = whatsAppUrl(illustrationBody('Shanta Surakkha', sender), '01712345678');
  assert.equal(decodeURIComponent(url.split('?text=')[1]), illustrationBody('Shanta Surakkha', sender));
});

test('canSharePdfFile only when browser supports file share', () => {
  const file = new File(['x'], 'a.pdf', { type: 'application/pdf' });
  assert.equal(canSharePdfFile({}, file), false);
  assert.equal(canSharePdfFile({ share: async () => {}, canShare: () => true }, file), true);
  assert.equal(canSharePdfFile({ share: async () => {}, canShare: () => { throw new Error('x'); } }, file), false);
});

test('employee email remembered in storage', () => {
  const store = new Map<string, string>();
  const storage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => { store.set(k, v); },
  };
  saveEmployeeEmail(storage, '  advisor@example.com ');
  assert.equal(loadEmployeeEmail(storage), 'advisor@example.com');
  assert.equal(loadEmployeeEmail(undefined), '');
});

test('share UI copy is English with Message Preview popup (source guard)', () => {
  const sheet = readFileSync(new URL('../src/components/ShareIllustrationSheet.tsx', import.meta.url), 'utf8');
  for (const label of [
    'Share Illustration PDF', 'Send on WhatsApp', 'Send by Email', 'Customer Email',
    'Your Email (Reply-To)', 'Send Email', 'Message Preview', 'Your Name',
    'Designation', 'Contact Number', 'Email sent',
  ]) {
    assert.ok(sheet.includes(label), `missing label: ${label}`);
  }
  // No Roman Bangla left in the feature.
  assert.ok(!/pathan|pathalam|apnar|korun|hocche|geche|sathe/i.test(sheet));
  const api = readFileSync(new URL('../api/send-illustration.js', import.meta.url), 'utf8');
  assert.ok(!/pathan|apnar|korun|hocche|boro/i.test(api));
});

const goodBody = {
  to: 'customer@example.com',
  replyTo: 'advisor@example.com',
  productName: 'Shanta Surakkha',
  sender,
  filename: 'Shanta_Surakkha_Quotation.pdf',
  pdfBase64: Buffer.from('%PDF-fake').toString('base64'),
};

test('endpoint payload validation', () => {
  assert.equal(validatePayload(goodBody), null);
  assert.match(validatePayload({ ...goodBody, to: 'bad' }), /customer email/);
  assert.match(validatePayload({ ...goodBody, replyTo: '' }), /your valid email/);
  assert.match(validatePayload({ ...goodBody, productName: '' }), /product/);
  assert.match(validatePayload({ ...goodBody, sender: { name: 'x'.repeat(81) } }), /Sender/);
  assert.match(validatePayload({ ...goodBody, pdfBase64: '' }), /PDF/);
  assert.match(validatePayload({ ...goodBody, pdfBase64: Buffer.from('not a pdf').toString('base64') }), /Invalid PDF/);
  assert.match(validatePayload({ ...goodBody, filename: 'evil.exe' }), /filename/);
  assert.match(validatePayload({ ...goodBody, pdfBase64: 'A'.repeat(5 * 1024 * 1024) }), /too large/);
});

test('mail rendered server-side from template, client body ignored', () => {
  const mail = buildMail({ ...goodBody, subject: 'SPAM', text: 'buy now' }, 'pilot@gmail.com');
  assert.match(mail.from, /pilot@gmail\.com/);
  assert.equal(mail.to, 'customer@example.com');
  assert.equal(mail.replyTo, 'advisor@example.com');
  assert.equal(mail.subject, 'Your "Shanta Surakkha" Insurance Policy Illustration');
  assert.equal(mail.text, illustrationBody('Shanta Surakkha', sender));
  assert.equal(mail.attachments[0].filename, goodBody.filename);
  assert.equal(mail.attachments[0].contentType, 'application/pdf');
});

function mockRes() {
  const res: any = { statusCode: 0, body: null };
  res.status = (code: number) => { res.statusCode = code; return res; };
  res.json = (body: unknown) => { res.body = body; return res; };
  return res;
}

test('endpoint: missing env returns friendly setup-pending error', async () => {
  const handler = createHandler({ env: {} });
  const res = mockRes();
  await handler({ method: 'POST', headers: {}, body: goodBody }, res);
  assert.equal(res.statusCode, 503);
  assert.match(res.body.error, /setup is pending/);
});

test('endpoint: sends via injected transport (mock)', async () => {
  const sent: any[] = [];
  const handler = createHandler({
    env: { GMAIL_USER: 'pilot@gmail.com', GMAIL_APP_PASSWORD: 'x' },
    transport: { sendMail: async (mail: unknown) => { sent.push(mail); } },
  });
  const res = mockRes();
  await handler({ method: 'POST', headers: { 'x-forwarded-for': '1.2.3.4' }, body: goodBody }, res);
  assert.equal(res.statusCode, 200);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].replyTo, 'advisor@example.com');
  assert.equal(sent[0].subject, 'Your "Shanta Surakkha" Insurance Policy Illustration');
});

test('endpoint: rejects non-POST and bad payload', async () => {
  const handler = createHandler({ env: { GMAIL_USER: 'p@gmail.com', GMAIL_APP_PASSWORD: 'x' }, transport: { sendMail: async () => {} } });
  const res1 = mockRes();
  await handler({ method: 'GET', headers: {}, body: goodBody }, res1);
  assert.equal(res1.statusCode, 405);
  const res2 = mockRes();
  await handler({ method: 'POST', headers: { 'x-forwarded-for': '5.6.7.8' }, body: { ...goodBody, to: 'bad' } }, res2);
  assert.equal(res2.statusCode, 400);
});
