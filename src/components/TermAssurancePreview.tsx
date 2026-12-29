import React, { useState } from 'react';
import { X, Download, Share2 } from 'lucide-react';
import jsPDF from 'jspdf';
import { savePdf } from '../lib/savePdf';
import { formatCurrency } from '../lib/utils';
import { formatDateDMY } from '../lib/dateFormat';
import { termBenefits, ACCISHIELD_BENEFITS, ACCISHIELD_NOTE, type TermBreakdown, type TermOption, type TermPolicyTerm } from '../lib/termAssurance';

// Shanta Assurance (Term Policy) illustration preview (Mahadi 2026-12-30):
// clean one-page final output + PDF/share. New simple template (the
// existing PlanQuotationModal/quotation model is untouched): DRAFT
// watermark, no logo, same figures as the input section.

export interface TermIllustrationData {
  customerName?: string;
  mobile?: string;
  dob: string;
  age: number;
  issueDate?: string;
  option: TermOption;
  policyTerm: TermPolicyTerm;
  breakdown: TermBreakdown;
}

const tk = (n: number) => `Tk ${new Intl.NumberFormat('en-IN').format(n)}`;

function buildTermPdf(data: TermIllustrationData): jsPDF {
  const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const W = 210;
  // DRAFT watermark behind the content.
  pdf.saveGraphicsState();
  pdf.setTextColor(151, 140, 33);
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(72);
  for (const y of [80, 160, 240]) {
    pdf.text('DRAFT', W / 2, y, { align: 'center', angle: 32 });
  }
  pdf.restoreGraphicsState();

  let y = 22;
  pdf.setTextColor(30, 70, 52);
  pdf.setFontSize(18);
  pdf.text('Shanta Assurance (Term Policy)', 15, y);
  y += 8;
  pdf.setFontSize(11);
  pdf.setTextColor(90, 100, 110);
  pdf.text('Premium Illustration', 15, y);
  y += 12;

  const row = (label: string, value: string, bold = false) => {
    pdf.setFont('helvetica', bold ? 'bold' : 'normal');
    pdf.setFontSize(11);
    pdf.setTextColor(90, 100, 110);
    pdf.text(label, 15, y);
    pdf.setTextColor(28, 43, 58);
    pdf.text(value, W - 15, y, { align: 'right' });
    y += 8;
  };

  if (data.customerName) row('Customer Name', data.customerName);
  if (data.mobile) row('Mobile Number', data.mobile);
  row('Date of Birth', formatDateDMY(data.dob));
  row('Age', `${data.age} years`);
  if (data.issueDate) row('Issue Date', formatDateDMY(data.issueDate));
  row('Insurance Plan', 'Shanta Assurance (Term Policy)');
  row('Selected Option', data.option);
  row('Policy Term', data.policyTerm);
  y += 4;
  pdf.setDrawColor(238, 241, 243);
  pdf.line(15, y, W - 15, y);
  y += 10;
  row('Health Assurance Premium', tk(data.breakdown.health));
  row('AcciShield Premium', tk(data.breakdown.acciShield));
  row('Telemedicine Fee', tk(data.breakdown.telemedicine));
  y += 2;
  pdf.setFillColor(238, 242, 214);
  pdf.roundedRect(15, y - 6, W - 30, 12, 3, 3, 'F');
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(12);
  pdf.setTextColor(28, 43, 58);
  pdf.text('Total Payable Amount', 19, y + 2);
  pdf.text(tk(data.breakdown.total), W - 19, y + 2, { align: 'right' });
  y += 18;

  pdf.setFontSize(12);
  pdf.setTextColor(30, 70, 52);
  pdf.text('Benefits', 15, y);
  y += 8;
  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(11);
  pdf.setTextColor(28, 43, 58);
  for (const benefit of termBenefits(data.option)) {
    const lines = pdf.splitTextToSize(`- ${benefit}`, W - 30);
    pdf.text(lines, 15, y);
    y += lines.length * 6 + 2;
  }
  y += 4;

  // AcciShield Tk 1,00,000 coverage detail (Mahadi 2026-12-30).
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(12);
  pdf.setTextColor(30, 70, 52);
  pdf.text('AcciShield Coverage: Tk 1,00,000', 15, y);
  y += 7;
  for (const benefit of ACCISHIELD_BENEFITS) {
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(10.5);
    pdf.setTextColor(28, 43, 58);
    pdf.text(`${benefit.code} (${benefit.name})`, 15, y);
    pdf.text(benefit.amountLabel, W - 15, y, { align: 'right' });
    y += 5;
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(9.5);
    pdf.setTextColor(90, 100, 110);
    const lines = pdf.splitTextToSize(benefit.meaning, W - 30);
    pdf.text(lines, 15, y);
    y += lines.length * 4.5 + 3;
  }
  pdf.setFontSize(9.5);
  pdf.setTextColor(90, 100, 110);
  const noteLines = pdf.splitTextToSize(ACCISHIELD_NOTE, W - 30);
  pdf.text(noteLines, 15, y);
  y += noteLines.length * 4.5 + 5;

  pdf.setFontSize(9);
  pdf.setTextColor(122, 134, 148);
  pdf.text('This is a sample premium illustration. Final premium and benefits are subject to policy terms and underwriting.', 15, y, { maxWidth: W - 30 });
  return pdf;
}

export default function TermAssurancePreview({ data, onClose }: { data: TermIllustrationData; onClose: () => void }) {
  const [busy, setBusy] = useState(false);
  const filename = `Shanta-Assurance-${data.option}-Illustration.pdf`;

  const download = async () => {
    setBusy(true);
    try { await savePdf(buildTermPdf(data), filename); }
    catch (e) { console.error('Term illustration PDF failed', e); alert('PDF could not be generated.'); }
    finally { setBusy(false); }
  };

  const share = async () => {
    setBusy(true);
    try {
      const blob = buildTermPdf(data).output('blob');
      const file = new File([blob], filename, { type: 'application/pdf' });
      const nav = navigator as Navigator & { canShare?: (d: { files: File[] }) => boolean };
      if (nav.canShare?.({ files: [file] })) {
        await navigator.share({ files: [file], title: 'Shanta Assurance (Term Policy) Illustration' });
      } else {
        await savePdf(buildTermPdf(data), filename);
      }
    } catch (e) {
      if ((e as Error)?.name !== 'AbortError') console.error('Term illustration share failed', e);
    } finally { setBusy(false); }
  };

  const rows: Array<[string, string]> = [
    ...(data.customerName ? [['Customer Name', data.customerName] as [string, string]] : []),
    ...(data.mobile ? [['Mobile Number', data.mobile] as [string, string]] : []),
    ['Date of Birth', formatDateDMY(data.dob)],
    ['Age', `${data.age} years`],
    ...(data.issueDate ? [['Issue Date', formatDateDMY(data.issueDate)] as [string, string]] : []),
    ['Insurance Plan', 'Shanta Assurance (Term Policy)'],
    ['Selected Option', data.option],
    ['Policy Term', data.policyTerm],
  ];

  return (
    <div className="fixed inset-0 z-[120] flex items-end sm:items-center justify-center bg-black/40 p-0 sm:p-6" role="dialog" aria-modal="true" aria-label="Shanta Assurance illustration preview">
      <div className="relative max-h-[92dvh] w-full max-w-2xl overflow-y-auto rounded-t-[20px] sm:rounded-[20px] bg-white p-5 sm:p-8 shadow-[0_8px_28px_rgba(28,43,58,0.12)]">
        <div aria-hidden className="pointer-events-none absolute inset-0 z-0 flex flex-col items-center justify-around overflow-hidden select-none">
          {[0, 1, 2].map(i => (
            <span key={i} className="-rotate-[32deg] text-[88px] sm:text-[120px] font-extrabold leading-none tracking-widest text-[#978c21]/10">DRAFT</span>
          ))}
        </div>
        <div className="relative z-10 space-y-5">
          <div className="flex items-start justify-between gap-4">
            <div>
              <h3 className="text-lg sm:text-2xl font-extrabold text-[#1e4634]">Shanta Assurance (Term Policy)</h3>
              <p className="text-xs sm:text-sm font-semibold text-[#7a8694]">Premium Illustration</p>
            </div>
            <button type="button" onClick={onClose} aria-label="Close illustration preview" className="rounded-full bg-[#f3f5f7] p-2 text-[#1c2b3a] hover:bg-[#fdeee3] cursor-pointer">
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="space-y-2">
            {rows.map(([label, value]) => (
              <div key={label} className="flex items-baseline justify-between gap-4 text-sm">
                <span className="font-semibold text-[#7a8694]">{label}</span>
                <span className="text-right font-bold text-[#1c2b3a]">{value}</span>
              </div>
            ))}
          </div>

          <div className="space-y-2 border-t border-[#eef1f3] pt-4">
            <div className="flex items-baseline justify-between gap-4 text-sm">
              <span className="font-semibold text-[#7a8694]">Health Assurance Premium</span>
              <span className="font-bold text-[#1c2b3a]">{tk(data.breakdown.health)}</span>
            </div>
            <div className="flex items-baseline justify-between gap-4 text-sm">
              <span className="font-semibold text-[#7a8694]">AcciShield Premium</span>
              <span className="font-bold text-[#1c2b3a]">{tk(data.breakdown.acciShield)}</span>
            </div>
            <div className="flex items-baseline justify-between gap-4 text-sm">
              <span className="font-semibold text-[#7a8694]">Telemedicine Fee</span>
              <span className="font-bold text-[#1c2b3a]">{tk(data.breakdown.telemedicine)}</span>
            </div>
            <div className="flex items-baseline justify-between gap-4 rounded-[14px] bg-[#eef2d6] px-4 py-3">
              <span className="text-sm font-bold text-[#1c2b3a]">Total Payable Amount</span>
              <span className="text-xl font-extrabold text-[#1e4634]">{tk(data.breakdown.total)}</span>
            </div>
          </div>

          <div className="space-y-2">
            <h4 className="text-sm font-extrabold text-[#1e4634]">Benefits</h4>
            <ul className="list-inside list-disc space-y-1 text-sm text-[#1c2b3a]">
              {termBenefits(data.option).map(b => <li key={b}>{b}</li>)}
            </ul>
          </div>

          <div className="space-y-2">
            <h4 className="text-sm font-extrabold text-[#1e4634]">AcciShield Coverage: Tk 1,00,000</h4>
            <div className="divide-y divide-[#eef1f3] rounded-[14px] border-[1.5px] border-[#eef1f3] px-4">
              {ACCISHIELD_BENEFITS.map(benefit => (
                <div key={benefit.code} className="flex items-baseline justify-between gap-4 py-2.5">
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-[#1c2b3a]">{benefit.code} <span className="font-semibold text-[#7a8694]">({benefit.name})</span></p>
                    <p className="text-xs font-medium text-[#7a8694]">{benefit.meaning}</p>
                  </div>
                  <span className="shrink-0 text-sm font-extrabold text-[#1e4634]">{benefit.amountLabel}</span>
                </div>
              ))}
            </div>
            <p className="text-[11px] font-medium text-[#7a8694]">{ACCISHIELD_NOTE}</p>
          </div>

          <div className="space-y-2">
            <p className="text-[11px] font-medium text-[#7a8694]">This is a sample premium illustration. Final premium and benefits are subject to policy terms and underwriting. Premium: {formatCurrency(data.breakdown.total)} per {data.policyTerm === 'Yearly' ? 'year' : 'half year'}.</p>
          </div>

          <div className="flex flex-col sm:flex-row gap-3">
            <button type="button" disabled={busy} onClick={download} className="flex flex-1 items-center justify-center gap-2 rounded-[14px] bg-[linear-gradient(90deg,#9a8f1d,#b3a50f)] px-5 py-3.5 text-sm font-bold text-white hover:opacity-95 disabled:opacity-50 cursor-pointer">
              <Download className="h-4 w-4" /> Download PDF
            </button>
            <button type="button" disabled={busy} onClick={share} className="flex flex-1 items-center justify-center gap-2 rounded-[14px] border-[1.5px] border-[#f37021] bg-white px-5 py-3.5 text-sm font-bold text-[#f37021] hover:bg-[#fff6ee] disabled:opacity-50 cursor-pointer">
              <Share2 className="h-4 w-4" /> Share
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
