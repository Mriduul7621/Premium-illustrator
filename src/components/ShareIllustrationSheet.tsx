import React, { useEffect, useRef, useState } from 'react';
import { X, Mail, MessageCircle, Send, CheckCircle2, AlertCircle, Loader2, FileDown, Paperclip } from 'lucide-react';
import { Capacitor } from '@capacitor/core';
import { Filesystem, Directory } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import {
  DESIGNATIONS,
  EMPTY_SENDER_PROFILE,
  MAX_PDF_BYTES,
  blobToBase64,
  canSharePdfFile,
  illustrationBodySegments,
  illustrationSubject,
  illustrationWhatsAppBody,
  isValidEmail,
  loadEmployeeEmail,
  loadSenderProfile,
  normalizeBdWhatsAppNumber,
  profileToSender,
  saveEmployeeEmail,
  saveSenderProfile,
  whatsAppUrl,
  type SenderProfile,
} from '../lib/shareIllustration';

interface ShareIllustrationSheetProps {
  open: boolean;
  onClose: () => void;
  customerName?: string;
  planName?: string;
  customerPhone?: string;
  customerEmail?: string;
  /** Generates the illustration PDF fresh (existing generator). */
  getPdf: () => Promise<{ blob: Blob; filename: string }>;
}

type View = 'options' | 'email';
type Status = 'idle' | 'working' | 'sent' | 'error';

const inputClass = 'mt-1.5 w-full rounded-xl border border-[#e5e8df] bg-[#FFF8F0] px-3.5 py-3 text-sm text-slate-900 outline-none focus:border-[#F37021]';
const labelClass = 'block text-xs font-black uppercase tracking-wider text-slate-700';

/**
 * Share sheet for the illustration PDF (Mahadi, 2026-12-09). Message
 * subject/body are Mahadi's exact template with the sending
 * employee's own signature (name/designation/company/contact
 * collected once, remembered locally). WhatsApp asks for the
 * customer's number and opens that customer's chat directly
 * (wa.me/<number>) with the template message ready; the PDF is
 * pre-generated, downloaded/saved first, and the employee attaches
 * it in the chat — WhatsApp web cannot attach a file to a specific
 * chat, so this never claims the PDF is attached when it is not.
 * The old file-share picker stays as a secondary option. Email
 * sends through /api/send-illustration (same template server-side,
 * HTML bold spans + plain-text fallback). WhatsApp message uses
 * *bold* markup; Message Preview renders the same bold spans.
 * UI copy is English.
 */
export default function ShareIllustrationSheet({
  open, onClose, customerName, planName, customerPhone, customerEmail, getPdf,
}: ShareIllustrationSheetProps) {
  const [view, setView] = useState<View>('options');
  const [status, setStatus] = useState<Status>('idle');
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [toEmail, setToEmail] = useState('');
  const [fromEmail, setFromEmail] = useState('');
  const [profile, setProfile] = useState<SenderProfile>(EMPTY_SENDER_PROFILE);
  const [senderExpanded, setSenderExpanded] = useState(true);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewFilename, setPreviewFilename] = useState<string | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [whatsAppNumber, setWhatsAppNumber] = useState('');
  const [whatsAppError, setWhatsAppError] = useState<string | null>(null);
  const [whatsAppFallbackUrl, setWhatsAppFallbackUrl] = useState<string | null>(null);
  const [pdfPreparing, setPdfPreparing] = useState(false);
  const pdfCache = useRef<{ blob: Blob; filename: string } | null>(null);
  const pdfPromise = useRef<Promise<{ blob: Blob; filename: string }> | null>(null);
  const pdfToken = useRef(0);

  useEffect(() => {
    if (!open) return;
    setView('options');
    setStatus('idle');
    setError(null);
    setNote(null);
    setPreviewOpen(false);
    setPreviewFilename(null);
    setWhatsAppNumber(customerPhone || '');
    setWhatsAppError(null);
    setWhatsAppFallbackUrl(null);
    pdfCache.current = null;
    pdfPromise.current = null;
    // Pre-generate the PDF as soon as the sheet opens so the WhatsApp
    // click can download + open the chat synchronously inside the
    // user gesture (async gaps get downloads/popups blocked on mobile).
    setPdfPreparing(true);
    const token = ++pdfToken.current;
    pdfPromise.current = getPdf()
      .then((pdf) => { if (pdfToken.current === token) pdfCache.current = pdf; return pdf; })
      .finally(() => { if (pdfToken.current === token) setPdfPreparing(false); });
    // A failed pre-generation is retried on click; don't surface it yet.
    pdfPromise.current.catch(() => { if (pdfToken.current === token) pdfPromise.current = null; });
    setToEmail(customerEmail || '');
    setFromEmail(loadEmployeeEmail(window.localStorage));
    const saved = loadSenderProfile(window.localStorage);
    setProfile(saved);
    setSenderExpanded(!saved.name.trim());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, customerEmail, customerPhone]);

  // Escape closes the preview popup first, then the sheet.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (previewOpen) setPreviewOpen(false);
      else onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, previewOpen, onClose]);

  if (!open) return null;

  const productName = planName?.trim() || 'Shanta Life Plan';
  const sender = profileToSender(profile);
  // WhatsApp gets *bold* markup; preview renders the same template
  // segments with visible bold, matching the email HTML customer sees.
  const message = illustrationWhatsAppBody(productName, sender);
  const previewSegments = illustrationBodySegments(productName, sender);
  const subject = illustrationSubject(productName);

  const updateProfile = (patch: Partial<SenderProfile>) => {
    setProfile((prev) => {
      const next = { ...prev, ...patch };
      saveSenderProfile(window.localStorage, next);
      return next;
    });
  };

  const getPdfCached = async () => {
    if (pdfCache.current) return pdfCache.current;
    if (!pdfPromise.current) {
      pdfPromise.current = getPdf().then((pdf) => { pdfCache.current = pdf; return pdf; });
    }
    return pdfPromise.current;
  };

  const downloadPdf = (blob: Blob, filename: string) => {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  };

  const ATTACH_NOTE = 'PDF downloaded. In the WhatsApp chat, send the message, then tap the attach icon, choose Document, select the downloaded PDF and send it.';

  // Primary WhatsApp flow (Mahadi, 2026-12-12): open the CUSTOMER's
  // chat directly — no contact picker — with the message ready.
  // WhatsApp web cannot attach a file to a specific chat, so the PDF
  // downloads/saves first and the employee attaches it in the chat.
  const handleWhatsApp = () => {
    const normalized = normalizeBdWhatsAppNumber(whatsAppNumber);
    if (!normalized) {
      setWhatsAppError('Please enter a valid WhatsApp number (01XXXXXXXXX).');
      return;
    }
    setWhatsAppError(null);
    setError(null);
    setNote(null);
    setWhatsAppFallbackUrl(null);
    const chatUrl = whatsAppUrl(message, normalized);

    if (Capacitor.isNativePlatform()) {
      void (async () => {
        setStatus('working');
        try {
          const { blob, filename } = await getPdfCached();
          const base64 = await blobToBase64(blob);
          let savedToDocuments = true;
          try {
            await Filesystem.writeFile({ path: filename, data: base64, directory: Directory.Documents });
          } catch {
            savedToDocuments = false;
            await Filesystem.writeFile({ path: filename, data: base64, directory: Directory.Cache });
          }
          const opened = window.open(chatUrl, '_blank', 'noopener');
          if (!opened) setWhatsAppFallbackUrl(chatUrl);
          setNote(savedToDocuments
            ? 'PDF saved in Documents. In the WhatsApp chat, send the message, then tap the attach icon, choose Document, select the saved PDF and send it.'
            : ATTACH_NOTE);
          setStatus('idle');
        } catch {
          setError('The PDF could not be created. Please try again.');
          setStatus('error');
        }
      })();
      return;
    }

    const cached = pdfCache.current;
    if (cached) {
      // Synchronous inside the click gesture: download, then open chat.
      downloadPdf(cached.blob, cached.filename);
      const opened = window.open(chatUrl, '_blank', 'noopener');
      if (!opened) setWhatsAppFallbackUrl(chatUrl);
      setNote(ATTACH_NOTE);
      setStatus('idle');
      return;
    }

    // PDF still preparing (rare): generate, then download + open. The
    // async gap may get the popup blocked — the fallback link covers it.
    void (async () => {
      setStatus('working');
      try {
        const { blob, filename } = await getPdfCached();
        downloadPdf(blob, filename);
        const opened = window.open(chatUrl, '_blank', 'noopener');
        if (!opened) setWhatsAppFallbackUrl(chatUrl);
        setNote(ATTACH_NOTE);
        setStatus('idle');
      } catch {
        setError('The PDF could not be created. Please try again.');
        setStatus('error');
      }
    })();
  };

  // Secondary: old file-share path — system picker with the PDF
  // attached (native Share / Web Share with files) where supported.
  const handleSharePdfFile = async () => {
    setStatus('working');
    setError(null);
    setNote(null);
    try {
      const { blob, filename } = await getPdfCached();
      if (Capacitor.isNativePlatform()) {
        const base64 = await blobToBase64(blob);
        const file = await Filesystem.writeFile({ path: filename, data: base64, directory: Directory.Cache });
        await Share.share({ title: filename, text: message, url: file.uri, dialogTitle: 'Share illustration PDF' });
        setStatus('idle');
        return;
      }
      const pdfFile = new File([blob], filename, { type: 'application/pdf' });
      if (canSharePdfFile(navigator, pdfFile)) {
        await navigator.share({ files: [pdfFile], title: filename, text: message });
        setStatus('idle');
        return;
      }
      downloadPdf(blob, filename);
      setNote('PDF downloaded — please attach it to the WhatsApp message before sending.');
      setStatus('idle');
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        setStatus('idle');
        return;
      }
      setError('The PDF could not be created. Please try again.');
      setStatus('error');
    }
  };

  const openPreview = async () => {
    setPreviewOpen(true);
    setPreviewLoading(true);
    try {
      const { filename } = await getPdfCached();
      setPreviewFilename(filename);
    } catch {
      setPreviewFilename(null);
    } finally {
      setPreviewLoading(false);
    }
  };

  const handleSendEmail = async () => {
    if (!isValidEmail(toEmail)) {
      setError('Please enter a valid customer email.');
      setStatus('error');
      return;
    }
    if (!isValidEmail(fromEmail)) {
      setError('Please enter your valid email (Reply-To).');
      setStatus('error');
      return;
    }
    setStatus('working');
    setError(null);
    try {
      const { blob, filename } = await getPdfCached();
      if (blob.size > MAX_PDF_BYTES) {
        setError('The PDF is too large to send by email. Please download and send it instead.');
        setStatus('error');
        return;
      }
      const pdfBase64 = await blobToBase64(blob);
      const res = await fetch('/api/send-illustration', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          to: toEmail.trim(),
          replyTo: fromEmail.trim(),
          productName,
          sender,
          filename,
          pdfBase64,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data?.error || 'The email could not be sent. Please try again.');
        setStatus('error');
        return;
      }
      saveEmployeeEmail(window.localStorage, fromEmail);
      setStatus('sent');
    } catch {
      setError('The email could not be sent. Please check your internet and try again.');
      setStatus('error');
    }
  };

  const working = status === 'working';

  const senderFields = (
    <div className="space-y-4">
      <div>
        <label htmlFor="share-sender-name" className={labelClass}>Your Name</label>
        <input
          id="share-sender-name"
          type="text"
          autoComplete="name"
          placeholder="Your full name"
          value={profile.name}
          onChange={(e) => updateProfile({ name: e.target.value })}
          className={inputClass}
        />
      </div>
      <div>
        <label htmlFor="share-sender-designation" className={labelClass}>Designation</label>
        <select
          id="share-sender-designation"
          value={profile.designation}
          onChange={(e) => updateProfile({ designation: e.target.value })}
          className={inputClass}
        >
          <option value="">Select designation</option>
          {DESIGNATIONS.map((d) => (
            <option key={d} value={d}>{d}</option>
          ))}
          <option value="Other">Other</option>
        </select>
        {profile.designation === 'Other' && (
          <input
            id="share-sender-designation-other"
            type="text"
            placeholder="Type your designation"
            value={profile.designationOther}
            onChange={(e) => updateProfile({ designationOther: e.target.value })}
            className={inputClass}
          />
        )}
      </div>
      <div>
        <label htmlFor="share-sender-contact" className={labelClass}>Contact Number</label>
        <input
          id="share-sender-contact"
          type="tel"
          inputMode="tel"
          autoComplete="tel"
          placeholder="01XXXXXXXXX"
          value={profile.contact}
          onChange={(e) => updateProfile({ contact: e.target.value })}
          className={inputClass}
        />
        <p className="mt-1.5 text-[11px] text-slate-500">Shown in the message signature. Saved on this device for next time.</p>
      </div>
    </div>
  );

  return (
    <div className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center print:hidden" role="dialog" aria-modal="true" aria-label="Share illustration PDF">
      <button aria-label="Close share" onClick={onClose} className="absolute inset-0 bg-slate-900/60 backdrop-blur-sm cursor-pointer" />
      <div className="relative w-full sm:max-w-md bg-[#FFF8F0] rounded-t-3xl sm:rounded-3xl shadow-2xl p-5 pb-7 max-h-[92vh] overflow-y-auto">
        <div className="mx-auto mb-4 h-1.5 w-12 rounded-full bg-[#978C21]/30 sm:hidden" />
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="text-base font-black text-slate-900">Share Illustration PDF</h3>
            <p className="mt-0.5 text-xs text-slate-600">
              {productName}{customerName ? ` • ${customerName}` : ''}
            </p>
          </div>
          <button onClick={onClose} aria-label="Close" className="w-9 h-9 rounded-full bg-white border border-[#e5e8df] text-slate-500 hover:text-slate-800 flex items-center justify-center cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>

        {status === 'sent' ? (
          <div className="mt-6 rounded-2xl bg-white border border-[#e5e8df] p-5 text-center">
            <CheckCircle2 className="mx-auto w-10 h-10 text-[#978C21]" />
            <p className="mt-3 text-sm font-bold text-slate-900">Email sent</p>
            <p className="mt-1 text-xs text-slate-600">Sent to {toEmail} with the PDF attached. Replies will come to your email.</p>
            <button onClick={onClose} className="mt-4 px-5 py-2.5 rounded-full bg-[#F37021] text-white text-xs font-black uppercase tracking-wider cursor-pointer">Done</button>
          </div>
        ) : view === 'options' ? (
          <div className="mt-5 space-y-3">
            <div className="rounded-2xl bg-white border border-[#e5e8df] p-4">
              {senderExpanded ? (
                <>
                  <p className="mb-3 text-xs font-black uppercase tracking-wider text-slate-700">Sender Details</p>
                  {senderFields}
                </>
              ) : (
                <div className="flex items-center justify-between gap-3">
                  <p className="min-w-0 text-xs text-slate-600">
                    <span className="font-black uppercase tracking-wider text-slate-700">Sender: </span>
                    <span className="font-bold text-slate-900">{profile.name}</span>
                    {sender.designation ? ` • ${sender.designation}` : ''}
                  </p>
                  <button
                    onClick={() => setSenderExpanded(true)}
                    className="flex-shrink-0 text-xs font-black text-[#F37021] underline underline-offset-2 cursor-pointer"
                  >
                    Edit
                  </button>
                </div>
              )}
            </div>
            <div className="rounded-2xl bg-white border border-[#e5e8df] p-4">
              <label htmlFor="share-whatsapp-number" className={labelClass}>Customer WhatsApp Number</label>
              <input
                id="share-whatsapp-number"
                type="tel"
                inputMode="tel"
                autoComplete="tel"
                placeholder="01XXXXXXXXX"
                value={whatsAppNumber}
                onChange={(e) => { setWhatsAppNumber(e.target.value); setWhatsAppError(null); }}
                className={inputClass}
              />
              <p className="mt-1.5 text-[11px] text-slate-500">The message opens directly in this customer&rsquo;s WhatsApp chat.</p>
              {whatsAppError && (
                <p className="mt-1.5 text-[11px] font-bold text-red-600" role="alert">{whatsAppError}</p>
              )}
              <button
                onClick={handleWhatsApp}
                disabled={working}
                className="mt-3 w-full rounded-2xl bg-[#128C4B] hover:bg-[#0e7a40] p-4 flex items-center gap-3 text-left transition-all cursor-pointer disabled:opacity-60"
              >
                <span className="w-11 h-11 rounded-full bg-white/20 text-white flex items-center justify-center flex-shrink-0">
                  {working ? <Loader2 className="w-5 h-5 animate-spin" /> : <MessageCircle className="w-5 h-5" />}
                </span>
                <span className="min-w-0">
                  <span className="block text-sm font-black text-white">Send on WhatsApp</span>
                  <span className="block text-xs text-white/85">
                    {pdfPreparing
                      ? 'Preparing the PDF…'
                      : 'Opens this customer\u2019s chat — message ready to send'}
                  </span>
                </span>
              </button>
              {whatsAppFallbackUrl && (
                <a
                  href={whatsAppFallbackUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-3 flex w-full items-center justify-center rounded-full border border-[#128C4B]/40 bg-[#25D366]/10 px-4 py-3 text-xs font-black uppercase tracking-wider text-[#128C4B]"
                >
                  Open WhatsApp chat
                </a>
              )}
              <button
                type="button"
                onClick={handleSharePdfFile}
                disabled={working}
                className="mt-3 text-xs font-bold text-slate-500 underline underline-offset-2 cursor-pointer disabled:opacity-60"
              >
                Share the PDF file instead
              </button>
            </div>
            <button
              onClick={() => { setView('email'); setError(null); }}
              disabled={working}
              className="w-full rounded-2xl bg-white border border-[#e5e8df] p-4 flex items-center gap-3 text-left hover:border-[#F37021]/50 transition-all cursor-pointer disabled:opacity-60"
            >
              <span className="w-11 h-11 rounded-full bg-[#F37021]/12 text-[#F37021] flex items-center justify-center flex-shrink-0">
                <Mail className="w-5 h-5" />
              </span>
              <span className="min-w-0">
                <span className="block text-sm font-black text-slate-900">Send by Email</span>
                <span className="block text-xs text-slate-600">To the customer email with the PDF attached</span>
              </span>
            </button>
            {note && (
              <p className="flex items-start gap-2 rounded-xl bg-[#978C21]/10 border border-[#978C21]/25 px-3 py-2.5 text-xs text-slate-700" role="status">
                <FileDown className="w-4 h-4 flex-shrink-0 text-[#978C21]" /> {note}
              </p>
            )}
          </div>
        ) : (
          <div className="mt-5 rounded-2xl bg-white border border-[#e5e8df] p-4 space-y-4">
            <div>
              <label htmlFor="share-to-email" className={labelClass}>Customer Email</label>
              <input
                id="share-to-email"
                type="email"
                inputMode="email"
                autoComplete="email"
                placeholder="customer@example.com"
                value={toEmail}
                onChange={(e) => setToEmail(e.target.value)}
                className={inputClass}
              />
            </div>
            <div>
              <label htmlFor="share-from-email" className={labelClass}>Your Email (Reply-To)</label>
              <input
                id="share-from-email"
                type="email"
                inputMode="email"
                autoComplete="email"
                placeholder="you@example.com"
                value={fromEmail}
                onChange={(e) => setFromEmail(e.target.value)}
                className={inputClass}
              />
              <p className="mt-1.5 text-[11px] text-slate-500">Customer replies will come to this email. It will be remembered.</p>
            </div>
            {senderFields}
            <button
              type="button"
              onClick={openPreview}
              className="text-xs font-bold text-[#F37021] underline underline-offset-2 cursor-pointer"
            >
              Message Preview
            </button>
            <div className="flex items-center gap-2">
              <button
                onClick={() => { setView('options'); setError(null); }}
                disabled={working}
                className="px-4 py-3 rounded-full border border-[#e5e8df] bg-white text-xs font-black uppercase tracking-wider text-slate-700 cursor-pointer disabled:opacity-60"
              >
                Back
              </button>
              <button
                onClick={handleSendEmail}
                disabled={working}
                className="flex-1 px-4 py-3 rounded-full bg-[#F37021] hover:bg-[#d95f14] text-white text-xs font-black uppercase tracking-wider flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
              >
                {working ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                {working ? 'Sending…' : 'Send Email'}
              </button>
            </div>
          </div>
        )}

        {error && status !== 'sent' && (
          <p className="mt-4 flex items-start gap-2 rounded-xl bg-red-50 border border-red-200 px-3 py-2.5 text-xs text-red-700" role="alert">
            <AlertCircle className="w-4 h-4 flex-shrink-0" /> {error}
          </p>
        )}
      </div>

      {previewOpen && (
        <div className="fixed inset-0 z-[80] flex items-end sm:items-center justify-center print:hidden" role="dialog" aria-modal="true" aria-label="Message Preview">
          <button aria-label="Close preview" onClick={() => setPreviewOpen(false)} className="absolute inset-0 bg-slate-900/60 backdrop-blur-sm cursor-pointer" />
          <div className="relative w-full sm:max-w-md bg-white rounded-t-3xl sm:rounded-3xl shadow-2xl p-5 pb-7 max-h-[92vh] overflow-y-auto">
            <div className="flex items-start justify-between gap-3">
              <h3 className="text-base font-black text-slate-900">Message Preview</h3>
              <button onClick={() => setPreviewOpen(false)} aria-label="Close preview" className="w-9 h-9 rounded-full bg-[#FFF8F0] border border-[#e5e8df] text-slate-500 hover:text-slate-800 flex items-center justify-center cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="mt-4 text-[11px] font-black uppercase tracking-wider text-slate-500">Subject</p>
            <p className="mt-1 text-sm font-bold text-slate-900">{subject}</p>
            <p className="mt-4 text-[11px] font-black uppercase tracking-wider text-slate-500">Message</p>
            <div className="mt-1 space-y-3 text-sm leading-relaxed text-slate-800">
              {previewSegments.map((paragraph, pi) => (
                <p key={pi}>
                  {paragraph.map((line, li) => (
                    <React.Fragment key={li}>
                      {li > 0 && <br />}
                      {line.map((seg, si) => (seg.bold
                        ? <strong key={si} className="font-black">{seg.text}</strong>
                        : <React.Fragment key={si}>{seg.text}</React.Fragment>))}
                    </React.Fragment>
                  ))}
                </p>
              ))}
            </div>
            <p className="mt-4 flex items-center gap-2 rounded-xl bg-[#FFF8F0] border border-[#e5e8df] px-3 py-2.5 text-xs text-slate-700">
              <Paperclip className="w-4 h-4 flex-shrink-0 text-[#F37021]" />
              {previewLoading ? 'Preparing attachment…' : previewFilename || 'Illustration PDF'}
            </p>
            <button
              onClick={() => setPreviewOpen(false)}
              className="mt-5 w-full px-4 py-3 rounded-full bg-[#F37021] hover:bg-[#d95f14] text-white text-xs font-black uppercase tracking-wider cursor-pointer"
            >
              Close
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
