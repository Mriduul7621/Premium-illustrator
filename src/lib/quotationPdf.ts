import jsPDF from 'jspdf';
import { autoTable, type UserOptions } from 'jspdf-autotable';
import { formatDateDMY, formatDateObjDMY } from './dateFormat';
import { buildQuotationModel, quoteMoney, type CiConditionEntry, type CiRiderSchedule, type QuotationOptions, type QuoteBenefitPart, type QuotePolicy, type QuoteTable } from './quotationModel';
import type { ComboQuotation, ComboRow } from './comboQuotation';

const INK = '#193b37';
const MUTED = '#64736f';
const ACCENT = '#708c46';
const PAPER = '#f3f6ef';
const ZEBRA = '#fafbf8';
const LINE = '#dce4da';
const LEFT = 16;
const WIDTH = 178;
const BOTTOM = 272;
// Rider condition appendix geometry. Widths are measured against the longest
// existing condition name, so every entry keeps one line and the full list of a
// rider stays on a single A4 page.
const CI_INDEX_X = LEFT + 1.5;
const CI_ENGLISH = { x: LEFT + 7, width: 92, size: 8 };
const CI_BENGALI = { x: LEFT + 104, width: 72, size: 7.4, scale: 3, lineHeight: 1.5 };
const CI_ROW_PAD = 0.7;

/** Purpose-built A4 report: real text and row-aware pagination, never a screenshot of the UI. */
export async function createQuotationPdf(options: QuotationOptions, generatedAt = new Date()): Promise<jsPDF> {
  const model = buildQuotationModel(options);
  const pdf = new jsPDF({ unit: 'mm', format: 'a4', compress: true, putOnlyUsedFonts: true });
  pdf.setProperties({ title: 'Personalized insurance quotation | PremiumPulse', subject: model.combo ? model.combo.title : model.policies.map(policy => policy.title).join(' + '), author: 'PremiumPulse', creator: 'PremiumPulse quotation engine' });
  const issueDate = model.input.issueDate || model.input.purchaseDate || generatedAt.toISOString().slice(0, 10);
  const reference = `PP-${generatedAt.toISOString().replace(/[-:TZ.]/g, '').slice(0, 14)}`;
  const logoResponse = await fetch('/shanta-life-logo.png');
  if (!logoResponse.ok) throw new Error('The quotation logo could not be loaded. Please retry when the app is fully loaded.');
  const logo = new Uint8Array(await logoResponse.arrayBuffer());
  let y = 43;
  let activePolicy = '';
  const headedPages = new Set<number>();

  function text(value: string, x: number, top: number, size = 9, color = INK, bold = false) {
    pdf.setFont('helvetica', bold ? 'bold' : 'normal');
    pdf.setFontSize(size);
    pdf.setTextColor(color);
    pdf.text(value, x, top);
  }
  let header = function header() {
    const pageNumber = pdf.getCurrentPageInfo().pageNumber;
    if (headedPages.has(pageNumber)) return;
    headedPages.add(pageNumber);
    pdf.setFillColor(ACCENT);
    pdf.rect(0, 0, 210, 2, 'F');
    const image = pdf.getImageProperties(logo);
    pdf.addImage(logo, 'PNG', LEFT, 12, 33, 33 * image.height / image.width, 'shanta-logo');
    text('PREMIUMPULSE  /  PERSONALIZED ILLUSTRATION', 91, 16, 7.4, MUTED, true);
    text('UNOFFICIAL SAMPLE - NOT A CONTRACT', 91, 22, 7.3, INK, true);
    text(`Issue date: ${formatDateDMY(issueDate)}   |   ${reference}`, 91, 28, 7, MUTED);
    pdf.setDrawColor(LINE);
    pdf.line(LEFT, 35, 194, 35);
    if (activePolicy) text(activePolicy, LEFT, 41, 7.2, MUTED);
  };
  function newPage() { pdf.addPage(); header(); y = 49; }
  function room(height: number) { if (y + height > BOTTOM) newPage(); }
  function paragraph(value: string, size = 8.5, color = MUTED, bold = false, width = WIDTH) {
    pdf.setFont('helvetica', bold ? 'bold' : 'normal');
    pdf.setFontSize(size);
    const lines = pdf.splitTextToSize(value, width) as string[];
    const leading = size * 0.43;
    for (const line of lines) { room(leading); text(line, LEFT, y, size, color, bold); y += leading; }
    y += 1.3;
  }
  function heading(value: string) { room(20); y += 3; text(value, LEFT, y, 10, INK, true); y += 5; }
  function table(block: QuoteTable) {
    heading(block.title);
    if (block.subtitle) paragraph(block.subtitle, 8, MUTED);
    const settings: UserOptions = {
      startY: y, margin: { top: 49, right: LEFT, bottom: 25, left: LEFT }, tableWidth: WIDTH,
      head: [block.columns], body: block.rows,
      theme: 'plain', showHead: 'everyPage', rowPageBreak: 'avoid',
      styles: { font: 'helvetica', fontSize: 8.2, cellPadding: 1.8, textColor: INK, lineColor: LINE, lineWidth: { bottom: 0.15 }, overflow: 'linebreak' },
      headStyles: { fillColor: PAPER, textColor: INK, fontStyle: 'bold', fontSize: 7.6 },
      alternateRowStyles: { fillColor: ZEBRA },
      columnStyles: Object.fromEntries(block.columns.map((_, index) => [index, { halign: index === 0 ? 'left' : 'right' }])),
      willDrawPage: () => { if (pdf.getCurrentPageInfo().pageNumber > 1) header(); },
    };
    autoTable(pdf, settings);
    y = (pdf as jsPDF & { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 3;
    if (block.note) paragraph(block.note, 7.8);
  }

  // Helvetica remains selectable for all report content. Bengali text - customer
  // details and rider condition names - uses browser shaping with a bundled OFL
  // font (no remote font service required).
  const personalDetails = [model.input.name || 'Valued customer', model.input.phone, model.input.email].filter(Boolean) as string[];
  const needsShapedText = personalDetails.some(value => /[^\x20-\x7e]/.test(value)) || Boolean(model.ciSchedule) || Boolean(model.combo && /[^\x20-\x7e]/.test(model.combo.clientName));
  if (needsShapedText) {
    // Fetch bytes through the same-origin app cache. Font URL requests can carry
    // different Origin/Vary headers and miss a precached response when offline.
    const fontResponse = await fetch('/fonts/NotoSansBengali.ttf');
    if (!fontResponse.ok) throw new Error('The customer-name font could not be loaded. Please retry.');
    const font = new FontFace('QuotationBengali', await fontResponse.arrayBuffer());
    await font.load();
    document.fonts.add(font);
  }
  const shapedFont = (size: number, bold: boolean) => `${bold ? 700 : 400} ${size * 96 / 72}px QuotationBengali, sans-serif`;
  const shapedHeight = (size: number, lineHeight: number) => size * 96 / 72 * lineHeight * 25.4 / 96;
  let shapedMeasurer: CanvasRenderingContext2D | null = null;
  /** Grapheme-safe wrapping: Bengali conjuncts and user-entered characters are never split. */
  function shapedLines(value: string, widthMm: number, size: number, bold = false): string[] {
    if (!shapedMeasurer) shapedMeasurer = document.createElement('canvas').getContext('2d');
    if (!shapedMeasurer) throw new Error('Unable to measure the Bengali text in this quotation.');
    shapedMeasurer.font = shapedFont(size, bold);
    const maxWidth = widthMm * 96 / 25.4;
    const lines: string[] = [];
    let line = '';
    const segments = typeof Intl.Segmenter === 'function'
      ? Array.from(new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(value), part => part.segment)
      : Array.from(value);
    for (const segment of segments) {
      if (line && shapedMeasurer.measureText(line + segment).width > maxWidth) { lines.push(line); line = ''; }
      line += segment;
    }
    if (line) lines.push(line);
    return lines;
  }
  /** Rasterize one browser-shaped line at a fixed position; returns its height in mm. */
  function shapedLine(line: string, x: number, widthMm: number, size: number, top: number, bold = false, scale = 4, lineHeight = 1.7): number {
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Unable to render the Bengali text in this quotation.');
    const pixelHeight = size * 96 / 72 * lineHeight;
    canvas.width = Math.ceil(widthMm * 96 / 25.4 * scale);
    canvas.height = Math.ceil(pixelHeight * scale);
    context.scale(scale, scale);
    context.font = shapedFont(size, bold);
    context.fillStyle = INK;
    context.textBaseline = 'middle';
    context.fillText(line, 0, pixelHeight / 2);
    const mmHeight = pixelHeight * 25.4 / 96;
    pdf.addImage(canvas.toDataURL('image/png'), 'PNG', x, top, widthMm, mmHeight);
    return mmHeight;
  }
  function personalText(value: string, size: number, bold = false) {
    if (!/[^\x20-\x7e]/.test(value)) { paragraph(value, size, INK, bold); return; }
    for (const line of shapedLines(value, WIDTH, size, bold)) {
      const mmHeight = shapedHeight(size, 1.7);
      room(mmHeight);
      shapedLine(line, LEFT, WIDTH, size, y - size * 0.35, bold);
      y += mmHeight;
    }
    y += 2;
  }
  /** One condition per row: selectable Latin name plus the shaped Bengali name. */
  function ciRow(entry: CiConditionEntry, zebra: boolean) {
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(CI_ENGLISH.size);
    const englishLines = pdf.splitTextToSize(entry.english, CI_ENGLISH.width) as string[];
    const bengaliLines = shapedLines(entry.bengali, CI_BENGALI.width, CI_BENGALI.size);
    const englishHeight = englishLines.length * CI_ENGLISH.size * 0.43;
    const bengaliHeight = bengaliLines.length * shapedHeight(CI_BENGALI.size, CI_BENGALI.lineHeight);
    const rowHeight = Math.max(englishHeight, bengaliHeight) + CI_ROW_PAD * 2;
    room(rowHeight);
    if (zebra) { pdf.setFillColor(ZEBRA); pdf.rect(LEFT, y, WIDTH, rowHeight, 'F'); }
    const englishTop = y + (rowHeight - englishHeight) / 2 + CI_ENGLISH.size * 0.36;
    text(String(entry.index), CI_INDEX_X, englishTop, 7.4, MUTED);
    englishLines.forEach((line, index) => text(line, CI_ENGLISH.x, englishTop + index * CI_ENGLISH.size * 0.43, CI_ENGLISH.size, INK));
    const bengaliTop = y + (rowHeight - bengaliHeight) / 2;
    bengaliLines.forEach((line, index) => shapedLine(
      line, CI_BENGALI.x, CI_BENGALI.width, CI_BENGALI.size,
      bengaliTop + index * shapedHeight(CI_BENGALI.size, CI_BENGALI.lineHeight),
      false, CI_BENGALI.scale, CI_BENGALI.lineHeight,
    ));
    pdf.setDrawColor(LINE);
    pdf.line(LEFT, y + rowHeight, LEFT + WIDTH, y + rowHeight);
    y += rowHeight;
  }
  function ciColumnHeadings() {
    room(6);
    pdf.setFillColor(PAPER);
    pdf.rect(LEFT, y, WIDTH, 5, 'F');
    text('#', CI_INDEX_X, y + 3.4, 7, INK, true);
    text('COVERED CONDITION', CI_ENGLISH.x, y + 3.4, 7, INK, true);
    text('BENGALI NAME', CI_BENGALI.x, y + 3.4, 7, INK, true);
    y += 5.2;
  }
  /** Final appendix page: only the disease list of the rider the customer selected. */
  function ciAppendixPage(schedule: CiRiderSchedule) {
    activePolicy = 'CRITICAL ILLNESS RIDER  /  COVERED CONDITIONS';
    newPage();
    paragraph(schedule.riderName, 18, INK, true);
    paragraph(schedule.intro, 8.5);
    const classic = schedule.rider === 'classic';
    paragraph(`Covered disease list | ${classic ? '19 conditions' : '10 minor + 15 major conditions'}`, 9, MUTED, true);
    room(24);
    pdf.setFillColor(PAPER);
    pdf.roundedRect(LEFT, y, WIDTH, 17, 2, 2, 'F');
    text('RIDER COVERAGE', LEFT + 5, y + 6, 7, MUTED, true);
    text(schedule.coverage === undefined ? 'Not applicable' : quoteMoney(schedule.coverage), LEFT + 5, y + 13, 12.5, INK, true);
    text('CONDITIONS LISTED', 112, y + 6, 7, MUTED, true);
    text(String(schedule.groups.reduce((total, group) => total + group.entries.length, 0)), 112, y + 13, 12.5, INK, true);
    y += 20;
    if (schedule.coverageNote) paragraph(schedule.coverageNote, 8);
    schedule.groups.forEach((group, groupIndex) => {
      const patchHeading = classic ? '' : (groupIndex === 0 ? 'Minor critical illness | 10 conditions' : 'Major critical illness | 15 conditions');
      heading(patchHeading ? `${group.heading} | ${patchHeading}` : group.heading);
      const coverageLine = `CI coverage: ${schedule.coverage === undefined ? 'Not applicable' : quoteMoney(schedule.coverage)}.`;
      paragraph(classic ? group.benefit : `${coverageLine} ${group.benefit}`, 8);
      ciColumnHeadings();
      group.entries.forEach((entry, index) => ciRow(entry, index % 2 === 1));
    });
    y += 3;
    paragraph(schedule.note, 7.8);
  }

  /** Page-1 hero: the two numbers every customer asks about — what you pay
   * and what you are covered for — with the total payable small under the
   * premium. Same layout as the redesigned quotation preview. */
  function hero(policy: QuotePolicy) {
    const boxHeight = 26;
    const gap = 4;
    const boxWidth = (WIDTH - gap) / 2;
    room(boxHeight);
    const top = y;
    const tile = (x: number, label: string, value: string, small: string) => {
      pdf.setFillColor(PAPER);
      pdf.roundedRect(x, top, boxWidth, boxHeight, 2, 2, 'F');
      pdf.setDrawColor(ACCENT);
      pdf.setLineWidth(0.4);
      pdf.roundedRect(x, top, boxWidth, boxHeight, 2, 2, 'D');
      text(label, x + 5, top + 6, 7, MUTED, true);
      text(value, x + 5, top + 14.5, 15, INK, true);
      text(small, x + 5, top + 21, 7.5, MUTED);
    };
    tile(LEFT, `${policy.mode.toUpperCase()} PAYMENT`, quoteMoney(policy.premium),
      `Total payable over ${model.input.term} years: ${quoteMoney(policy.totalPaid)}`);
    tile(LEFT + boxWidth + gap,
      policy.isSDPP ? 'YOUR COVERAGE' : 'YOUR COVERAGE (SUM ASSURED)',
      quoteMoney(policy.coverage), 'The amount your family is protected for');
    y = top + boxHeight + 3;
  }
  /** One benefit part as a two-column table, in the preview's wording. */
  function benefitTable(part: QuoteBenefitPart): QuoteTable {
    return { title: part.title, subtitle: part.subtitle, columns: ['Benefit', 'Amount'], rows: part.rows, note: part.note };
  }

  // ---- Combo document: renders the combo preview as-is (same content,
  // order and layout structure), from the shared combo model. No
  // year-by-year, separate-policy, breakdown, notes or appendix pages.
  // Combo palette = the Shanta paper palette of the non-combo PDF (deep
  // green / cream / olive) with the brand orange as the headline accent;
  // the combo preview uses the same hexes so preview and PDF match.
  const DARK = INK; // deep green #193b37
  const DARK_CARD = '#24504a'; // lighter green card on the dark banners
  const BRAND = '#978c21'; // olive
  const ORANGE = '#F37021';
  const ON_DARK = '#d9e6da'; // cream-green text on deep green
  const ON_DARK_MUTED = '#a9c2b2';
  const CREAM = '#faf7ee';
  const BODY = '#55665f';
  function wrapLines(value: string, width: number, size: number, bold = false): string[] {
    pdf.setFont('helvetica', bold ? 'bold' : 'normal');
    pdf.setFontSize(size);
    return pdf.splitTextToSize(value, width) as string[];
  }
  function rightText(value: string, xRight: number, top: number, size = 9, color = INK, bold = false) {
    pdf.setFont('helvetica', bold ? 'bold' : 'normal');
    pdf.setFontSize(size);
    pdf.setTextColor(color);
    pdf.text(value, xRight, top, { align: 'right' });
  }
  function centerText(value: string, top: number, size = 9, color = INK, bold = false) {
    pdf.setFont('helvetica', bold ? 'bold' : 'normal');
    pdf.setFontSize(size);
    pdf.setTextColor(color);
    pdf.text(value, 105, top, { align: 'center' });
  }
  /** Label left (wrapped), value right; advances y. Value may be empty (note row). */
  function comboRow(row: ComboRow, x = LEFT, width = WIDTH, size = 8.2, color = INK, boldValue = true) {
    const valueWidth = row.value ? Math.min(62, Math.max(30, row.value.length * size * 0.21)) : 0;
    const lines = wrapLines(row.label, width - valueWidth - 4, size);
    const height = Math.max(lines.length * size * 0.43, size * 0.43) + 1.6;
    room(height);
    lines.forEach((line, i) => text(line, x, y + size * 0.36 + i * size * 0.43, size, color));
    if (row.value) rightText(row.value, x + width, y + size * 0.36, size, INK, boldValue);
    y += height;
    pdf.setDrawColor(LINE);
    pdf.line(x, y - 0.8, x + width, y - 0.8);
  }
  function comboHeader() {
    const pageNumber = pdf.getCurrentPageInfo().pageNumber;
    if (headedPages.has(pageNumber)) return;
    headedPages.add(pageNumber);
    pdf.setFillColor(ACCENT);
    pdf.rect(0, 0, 210, 2, 'F');
    const image = pdf.getImageProperties(logo);
    pdf.addImage(logo, 'PNG', LEFT, 10, 36, 36 * image.height / image.width, 'shanta-logo');
    rightText('UNOFFICIAL SAMPLE ILLUSTRATION', 194, 16, 7.4, BRAND, true);
    rightText(`Date: ${formatDateDMY(issueDate)}`, 194, 22, 7.5, MUTED);
    pdf.setDrawColor(LINE);
    pdf.setLineWidth(0.5);
    pdf.line(LEFT, 32, 194, 32);
    pdf.setLineWidth(0.2);
  }
  function renderCombo(combo: ComboQuotation) {
    header = comboHeader;
    header();
    y = 38;
    // Title banner + policy term
    const titleLines = wrapLines(combo.title.toUpperCase(), 128, 12.5, true);
    const bannerHeight = Math.max(20, 12 + titleLines.length * 5.4);
    room(bannerHeight + 4);
    pdf.setFillColor(DARK);
    pdf.roundedRect(LEFT, y, WIDTH, bannerHeight, 2, 2, 'F');
    text('PROPOSAL QUOTATION STATEMENT', LEFT + 5, y + 6, 7, BRAND, true);
    titleLines.forEach((line, i) => text(line, LEFT + 5, y + 12.5 + i * 5.4, 12.5, '#ffffff', true));
    pdf.setDrawColor(BRAND);
    pdf.roundedRect(152, y + 4, 38, bannerHeight - 8, 1.5, 1.5, 'D');
    rightText('POLICY TERM', 186, y + 10, 6.5, ON_DARK, true);
    rightText(`${combo.term} Years`, 186, y + 16.5, 11, ORANGE, true);
    y += bannerHeight + 5;

    // Client profile + policy parameters grids, side by side
    const colWidth = (WIDTH - 5) / 2;
    const gridRows = Math.max(combo.clientRows.length, combo.parameterRows.length);
    const gridHeight = 10 + gridRows * 9.5;
    room(gridHeight + 4);
    const gridTop = y;
    const grid = (x: number, title: string, rows: ComboRow[]) => {
      pdf.setFillColor(CREAM);
      pdf.roundedRect(x, gridTop, colWidth, gridHeight, 2, 2, 'F');
      pdf.setDrawColor(LINE);
      pdf.roundedRect(x, gridTop, colWidth, gridHeight, 2, 2, 'D');
      text(title, x + 4, gridTop + 6, 7.5, BRAND, true);
      pdf.line(x + 4, gridTop + 8, x + colWidth - 4, gridTop + 8);
      rows.forEach((row, i) => {
        const top = gridTop + 13 + i * 9.5;
        text(row.label.toUpperCase(), x + 4, top, 6.3, MUTED, true);
        if (/[^\x20-\x7e]/.test(row.value)) {
          shapedLines(row.value, colWidth - 8, 8.5, true).slice(0, 1)
            .forEach(line => shapedLine(line, x + 4, colWidth - 8, 8.5, top + 0.8, true));
        } else {
          const lines = wrapLines(row.value, colWidth - 8, 8.5, true);
          text(lines[0] ?? '', x + 4, top + 4.2, 8.5, INK, true);
        }
      });
    };
    grid(LEFT, 'CLIENT PROFILE DETAILS', combo.clientRows);
    grid(LEFT + colWidth + 5, 'POLICY PARAMETERS', combo.parameterRows);
    y = gridTop + gridHeight + 5;

    for (const section of combo.sections) {
      if (section.kind === 'banner') {
        room(52);
        const top = y;
        pdf.setFillColor(DARK);
        pdf.roundedRect(LEFT, top, WIDTH, 50, 2.5, 2.5, 'F');
        text(section.badge, LEFT + 5, top + 7, 7.5, BRAND, true);
        rightText(section.termLabel, 189, top + 7, 7.5, ON_DARK, true);
        centerText(section.headlineLabel, top + 15, 8, ON_DARK, true);
        centerText(section.headlineSubLabel, top + 20, 6.8, BRAND, true);
        centerText(section.headlineValue, top + 29, 19, ORANGE, true);
        const cardWidth = (WIDTH - 13) / 2;
        section.cards.forEach((card, i) => {
          const x = LEFT + 5 + i * (cardWidth + 3);
          pdf.setFillColor(DARK_CARD);
          pdf.roundedRect(x, top + 34, cardWidth, 13, 1.5, 1.5, 'F');
          wrapLines(card.title, cardWidth - 34, 7, true).slice(0, 2)
            .forEach((line, j) => text(line, x + 3, top + 38.5 + j * 3.2, 7, ON_DARK, true));
          wrapLines(card.subtitle, cardWidth - 34, 6.5).slice(0, 2)
            .forEach((line, j) => text(line, x + 3, top + 43 + j * 3, 6.5, ON_DARK_MUTED));
          rightText(card.value, x + cardWidth - 3, top + 42, 10, '#ffffff', true);
        });
        y = top + 55;
      } else if (section.kind === 'cards') {
        room(14);
        text(section.badge, LEFT, y + 4, 7, BRAND, true);
        text(section.title, LEFT, y + 10, 11, INK, true);
        rightText(section.termLabel, 194, y + 10, 7.5, MUTED, true);
        y += 14;
        const cardWidth = (WIDTH - 8) / 3;
        const cardHeight = 34;
        room(cardHeight + 4);
        const top = y;
        section.cards.forEach((card, i) => {
          const x = LEFT + i * (cardWidth + 4);
          pdf.setFillColor(card.dark ? DARK : '#ffffff');
          pdf.roundedRect(x, top, cardWidth, cardHeight, 2, 2, 'F');
          pdf.setDrawColor(LINE);
          pdf.roundedRect(x, top, cardWidth, cardHeight, 2, 2, 'D');
          text(card.kicker, x + 3.5, top + 5.5, 6.5, card.dark ? ON_DARK_MUTED : MUTED, true);
          rightText(card.badge.toUpperCase(), x + cardWidth - 3.5, top + 5.5, 6.5, BRAND, true);
          wrapLines(card.title, cardWidth - 7, 8, true).slice(0, 2)
            .forEach((line, j) => text(line, x + 3.5, top + 10.5 + j * 3.6, 8, card.dark ? '#ffffff' : INK, true));
          card.rows.forEach((row, j) => {
            const rowTop = top + 20 + j * 7.5;
            const labelLines = wrapLines(row.label, cardWidth - 7, 7);
            labelLines.slice(0, 2).forEach((line, k) =>
              text(line, x + 3.5, rowTop + k * 3, 7, card.dark ? (j === 1 ? BRAND : ON_DARK_MUTED) : MUTED, j === 1));
            rightText(row.value, x + cardWidth - 3.5, rowTop + (labelLines.length > 1 ? 6.5 : 3.8),
              row.value.length > 20 ? 7.8 : j === 1 ? 9.5 : 8.5, card.dark && j === 1 ? ORANGE : card.dark ? '#e6efe4' : INK, true);
          });
        });
        y = top + cardHeight + 5;
      } else if (section.kind === 'benefits') {
        room(16);
        text(section.title, LEFT, y + 5, 11, INK, true);
        text(section.subtitle, LEFT, y + 10.5, 8, MUTED);
        y += 15;
        for (const block of section.blocks) {
          const titleLines = wrapLines(block.title, 118, 9, true);
          const subLines = wrapLines(block.subtitle, 118, 7.8);
          const headHeight = 6 + titleLines.length * 4 + subLines.length * 3.6;
          room(headHeight + 2);
          const top = y;
          pdf.setFillColor(PAPER);
          pdf.roundedRect(LEFT, top, WIDTH, headHeight, 2, 2, 'F');
          pdf.setDrawColor(LINE);
          pdf.roundedRect(LEFT, top, WIDTH, headHeight, 2, 2, 'D');
          titleLines.forEach((line, i) => text(line, LEFT + 4, top + 6 + i * 4, 9, INK, true));
          subLines.forEach((line, i) => text(line, LEFT + 4, top + 7 + titleLines.length * 4 + i * 3.6, 7.8, BODY));
          rightText(block.value, 190, top + headHeight / 2 + 2, block.value.length > 20 ? 10 : 12, ['accumulated-maturity', 'tax-rebate', 'hospital-discount'].includes(block.id) ? BRAND : INK, true);
          y = top + headHeight + 2;
          for (const group of block.groups ?? []) {
            room(9);
            text(group.heading, LEFT + 4, y + 4, 7.5, INK, true);
            if (group.badge) rightText(group.badge, 190, y + 4, 7, BRAND, true);
            y += 7;
            group.rows.forEach(row => comboRow(row, LEFT + 4, WIDTH - 8));
            y += 2;
          }
          y += 3;
        }
      } else if (section.kind === 'notes') {
        room(14);
        text(section.title.toUpperCase(), LEFT, y + 5, 9, INK, true);
        y += 9;
        for (const bullet of section.bullets) {
          const lines = wrapLines(bullet, WIDTH - 6, 8);
          lines.forEach((line, i) => {
            room(3.8);
            text(i === 0 ? '•' : ' ', LEFT + 1, y + 3, 8, BODY);
            text(line, LEFT + 6, y + 3, 8, BODY);
            y += 3.8;
          });
          y += 1.2;
        }
        y += 4;
      } else {
        room(10);
        pdf.setDrawColor(LINE);
        pdf.line(LEFT, y + 2, 194, y + 2);
        centerText(section.text, y + 7, 7.5, MUTED);
        y += 10;
      }
    }
  }

  if (model.combo) {
    renderCombo(model.combo);
  } else model.policies.forEach((policy, index) => {
    activePolicy = model.policies.length > 1 ? `POLICY ${index + 1} OF ${model.policies.length}  /  SEPARATE POLICY OBLIGATION` : 'YOUR PERSONALIZED PLAN';
    if (index === 0) { header(); y = 48; } else newPage();
    paragraph(policy.title, 18, INK, true);
    y += 1;
    text('PREPARED FOR', LEFT, y, 7, MUTED, true); y += 6;
    personalText(model.input.name?.trim() || 'Valued customer', 12, true);
    if (index === 0) {
      const contact = [model.input.phone && `Phone: ${model.input.phone}`, model.input.email && `Email: ${model.input.email}`].filter(Boolean).join('    |    ');
      if (contact) personalText(contact, 8);
    }
    const dob = formatDateDMY(model.input.dob) || 'Not provided';
    paragraph(`Age: ${model.input.age} years    |    ${model.input.gender}    |    Date of birth: ${dob}`, 8);
    paragraph(`Policy term: ${model.input.term} years    |    Payment mode: ${policy.mode}${model.input.childAge !== undefined && policy.title.includes('Child') ? `    |    Child age: ${model.input.childAge} years` : ''}`, 8);
    hero(policy);
    table(benefitTable(policy.benefits.survival));
    if (policy.benefits.uncertainties) table(benefitTable(policy.benefits.uncertainties));
    table(benefitTable(policy.benefits.death));
    // No premium breakdown on page 1: with the hero and the full 3-part
    // benefits, the breakdown does not fit for SDPP and heavy rider cases
    // (it spilled onto its own near-empty page). The hero already shows the
    // per-payment premium and the total payable.
    if (policy.schedules.length) {
      newPage();
      paragraph('Your policy, year by year', 18, INK, true);
      paragraph('All amounts in Bangladesh Taka (BDT). Projections are indicative, not a promise of returns.', 8.5);
      policy.schedules.forEach(table);
    }
    // The premium breakdown gets its own page, after this policy's
    // year-by-year tables: the split (base premium + rider premiums +
    // total) for this policy only. For a combo each policy gets its own
    // breakdown page, so each policy's story stays together; the extra
    // pages are accepted. The header already names the policy (POLICY
    // 1 OF 2 / POLICY 2 OF 2), so the page needs no extra label.
    const breakdown = policy.summary.find(block => block.title === 'Premium breakdown');
    if (breakdown) {
      newPage();
      table(breakdown);
    }
  });
  // Important information & next steps gets its own page, whole — never split
  // half on the year-by-year page and half on the next.
  if (!model.combo) {
    if (model.policies.length > 1) activePolicy = '';
    newPage();
    heading('Important information & next steps');
    model.notes.forEach((note, index) => paragraph(`${index + 1}. ${note}`, 8));
  }
  // The rider condition list is an appendix: its own page, at the very end, only when selected.
  if (model.ciSchedule) ciAppendixPage(model.ciSchedule);
  const pages = pdf.getNumberOfPages();
  for (let page = 1; page <= pages; page++) {
    pdf.setPage(page);
    pdf.setDrawColor(LINE); pdf.line(LEFT, 279, 194, 279);
    text('PremiumPulse  |  Unofficial sample illustration  |  Not a contract', LEFT, 284, 7, MUTED);
    text(`${page} / ${pages}`, 183, 284, 7, MUTED);
    text(`Generated ${formatDateObjDMY(generatedAt)}  |  Verify with Shanta Life before purchase`, LEFT, 289, 6.5, MUTED);
  }
  return pdf;
}

export function quotationFilename(options: QuotationOptions, now = new Date()): string {
  const product = (options.selectedProduct?.productName || 'Plan').replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_+|_+$/g, '');
  return `${product}${options.isComboEnabled ? '_Combo' : ''}_Quotation_${now.toISOString().replace(/[-:]/g, '').slice(0, 15)}.pdf`;
}
