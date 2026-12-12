import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  DESIGNATIONS, canSharePdfFile, illustrationBody, illustrationBodySegments,
  illustrationEmailHtmlBody, illustrationSubject, illustrationWhatsAppBody, isValidEmail,
  loadEmployeeEmail, loadSenderProfile, normalizeBdWhatsAppNumber, profileToSender, saveEmployeeEmail,
  saveSenderProfile, senderDesignation, whatsAppUrl,
} from '../src/lib/shareIllustration';
import {
  buildMail, createHandler, illustrationBody as serverBody,
  illustrationEmailHtmlBody as serverHtmlBody,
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
    'Important Note: Before making any payment or proceeding with the policy, please consult with your concerned Relationship Officer or Manager to verify the final policy details and benefits.',
    '',
    'We sincerely value your trust and look forward to serving you.',
    '',
    'Best Regards,',
    'Md Ariful Islam',
    'Relationship Officer',
    'Shanta Life Insurance',
    '01712345678',
  ].join('\n'));
});

test('body has no unofficial sentence; new Important Note wording (Mahadi 2026-12-13)', () => {
  for (const body of [
    illustrationBody('Plan', sender),
    illustrationWhatsAppBody('Plan', sender),
    illustrationEmailHtmlBody('Plan', sender),
    serverBody('Plan', sender),
    serverHtmlBody('Plan', sender),
    illustrationBody('Plan', {}),
  ]) {
    assert.ok(!/unofficial/i.test(body), 'body must not mention unofficial');
  }
  for (const body of [illustrationBody('Plan', sender), serverBody('Plan', sender), illustrationBody('Plan', {})]) {
    assert.ok(body.includes(
      'Important Note: Before making any payment or proceeding with the policy, please consult with your concerned Relationship Officer or Manager to verify the final policy details and benefits.',
    ));
    assert.ok(body.endsWith('Shanta Life Insurance\n' + (body.includes('Md Ariful Islam') ? '01712345678' : '—')));
  }
});

const EXPECTED_BOLD_SPANS = [
  '"Shanta Surakkha"',
  'key features, benefits, and value',
  'Important Note:',
  'Relationship Officer or Manager',
  'Md Ariful Islam',
  'Shanta Life Insurance',
];

test('bold spans are exactly the six focus spans, in order (Mahadi 2026-12-13)', () => {
  const boldTexts = illustrationBodySegments('Shanta Surakkha', sender)
    .flat(2)
    .filter((seg) => seg.bold)
    .map((seg) => seg.text);
  assert.deepEqual(boldTexts, EXPECTED_BOLD_SPANS);
});

test('exact WhatsApp body with *bold* markup spans', () => {
  assert.equal(illustrationWhatsAppBody('Shanta Surakkha', sender), [
    'Dear Valued Customer,',
    '',
    'Thank you for your interest in our insurance products.',
    '',
    'Please find attached the *"Shanta Surakkha"* insurance policy illustrations, highlighting the *key features, benefits, and value* of each product to help you make an informed decision based on your financial goals and protection needs.',
    '',
    '*Important Note:* Before making any payment or proceeding with the policy, please consult with your concerned *Relationship Officer or Manager* to verify the final policy details and benefits.',
    '',
    'We sincerely value your trust and look forward to serving you.',
    '',
    'Best Regards,',
    '*Md Ariful Islam*',
    'Relationship Officer',
    '*Shanta Life Insurance*',
    '01712345678',
  ].join('\n'));
  // Stripping markup gives the plain body — wording cannot drift.
  assert.equal(
    illustrationWhatsAppBody('Shanta Surakkha', sender).replace(/\*/g, ''),
    illustrationBody('Shanta Surakkha', sender),
  );
});

test('exact email HTML body with <strong> spans; plain fallback has no markup', () => {
  assert.equal(illustrationEmailHtmlBody('Shanta Surakkha', sender), [
    '<p>Dear Valued Customer,</p>',
    '<p>Thank you for your interest in our insurance products.</p>',
    '<p>Please find attached the <strong>&quot;Shanta Surakkha&quot;</strong> insurance policy illustrations, highlighting the <strong>key features, benefits, and value</strong> of each product to help you make an informed decision based on your financial goals and protection needs.</p>',
    '<p><strong>Important Note:</strong> Before making any payment or proceeding with the policy, please consult with your concerned <strong>Relationship Officer or Manager</strong> to verify the final policy details and benefits.</p>',
    '<p>We sincerely value your trust and look forward to serving you.</p>',
    '<p>Best Regards,<br><strong>Md Ariful Islam</strong><br>Relationship Officer<br><strong>Shanta Life Insurance</strong><br>01712345678</p>',
  ].join('\n'));
  const html = illustrationEmailHtmlBody('Shanta Surakkha', sender);
  assert.equal((html.match(/<strong>/g) || []).length, 6, 'exactly six bold spans');
  assert.ok(!html.includes('*'), 'no WhatsApp asterisks in HTML');
  const plain = illustrationBody('Shanta Surakkha', sender);
  assert.ok(!plain.includes('*') && !plain.includes('<strong>'), 'plain fallback has no markup');
});

test('email HTML escapes sender/product fields', () => {
  const html = illustrationEmailHtmlBody('<Plan>', { name: '<b>Evil</b>', designation: 'RO', contact: '01' });
  assert.ok(!html.includes('<b>Evil</b>'));
  assert.ok(html.includes('<strong>&lt;b&gt;Evil&lt;/b&gt;</strong>'));
  assert.ok(html.includes('&lt;Plan&gt;'));
});

test('missing signature fields show —, never invented; newlines sanitized', () => {
  const body = illustrationBody('Plan', { name: '', designation: null, contact: undefined });
  assert.ok(body.endsWith('Best Regards,\n—\n—\nShanta Life Insurance\n—'));
  const injected = illustrationBody('Plan\nBcc: x@y.com', { name: 'A\nB', designation: 'RO', contact: '01' });
  assert.ok(!injected.includes('\nBcc:'));
  assert.match(injected, /Best Regards,\nA B\nRO\nShanta Life Insurance\n01$/);
});

test('client and server templates produce identical text', () => {
  assert.equal(illustrationSubject('Shanta Surakkha'), serverSubject('Shanta Surakkha'));
  assert.equal(illustrationBody('Shanta Surakkha', sender), serverBody('Shanta Surakkha', sender));
  assert.equal(illustrationBody('Plan', {}), serverBody('Plan', {}));
  assert.equal(illustrationEmailHtmlBody('Shanta Surakkha', sender), serverHtmlBody('Shanta Surakkha', sender));
  assert.equal(illustrationEmailHtmlBody('Plan', {}), serverHtmlBody('Plan', {}));
});

test('signature includes company name for every sender, client and server', () => {
  for (const body of [illustrationBody('Plan', sender), serverBody('Plan', sender), illustrationBody('Plan', {})]) {
    assert.ok(body.includes('\nShanta Life Insurance\n'));
  }
  const lines = illustrationBody('Plan', sender).split('\n');
  assert.deepEqual(lines.slice(-5), [
    'Best Regards,', 'Md Ariful Islam', 'Relationship Officer', 'Shanta Life Insurance', '01712345678',
  ]);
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

test('normalizeBdWhatsAppNumber accepts BD mobile forms, rejects invalid', () => {
  assert.equal(normalizeBdWhatsAppNumber('01712345678'), '8801712345678');
  assert.equal(normalizeBdWhatsAppNumber('8801712345678'), '8801712345678');
  assert.equal(normalizeBdWhatsAppNumber('+8801712345678'), '8801712345678');
  assert.equal(normalizeBdWhatsAppNumber('+880 1712-345678'), '8801712345678');
  assert.equal(normalizeBdWhatsAppNumber(' 01812 345 678 '), '8801812345678');
  assert.equal(normalizeBdWhatsAppNumber('01312345678'), '8801312345678');
  assert.equal(normalizeBdWhatsAppNumber('01912345678'), '8801912345678');
  for (const bad of ['', '0171234567', '017123456789', '01212345678', '01012345678',
    '880171234567', '8801212345678', '0212345678', 'abcdefghijk', null, undefined]) {
    assert.equal(normalizeBdWhatsAppNumber(bad as string), null, `should reject: ${bad}`);
  }
});

test('whatsAppUrl normalises BD numbers, picker without phone', () => {
  assert.ok(whatsAppUrl('hi', '01712345678').startsWith('https://wa.me/8801712345678?text='));
  assert.ok(whatsAppUrl('hi', '+880 1712-345678').startsWith('https://wa.me/8801712345678?text='));
  assert.ok(whatsAppUrl('hi').startsWith('https://wa.me/?text='));
  assert.ok(whatsAppUrl('hi', '01212345678').startsWith('https://wa.me/?text='));
  // Direct-chat URL: normalised number + URL-encoded message text.
  const direct = whatsAppUrl('Dear Valued Customer,\nBest Regards,', '01712345678');
  assert.equal(direct, `https://wa.me/8801712345678?text=${encodeURIComponent('Dear Valued Customer,\nBest Regards,')}`);
  // WhatsApp message body carries *bold* markup spans.
  const body = illustrationWhatsAppBody('Shanta Surakkha', sender);
  const url = whatsAppUrl(body, '01712345678');
  assert.equal(decodeURIComponent(url.split('?text=')[1]), body);
  assert.ok(body.includes('*Important Note:* Before making any payment'));
  assert.ok(body.includes('*Shanta Life Insurance*'));
  assert.ok(!/unofficial/i.test(body));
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
    'Designation', 'Contact Number', 'Email sent', 'Customer WhatsApp Number',
    'Share the PDF file instead', 'Open WhatsApp chat',
    'The message opens directly in this customer',
  ]) {
    assert.ok(sheet.includes(label), `missing label: ${label}`);
  }
  // No Roman Bangla left in the feature.
  assert.ok(!/pathan|pathalam|apnar|korun|hocche|geche|sathe/i.test(sheet));
  // WhatsApp sends markup body; preview renders bold segments visibly.
  assert.ok(sheet.includes('illustrationWhatsAppBody(productName, sender)'));
  assert.ok(sheet.includes('illustrationBodySegments(productName, sender)'));
  assert.ok(sheet.includes('<strong key={si}'));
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
  assert.ok(!/unofficial/i.test(mail.text), 'sent email must not mention unofficial');
  assert.ok(!mail.text.includes('*') && !mail.text.includes('<strong>'), 'plain fallback has no markup');
  assert.equal(mail.html, illustrationEmailHtmlBody('Shanta Surakkha', sender));
  assert.equal((mail.html.match(/<strong>/g) || []).length, 6, 'exactly six bold spans in HTML');
  assert.ok(!/unofficial/i.test(mail.html));
  assert.ok(mail.html.includes('<strong>Shanta Life Insurance</strong>'));
  assert.ok(mail.text.includes(
    'Important Note: Before making any payment or proceeding with the policy, please consult with your concerned Relationship Officer or Manager to verify the final policy details and benefits.',
  ));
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
