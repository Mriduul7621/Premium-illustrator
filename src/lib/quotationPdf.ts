import jsPDFModule from 'jspdf';
import { autoTable, type UserOptions } from 'jspdf-autotable';
import { formatDateDMY, formatDateObjDMY } from './dateFormat';
import { buildQuotationModel, quoteMoney, type CiConditionEntry, type CiRiderSchedule, type QuotationOptions, type QuotePolicy, type QuoteTable } from './quotationModel';
import type { ComboQuotation, ComboRow } from './comboQuotation';

// Vite unwraps the jsPDF UMD default to the constructor; Node (tests) hands
// back the module object. Accept both so the PDF can be generated in tests.
const jsPDF = ((jsPDFModule as { jsPDF?: unknown }).jsPDF ?? jsPDFModule) as typeof jsPDFModule;
type JsPdfDocument = InstanceType<typeof jsPDFModule>;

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
export async function createQuotationPdf(options: QuotationOptions, generatedAt = new Date()): Promise<JsPdfDocument> {
  const model = buildQuotationModel(options);
  const pdf = new jsPDF({ unit: 'mm', format: 'a4', compress: true, putOnlyUsedFonts: true });
  pdf.setProperties({ title: 'Personalized insurance quotation | PremiumPulse', subject: model.combo ? model.combo.title : model.policies.map(policy => policy.title).join(' + '), author: 'PremiumPulse', creator: 'PremiumPulse quotation engine' });
  const issueDate = model.input.issueDate || model.input.purchaseDate || generatedAt.toISOString().slice(0, 10);
  const reference = `PP-${generatedAt.toISOString().replace(/[-:TZ.]/g, '').slice(0, 14)}`;
  const isCombo = Boolean(model.combo);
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
    // No logo on illustration PDFs (Mahadi 2026-12-30); combo sheet keeps its own header.
    text('PREMIUMPULSE  /  PERSONALIZED ILLUSTRATION', LEFT, 16, 7.4, MUTED, true);
    text('UNOFFICIAL SAMPLE - NOT A CONTRACT', LEFT, 22, 7.3, INK, true);
    text(`Issue date: ${formatDateDMY(issueDate)}   |   ${reference}`, LEFT, 28, 7, MUTED);
    pdf.setDrawColor(LINE);
    pdf.line(LEFT, 35, 194, 35);
    if (activePolicy) text(activePolicy, LEFT, 41, 7.2, MUTED);
  };
  function newPage() { pdf.addPage(); header(); y = isCombo ? 40 : 49; }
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
    y = (pdf as JsPdfDocument & { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 3;
    if (block.note) paragraph(block.note, 7.8);
  }

  // Helvetica remains selectable for all report content. Bengali text - customer
  // details and rider condition names - uses browser shaping with a bundled OFL
  // font (no remote font service required).
  const personalDetails = [model.input.name || 'Valued customer', model.input.phone, model.input.email].filter(Boolean) as string[];
  const needsShapedText = personalDetails.some(value => /[^\x20-\x7e]/.test(value)) || Boolean(model.ciSchedule) || Boolean(model.combo && model.combo.clientRows.some(row => /[^\x20-\x7e]/.test(row.value)));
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

  // ---- Combo document: renders the combo preview as-is (same content,
  // order and layout structure), from the shared combo model. No
  // year-by-year, separate-policy, breakdown, notes or appendix pages.
  // Combo palette = the Shanta paper palette of the non-combo PDF (deep
  // green / cream / olive) with the brand orange as the headline accent;
  // the combo preview uses the same hexes so preview and PDF match.
  const DEEP = INK; // #193b37 deep green
  const DEEP_CARD = '#1e5546';
  const ORANGE = '#f37021';
  const OLIVE = '#978c21';
  const OLIVE_DARK = '#7d7418';
  const CREAM = '#f7f5f0';
  const ON_DEEP_MUTED = '#c3d0bf';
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
    const valueWidth = row.value ? Math.min(66, Math.max(30, row.value.length * size * 0.21)) : 0;
    const lines = wrapLines(row.label, width - valueWidth - 4, size);
    const valueLines = row.value ? wrapLines(row.value, valueWidth, size, boldValue) : [];
    const height = Math.max(lines.length, valueLines.length, 1) * size * 0.43 + 1.6;
    room(height);
    lines.forEach((line, i) => text(line, x, y + size * 0.36 + i * size * 0.43, size, color));
    valueLines.forEach((line, i) => rightText(line, x + width, y + size * 0.36 + i * size * 0.43, size, INK, boldValue));
    y += height;
    pdf.setDrawColor(LINE);
    pdf.setLineWidth(0.2);
    pdf.line(x, y - 0.8, x + width, y - 0.8);
  }
  // Diagonal DRAFT watermark on every combo page (Mahadi 2026-12-30),
  // drawn in the footer pass so it sits over the sheet, light.
  function draftWatermark() {
    try {
      const gs = new (pdf as unknown as { GState: new (o: object) => object }).GState({ opacity: 0.13 });
      (pdf as unknown as { setGState: (g: object) => void }).setGState(gs);
      pdf.setFont('helvetica', 'bold'); pdf.setFontSize(104); pdf.setTextColor(OLIVE);
      pdf.text('DRAFT', 105, 175, { align: 'center', angle: 32 });
      const gs2 = new (pdf as unknown as { GState: new (o: object) => object }).GState({ opacity: 1 });
      (pdf as unknown as { setGState: (g: object) => void }).setGState(gs2);
    } catch { /* watermark optional */ }
  }
  function comboHeader() {
    const pageNumber = pdf.getCurrentPageInfo().pageNumber;
    if (headedPages.has(pageNumber)) return;
    headedPages.add(pageNumber);
    // Same combo layout, sample-sheet colours (Mahadi 2026-12-30):
    // peach letterhead band, olive rule, light-green Sample badge. No logo.
    pdf.setFillColor('#fdf1e7');
    pdf.rect(LEFT, 8, WIDTH, 22, 'F');
    pdf.setDrawColor('#e8d9c8');
    pdf.setLineWidth(0.2);
    pdf.rect(LEFT, 8, WIDTH, 22, 'D');
    text('Illustration', LEFT + 4, 19, 16, '#17233b', true);
    text('COMBO PACKAGE', LEFT + 4, 25.5, 7.5, OLIVE, true);
    pdf.setFillColor('#eef3d8');
    pdf.rect(LEFT + WIDTH - 62, 11, 58, 8, 'F');
    rightText('UNOFFICIAL SAMPLE ILLUSTRATION', 190, 16.4, 7.4, OLIVE_DARK, true);
    rightText(`Date: ${formatDateDMY(issueDate)}`, 190, 25.5, 7.5, MUTED);
    pdf.setFillColor(OLIVE);
    pdf.rect(LEFT, 30, WIDTH, 1.1, 'F');
  }
  function renderCombo(combo: ComboQuotation) {
    header = comboHeader;
    header();
    y = 38;
    // Title banner + policy term
    const titleLines = wrapLines(combo.title.toUpperCase(), 126, 12.5, true);
    const bannerHeight = Math.max(20, 12 + titleLines.length * 5.4);
    room(bannerHeight + 4);
    pdf.setFillColor(DEEP);
    pdf.roundedRect(LEFT, y, WIDTH, bannerHeight, 2, 2, 'F');
    text('PROPOSAL QUOTATION STATEMENT', LEFT + 5, y + 6, 7, ORANGE, true);
    titleLines.forEach((line, i) => text(line, LEFT + 5, y + 12.5 + i * 5.4, 12.5, CREAM, true));
    pdf.setDrawColor(OLIVE);
    pdf.setLineWidth(0.4);
    pdf.roundedRect(152, y + 4, 38, bannerHeight - 8, 1.5, 1.5, 'D');
    pdf.setLineWidth(0.2);
    rightText('POLICY TERM', 186, y + 10, 6.5, ON_DEEP_MUTED, true);
    rightText(`${combo.term} Years`, 186, y + 16.5, 11, ORANGE, true);
    y += bannerHeight + 5;

    // Client profile + policy parameters grids, side by side
    const colWidth = (WIDTH - 5) / 2;
    const gridRows = Math.max(combo.clientRows.length, combo.parameterRows.length);
    const gridHeight = 10 + gridRows * 9.5;
    room(gridHeight + 4);
    const gridTop = y;
    const grid = (x: number, title: string, rows: ComboRow[]) => {
      pdf.setFillColor('#ffffff');
      pdf.roundedRect(x, gridTop, colWidth, gridHeight, 2, 2, 'F');
      pdf.setDrawColor(LINE);
      pdf.roundedRect(x, gridTop, colWidth, gridHeight, 2, 2, 'D');
      text(title, x + 4, gridTop + 6, 7.5, OLIVE_DARK, true);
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
        pdf.setFillColor(DEEP);
        pdf.roundedRect(LEFT, top, WIDTH, 50, 2.5, 2.5, 'F');
        text(section.badge, LEFT + 5, top + 7, 7.5, ORANGE, true);
        rightText(section.termLabel, 189, top + 7, 7.5, ON_DEEP_MUTED, true);
        centerText(section.headlineLabel, top + 15, 8, ON_DEEP_MUTED, true);
        centerText(section.headlineSubLabel, top + 20, 6.8, OLIVE, true);
        centerText(section.headlineValue, top + 29, 19, ORANGE, true);
        const cardWidth = (WIDTH - 13) / 2;
        section.cards.forEach((card, i) => {
          const x = LEFT + 5 + i * (cardWidth + 3);
          pdf.setFillColor(DEEP_CARD);
          pdf.roundedRect(x, top + 34, cardWidth, 13, 1.5, 1.5, 'F');
          const titleLines = wrapLines(card.title, cardWidth - 34, 7, true).slice(0, 2);
          titleLines.forEach((line, j) => text(line, x + 3, top + 38 + j * 3.2, 7, CREAM, true));
          const subtitleTop = top + 38 + titleLines.length * 3.2 + 1.2;
          wrapLines(card.subtitle, cardWidth - 34, 6.5)
            .slice(0, subtitleTop + 3 > top + 46.5 ? 1 : 2)
            .forEach((line, j) => text(line, x + 3, subtitleTop + j * 3, 6.5, ON_DEEP_MUTED));
          rightText(card.value, x + cardWidth - 3, top + 42, 10, '#ffffff', true);
        });
        y = top + 55;
      } else if (section.kind === 'cards') {
        room(14);
        text(section.badge, LEFT, y + 4, 7, OLIVE_DARK, true);
        text(section.title, LEFT, y + 10, 11, INK, true);
        rightText(section.termLabel, 194, y + 10, 7.5, MUTED, true);
        y += 14;
        const cardWidth = (WIDTH - 8) / 3;
        const cardHeight = 34;
        room(cardHeight + 4);
        const top = y;
        section.cards.forEach((card, i) => {
          const x = LEFT + i * (cardWidth + 4);
          pdf.setFillColor(card.dark ? DEEP : '#ffffff');
          pdf.roundedRect(x, top, cardWidth, cardHeight, 2, 2, 'F');
          pdf.setDrawColor(LINE);
          pdf.roundedRect(x, top, cardWidth, cardHeight, 2, 2, 'D');
          text(card.kicker, x + 3.5, top + 5.5, 6.5, card.dark ? ON_DEEP_MUTED : MUTED, true);
          rightText(card.badge.toUpperCase(), x + cardWidth - 3.5, top + 5.5, 6.5, card.dark ? ORANGE : OLIVE_DARK, true);
          wrapLines(card.title, cardWidth - 7, 8, true).slice(0, 2)
            .forEach((line, j) => text(line, x + 3.5, top + 10.5 + j * 3.6, 8, card.dark ? CREAM : INK, true));
          card.rows.forEach((row, j) => {
            const rowTop = top + 20 + j * 7.5;
            const labelLines = wrapLines(row.label, cardWidth - 7, 7);
            labelLines.slice(0, 2).forEach((line, k) =>
              text(line, x + 3.5, rowTop + k * 3, 7, card.dark ? ON_DEEP_MUTED : MUTED, j === 1));
            rightText(row.value, x + cardWidth - 3.5, rowTop + (labelLines.length > 1 ? 6.5 : 3.8),
              row.value.length > 20 ? 7.8 : j === 1 ? 9.5 : 8.5, card.dark && j === 1 ? ORANGE : card.dark ? CREAM : INK, true);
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
          pdf.setFillColor('#eef3d8');
          pdf.roundedRect(LEFT, top, WIDTH, headHeight, 2, 2, 'F');
          pdf.setFillColor(ORANGE);
          pdf.rect(LEFT, top, 1.6, headHeight, 'F');
          pdf.setDrawColor('#e8d9c8');
          pdf.roundedRect(LEFT, top, WIDTH, headHeight, 2, 2, 'D');
          titleLines.forEach((line, i) => text(line, LEFT + 4, top + 6 + i * 4, 9, INK, true));
          subLines.forEach((line, i) => text(line, LEFT + 4, top + 7 + titleLines.length * 4 + i * 3.6, 7.8, MUTED));
          rightText(block.value, 190, top + headHeight / 2 + 2, block.value.length > 20 ? 10 : 12, INK, true);
          y = top + headHeight + 2;
          for (const group of block.groups ?? []) {
            room(9);
            text(group.heading, LEFT + 4, y + 4, 7.5, INK, true);
            if (group.badge) rightText(group.badge, 190, y + 4, 7, OLIVE_DARK, true);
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
            text(i === 0 ? '•' : ' ', LEFT + 1, y + 3, 8, OLIVE_DARK);
            text(line, LEFT + 6, y + 3, 8, MUTED);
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

  /**
   * SDPP one-page sheet (Mahadi 2026-12-30): same clean sample-sheet
   * design as the standard illustration. No surrender / stop-premium
   * section, no year-by-year schedule or appendix pages for SDPP.
   */
  function sdppOnePage(policy: QuotePolicy, index: number) {
    // Clean one-page SDPP sheet, same design language as the Endowment
    // illustration (Mahadi 2026-12-30): peach header, proposer grid,
    // YOU PAY / estimated maturity hero, full-width benefit rows.
    // DRAFT watermark, no logo. Figures unchanged from the model.
    const detail = policy.sdpp;
    if (!detail) throw new Error('SDPP quotation detail is missing. Please recalculate.');
    const input = model.input;
    headedPages.add(pdf.getCurrentPageInfo().pageNumber);
    text('Shanta Life Insurance PLC - Illustration - Sample', LEFT, 10, 7, MUTED);
    rightText(formatDateDMY(issueDate), LEFT + WIDTH, 10, 7, MUTED);
    pdf.setFillColor('#fdf1e7'); pdf.rect(LEFT, 13, WIDTH, 24, 'F');
    pdf.setDrawColor('#e8d9c8'); pdf.rect(LEFT, 13, WIDTH, 24, 'D');
    text('Illustration', LEFT + 4, 24, 20, '#17233b', true);
    text(`SDPP ${detail.plan} PLAN`, LEFT + 4, 30.5, 8, '#978c21', true);
    pdf.setFillColor('#eef3d8'); pdf.rect(LEFT + WIDTH - 28, 16, 24, 8, 'F');
    text('Sample', LEFT + WIDTH - 22, 21.6, 9, '#978c21', true);
    rightText(formatDateDMY(issueDate), LEFT + WIDTH - 4, 29, 7.5, MUTED);
    pdf.setFillColor('#978c21'); pdf.rect(LEFT, 37, WIDTH, 1.1, 'F');
    try {
      const gs = new (pdf as unknown as { GState: new (o: object) => object }).GState({ opacity: 0.13 });
      (pdf as unknown as { setGState: (g: object) => void }).setGState(gs);
      pdf.setFont('helvetica', 'bold'); pdf.setFontSize(104); pdf.setTextColor('#978c21');
      pdf.text('DRAFT', 105, 175, { align: 'center', angle: 32 });
      const gs2 = new (pdf as unknown as { GState: new (o: object) => object }).GState({ opacity: 1 });
      (pdf as unknown as { setGState: (g: object) => void }).setGState(gs2);
    } catch { /* watermark optional */ }
    y = 43;
    const sumAssured = typeof detail.sumAssured === 'number' ? tk(quoteMoney(detail.sumAssured)) : tk(String(detail.sumAssured));
    const summary: [string, string][] = [
      ['Proposer', input.name?.trim() || 'Valued customer'],
      ['Age / Gender', `${detail.age} years / ${input.gender}`],
      ['Plan', `SDPP ${detail.plan} Plan`],
      ['Term', `${input.term} Years`],
      ['Payment Mode', policy.mode],
      ['Sum Assured', sumAssured],
    ];
    summary.forEach((row, i) => {
      const x = LEFT + (i % 2) * (WIDTH / 2);
      const top = y + Math.floor(i / 2) * 10;
      text(row[0], x, top, 7.5, MUTED);
      if (/[^\x20-\x7e]/.test(row[1])) shapedLine(row[1], x, WIDTH / 2 - 4, 9.5, top + 1, true);
      else text(wrapLines(row[1], WIDTH / 2 - 4, 9.5, true)[0] ?? '', x, top + 4.6, 9.5, INK, true);
    });
    y += 32;
    const gap = 4; const boxW = (WIDTH - gap) / 2; const top = y;
    const suffix = policy.mode === 'Monthly' ? ' / month' : policy.mode === 'Quarterly' ? ' / quarter' : policy.mode === 'Half-yearly' ? ' / half-year' : policy.mode === 'Yearly' ? ' / year' : ' one-time';
    pdf.setFillColor('#17453a'); pdf.rect(LEFT, top, boxW, 19, 'F');
    text('YOU PAY', LEFT + 4, top + 5, 7.5, '#ffffff', true);
    text(`${tk(quoteMoney(policy.premium))}${suffix}`, LEFT + 4, top + 12, 14, '#ffffff', true);
    text(`Total payable over ${input.term} yrs: ${tk(quoteMoney(policy.totalPaid))}`, LEFT + 4, top + 16.8, 7.5, '#d7e5dc');
    pdf.setFillColor('#ffffff'); pdf.rect(LEFT + boxW + gap, top, boxW, 19, 'F');
    pdf.setDrawColor('#e8d9c8'); pdf.rect(LEFT + boxW + gap, top, boxW, 19, 'D');
    text('ESTIMATED MATURITY', LEFT + boxW + gap + 4, top + 5, 7.5, MUTED, true);
    const range = `${tk(quoteMoney(detail.maturityLower))} - ${tk(quoteMoney(detail.maturityHigher))}`;
    let rangeSize = 12.5;
    pdf.setFont('helvetica', 'bold'); pdf.setFontSize(rangeSize);
    while (rangeSize > 8 && pdf.getTextWidth(range) > boxW - 8) { rangeSize -= 0.5; pdf.setFontSize(rangeSize); }
    text(range, LEFT + boxW + gap + 4, top + 12, rangeSize, '#f37021', true);
    text(`At ${detail.lowerRate}% - ${detail.higherRate}% crediting rate, not guaranteed`, LEFT + boxW + gap + 4, top + 16.8, 7.5, MUTED);
    y = top + 22;
    const breakdown = policy.summary.find(block => block.title === 'Premium breakdown');
    if (breakdown) sampleSection('Premium Breakdown', breakdown.rows.map(row => [
      row[0] === 'Total' ? `Total payable (${policy.mode})` : row[0], row[1],
    ]), true);
    sampleSection(policy.benefits.survival.title, policy.benefits.survival.rows);
    if (policy.benefits.uncertainties) sampleSection(policy.benefits.uncertainties.title, policy.benefits.uncertainties.rows);
    sampleSection(policy.benefits.death.title, policy.benefits.death.rows);
    room(18);
    pdf.setFillColor('#fdf1e7'); pdf.rect(LEFT, y, WIDTH, 15, 'F');
    pdf.setDrawColor('#e8d9c8'); pdf.rect(LEFT, y, WIDTH, 15, 'D');
    text('Your Agent / RO', LEFT + 4, y + 5, 7.5, MUTED, true);
    text('Relationship Officer (RO)', LEFT + 4, y + 11, 9.5, INK, true);
    y += 18;
    pdf.setDrawColor(LINE); pdf.line(LEFT, y, LEFT + WIDTH, y); y += 4;
    text('Sample illustration - maturity values are estimates, not guaranteed, and subject to official verification and policy terms.', LEFT, y, 6.8, MUTED);
    y += 4;
    void index;
  }

  // ---- Sample-sheet illustration (Mahadi 2026-12-30): standard
  // single-policy PDF + preview use this exact sheet design — peach
  // header, summary grid, YOU PAY / covered hero,
  // Premium Breakdown, 1 Survival, 2 Uncertainties, 3 Death, Other
  // Payment Frequencies, agent box. Figures come unchanged from the
  // quotation model; only BDT -> Tk display wording changes.
  const tk = (value: string) => value.replace(/BDT /g, 'Tk ');
  function sampleSection(title: string, rows: string[][], totalLast = false) {
    room(10 + rows.length * 5.2);
    pdf.setFillColor('#eef3d8'); pdf.rect(LEFT, y, WIDTH, 7, 'F');
    pdf.setFillColor('#f37021'); pdf.rect(LEFT, y, 1.6, 7, 'F');
    text(title, LEFT + 4, y + 4.9, 10, '#193b37', true);
    y += 11;
    rows.forEach((row, i) => {
      const isTotal = totalLast && i === rows.length - 1;
      // Long values (e.g. natural death benefit wording) wrap inside a
      // fixed right column — never across the label.
      const valueLines = wrapLines(tk(row[1] ?? ''), 64, 8.6, true);
      const label = wrapLines(tk(row[0]), WIDTH - 72, 8.6, isTotal);
      if (isTotal) { pdf.setFillColor('#fdf1e7'); pdf.rect(LEFT, y - 3.4, WIDTH, Math.max(6, Math.max(label.length, valueLines.length) * 3.6 + 2.2), 'F'); }
      label.forEach((line, j) => text(line, LEFT + 2, y + j * 3.6, 8.6, isTotal ? INK : '#475569', isTotal));
      valueLines.forEach((line, j) => rightText(line, LEFT + WIDTH - 2, y + j * 3.6, 8.6, isTotal ? '#f37021' : INK, true));
      y += Math.max(5.2, Math.max(label.length, valueLines.length) * 3.6 + 1.6);
      pdf.setDrawColor('#e8e2d9'); pdf.setLineWidth(0.15); pdf.line(LEFT, y - 1.4, LEFT + WIDTH, y - 1.4);
    });
    y += 2.6;
  }
  function sampleSheet(policy: QuotePolicy) {
    headedPages.add(pdf.getCurrentPageInfo().pageNumber);
    text('Shanta Life Insurance PLC - Illustration - Sample', LEFT, 10, 7, MUTED);
    rightText(formatDateDMY(issueDate), LEFT + WIDTH, 10, 7, MUTED);
    pdf.setFillColor('#fdf1e7'); pdf.rect(LEFT, 13, WIDTH, 24, 'F');
    pdf.setDrawColor('#e8d9c8'); pdf.rect(LEFT, 13, WIDTH, 24, 'D');
    text('Illustration', LEFT + 4, 24, 20, '#17233b', true);
    text(policy.title.toUpperCase(), LEFT + 4, 30.5, 8, '#978c21', true);
    pdf.setFillColor('#eef3d8'); pdf.rect(LEFT + WIDTH - 28, 16, 24, 8, 'F');
    text('Sample', LEFT + WIDTH - 22, 21.6, 9, '#978c21', true);
    rightText(formatDateDMY(issueDate), LEFT + WIDTH - 4, 29, 7.5, MUTED);
    pdf.setFillColor('#978c21'); pdf.rect(LEFT, 37, WIDTH, 1.1, 'F');
    // Diagonal DRAFT watermark, light, behind the sections. No logo (Mahadi 2026-12-30).
    try {
      const gs = new (pdf as unknown as { GState: new (o: object) => object }).GState({ opacity: 0.13 });
      (pdf as unknown as { setGState: (g: object) => void }).setGState(gs);
      pdf.setFont('helvetica', 'bold'); pdf.setFontSize(104); pdf.setTextColor('#978c21');
      pdf.text('DRAFT', 105, 175, { align: 'center', angle: 32 });
      const gs2 = new (pdf as unknown as { GState: new (o: object) => object }).GState({ opacity: 1 });
      (pdf as unknown as { setGState: (g: object) => void }).setGState(gs2);
    } catch { /* watermark optional */ }
    y = 43;
    const summary: [string, string][] = [
      ['Proposer', model.input.name?.trim() || 'Valued customer'],
      ['Age / Gender', `${model.input.age} years / ${model.input.gender}`],
      ['Plan', policy.title],
      ['Term', `${model.input.term} Years`],
      ['Payment Mode', policy.mode],
      ['Sum Assured', tk(quoteMoney(policy.coverage))],
    ];
    summary.forEach((row, i) => {
      const x = LEFT + (i % 2) * (WIDTH / 2);
      const top = y + Math.floor(i / 2) * 10;
      text(row[0], x, top, 7.5, MUTED);
      const val = /[^\x20-\x7e]/.test(row[1]) ? row[1] : wrapLines(row[1], WIDTH / 2 - 4, 9.5, true)[0];
      if (/[^\x20-\x7e]/.test(row[1])) shapedLine(row[1], x, WIDTH / 2 - 4, 9.5, top + 1, true);
      else text(val, x, top + 4.6, 9.5, INK, true);
    });
    y += 32;
    const gap = 4; const boxW = (WIDTH - gap) / 2; const top = y;
    const suffix = policy.mode === 'Monthly' ? ' / month' : policy.mode === 'Quarterly' ? ' / quarter' : policy.mode === 'Half-yearly' ? ' / half-year' : policy.mode === 'Yearly' ? ' / year' : ' one-time';
    pdf.setFillColor('#17453a'); pdf.rect(LEFT, top, boxW, 19, 'F');
    text('YOU PAY', LEFT + 4, top + 5, 7.5, '#ffffff', true);
    text(`${tk(quoteMoney(policy.premium))}${suffix}`, LEFT + 4, top + 12, 14, '#ffffff', true);
    text(`Total payable over ${model.input.term} yrs: ${tk(quoteMoney(policy.totalPaid))}`, LEFT + 4, top + 16.8, 7.5, '#d7e5dc');
    pdf.setFillColor('#ffffff'); pdf.rect(LEFT + boxW + gap, top, boxW, 19, 'F');
    pdf.setDrawColor('#e8d9c8'); pdf.rect(LEFT + boxW + gap, top, boxW, 19, 'D');
    text('YOU ARE COVERED FOR', LEFT + boxW + gap + 4, top + 5, 7.5, MUTED, true);
    text(tk(quoteMoney(policy.coverage)), LEFT + boxW + gap + 4, top + 12, 14, '#f37021', true);
    text('Sum Assured', LEFT + boxW + gap + 4, top + 16.8, 7.5, MUTED);
    y = top + 22;
    const breakdown = policy.summary.find(block => block.title === 'Premium breakdown');
    if (breakdown) sampleSection('Premium Breakdown', breakdown.rows.map(row => [
      row[0] === 'Total payable' ? `Total payable (${policy.mode})` : row[0], row[1],
    ]), true);
    sampleSection(policy.benefits.survival.title, policy.benefits.survival.rows);
    if (policy.benefits.uncertainties) sampleSection(policy.benefits.uncertainties.title, policy.benefits.uncertainties.rows);
    sampleSection(policy.benefits.death.title, policy.benefits.death.rows);
    const frequencies = policy.schedules.find(block => block.title === 'Other payment frequencies');
    if (frequencies) sampleSection('Other Payment Frequencies', frequencies.rows);
    room(18);
    pdf.setFillColor('#fdf1e7'); pdf.rect(LEFT, y, WIDTH, 15, 'F');
    pdf.setDrawColor('#e8d9c8'); pdf.rect(LEFT, y, WIDTH, 15, 'D');
    text('Your Agent / RO', LEFT + 4, y + 5, 7.5, MUTED, true);
    text('Relationship Officer (RO)', LEFT + 4, y + 11, 9.5, INK, true);
    y += 18;
    pdf.setDrawColor(LINE); pdf.line(LEFT, y, LEFT + WIDTH, y); y += 4;
    text('Sample illustration - figures are indicative and subject to official verification and policy terms.', LEFT, y, 6.8, MUTED);
    rightText('Shanta Life Insurance PLC', LEFT + WIDTH, y, 6.8, MUTED, true);
    y += 4;
  }

  if (model.combo) {
    renderCombo(model.combo);
  } else model.policies.forEach((policy, index) => {
    activePolicy = model.policies.length > 1 ? `POLICY ${index + 1} OF ${model.policies.length}  /  SEPARATE POLICY OBLIGATION` : 'YOUR PERSONALIZED PLAN';
    if (index > 0) { if (policy.isSDPP) { pdf.addPage(); } else newPage(); }
    if (policy.isSDPP && policy.sdpp) { sdppOnePage(policy, index); return; }
    sampleSheet(policy);
    const valueSchedules = policy.schedules.filter(block => block.title !== 'Other payment frequencies');
    if (valueSchedules.length) {
      newPage();
      paragraph('Your policy, year by year', 18, INK, true);
      paragraph('All amounts in Bangladesh Taka (BDT). Projections are indicative, not a promise of returns.', 8.5);
      valueSchedules.forEach(table);
    }
  });
  if (!model.combo) {
    // Important information & next steps gets its own page, whole — never split
    // half on the year-by-year page and half on the next. A single SDPP policy
    // is exactly one page, so it carries its disclaimers in the page footnote
    // instead and gets no separate notes page.
    const singleSdpp = model.policies.length === 1 && model.policies[0].isSDPP;
    if (!singleSdpp) {
      if (model.policies.length > 1) activePolicy = '';
      newPage();
      heading('Important information & next steps');
      model.notes.forEach((note, index) => paragraph(`${index + 1}. ${note}`, 8));
    }
    // The rider condition list is an appendix: its own page, at the very end, only when selected.
    if (model.ciSchedule) ciAppendixPage(model.ciSchedule);
  }
  const pages = pdf.getNumberOfPages();
  for (let page = 1; page <= pages; page++) {
    pdf.setPage(page);
    // Combo DRAFT watermark over the sheet (light), every page.
    if (isCombo) draftWatermark();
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
