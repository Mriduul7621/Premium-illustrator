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
  illustrationBody,
  illustrationSubject,
  isValidEmail,
  loadEmployeeEmail,
  loadSenderProfile,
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
 * employee's own signature (name/designation/contact collected once,
 * remembered locally). WhatsApp attaches the real PDF via Web Share
 * where supported, otherwise the PDF downloads and WhatsApp opens
 * with the template message to attach it to — never claims the PDF
 * is attached when it is not. Email sends through
 * /api/send-illustration (server renders the same template).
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
  const pdfCache = useRef<{ blob: Blob; filename: string } | null>(null);

  useEffect(() => {
    if (!open) return;
    setView('options');
    setStatus('idle');
    setError(null);
    setNote(null);
    setPreviewOpen(false);
    setPreviewFilename(null);
    pdfCache.current = null;
    setToEmail(customerEmail || '');
    setFromEmail(loadEmployeeEmail(window.localStorage));
    const saved = loadSenderProfile(window.localStorage);
    setProfile(saved);
    setSenderExpanded(!saved.name.trim());
  }, [open, customerEmail]);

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
  const message = illustrationBody(productName, sender);
  const subject = illustrationSubject(productName);
  const fileShareSupported = typeof navigator !== 'undefined'
    && canSharePdfFile(navigator, new File(['x'], 'illustration.pdf', { type: 'application/pdf' }));

  const updateProfile = (patch: Partial<SenderProfile>) => {
    setProfile((prev) => {
      const next = { ...prev, ...patch };
      saveSenderProfile(window.localStorage, next);
      return next;
    });
  };

  const getPdfCached = async () => {
    if (!pdfCache.current) pdfCache.current = await getPdf();
    return pdfCache.current;
  };

  const handleWhatsApp = async () => {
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
      // Fallback: download the PDF, open WhatsApp with the message —
      // the employee attaches the downloaded PDF manually.
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
      window.open(whatsAppUrl(message, customerPhone), '_blank', 'noopener');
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
            <button
              onClick={handleWhatsApp}
              disabled={working}
              className="w-full rounded-2xl bg-white border border-[#e5e8df] p-4 flex items-center gap-3 text-left hover:border-[#978C21]/50 transition-all cursor-pointer disabled:opacity-60"
            >
              <span className="w-11 h-11 rounded-full bg-[#25D366]/15 text-[#128C4B] flex items-center justify-center flex-shrink-0">
                {working ? <Loader2 className="w-5 h-5 animate-spin" /> : <MessageCircle className="w-5 h-5" />}
              </span>
              <span className="min-w-0">
                <span className="block text-sm font-black text-slate-900">Send on WhatsApp</span>
                <span className="block text-xs text-slate-600">
                  {fileShareSupported || Capacitor.isNativePlatform()
                    ? 'The PDF file will be attached'
                    : 'The PDF will download — attach it in WhatsApp before sending'}
                </span>
              </span>
            </button>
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
            <p className="mt-1 whitespace-pre-wrap text-sm leading-relaxed text-slate-800">{message}</p>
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
