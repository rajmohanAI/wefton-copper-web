// ============================================================
// Wefton Copper — Shipping label PDF (WC-Issue-39, server only)
// Four labels to an A4 sheet, stacked full width: From on the left, To on
// the right. Labels share their dashed cut lines, so a sheet is cut with
// three straight cuts. Text and thin rules only (no logo or fills), with
// the brand's copper for the small headings. More than four orders run on
// to further sheets; unused slots on the last sheet stay blank.
// ============================================================
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage, type RGB } from 'pdf-lib';
import { pdfSafe } from '@/lib/invoicePdf';
import type { ShippingLabelData } from '@/lib/shippingLabel';

const PAGE_W = 595.28; // A4 portrait
const PAGE_H = 841.89;
const M = 22; // sheet margin, about 8 mm (inside every printer's safe area)
export const LABELS_PER_SHEET = 3;
const LABEL_W = PAGE_W - 2 * M;
const LABEL_H = (PAGE_H - 2 * M) / LABELS_PER_SHEET; // about 94 mm
const PAD = 16;

// All label text is pure black (Raja, 2026-12-02): prints cleanly on any printer.
const INK = rgb(0, 0, 0);
const MUTED = INK;
const COPPER = INK;
const BORDER = rgb(0.4, 0.4, 0.44);
const HEADING = 20;
const RULE = rgb(0.75, 0.75, 0.78);

const Y = (top: number) => PAGE_H - top;

function text(page: PDFPage, raw: string, x: number, top: number, font: PDFFont, size: number, color: RGB = INK) {
  page.drawText(pdfSafe(font, raw), { x, y: Y(top) - size * 0.8, font, size, color });
}

function textRight(page: PDFPage, raw: string, right: number, top: number, font: PDFFont, size: number, color: RGB = INK) {
  const s = pdfSafe(font, raw);
  page.drawText(s, { x: right - font.widthOfTextAtSize(s, size), y: Y(top) - size * 0.8, font, size, color });
}

function spaced(page: PDFPage, s: string, x: number, top: number, font: PDFFont, size: number, tracking: number, color: RGB) {
  let cx = x;
  for (const ch of s) {
    text(page, ch, cx, top, font, size, color);
    cx += font.widthOfTextAtSize(ch, size) + tracking;
  }
}

/** Wraps `s` to lines no wider than `width`. */
function wrap(raw: string, font: PDFFont, size: number, width: number): string[] {
  const out: string[] = [];
  let line = '';
  for (const word of pdfSafe(font, raw).split(' ').filter(Boolean)) {
    const next = line ? `${line} ${word}` : word;
    if (font.widthOfTextAtSize(next, size) <= width || !line) line = next;
    else {
      out.push(line);
      line = word;
    }
  }
  if (line) out.push(line);
  return out;
}

function hline(page: PDFPage, x1: number, x2: number, top: number, color: RGB = RULE, thickness = 0.6) {
  page.drawLine({ start: { x: x1, y: Y(top) }, end: { x: x2, y: Y(top) }, thickness, color });
}

/** Draws wrapped lines from `top`; returns the top of the next line. */
function block(page: PDFPage, lines: string[], x: number, top: number, width: number, font: PDFFont, size: number, lead: number, color: RGB = INK): number {
  let t = top;
  for (const l of lines) {
    for (const w of wrap(l, font, size, width)) {
      text(page, w, x, t, font, size, color);
      t += size * lead;
    }
  }
  return t;
}

/** Draws one label with its top-left corner at (left, top). */
function drawLabel(page: PDFPage, data: ShippingLabelData, top: number, regular: PDFFont, bold: PDFFont) {
  const left = M;
  const right = M + LABEL_W;

  // Dashed cut line around the label (neighbours share their edges).
  page.drawRectangle({
    x: left,
    y: Y(top + LABEL_H),
    width: LABEL_W,
    height: LABEL_H,
    borderColor: BORDER,
    borderWidth: 0.7,
    borderDashArray: [5, 4],
  });

  const inL = left + PAD;
  const inR = right - PAD;

  // Header: order number on the left, payment mode and item count on the right.
  let t = top + PAD - 2;
  spaced(page, 'ORDER', inL, t, bold, 7.5, 1.1, COPPER);
  text(page, data.orderId, inL, t + 11, bold, 13);
  textRight(page, data.payment, inR, t + 1, bold, 14);
  textRight(page, `${data.itemCount} ${data.itemCount === 1 ? 'item' : 'items'}`, inR, t + 18, regular, 10, MUTED);
  t += 36;
  hline(page, inL, inR, t);

  // Columns: From (about a third) | thin rule | To.
  const colTop = t + 14;
  const fromW = (inR - inL) * 0.36;
  const divX = inL + fromW + 14;
  const toX = divX + 16;
  const toW = inR - toX;
  const colBottom = top + LABEL_H - PAD + 2;
  page.drawLine({ start: { x: divX, y: Y(colTop - 2) }, end: { x: divX, y: Y(colBottom) }, thickness: 0.6, color: RULE });

  // From
  // FROM / TO in big bold letters (Raja, 2026-12-02: delivery standard).
  text(page, 'FROM:', inL, colTop, bold, HEADING);
  let f = colTop + HEADING + 8;
  f = block(page, [data.from.name], inL, f, fromW, bold, 11, 1.4);
  f = block(page, data.from.lines, inL, f, fromW, regular, 9.5, 1.4);
  f = block(page, [`PIN ${data.from.pincode}`], inL, f, fromW, bold, 9.5, 1.4);
  f = block(page, [`WhatsApp ${data.from.phone}`, data.from.extra[0] || ''].filter(Boolean), inL, f + 5, fromW, regular, 9, 1.4, MUTED);
  block(page, ['If undelivered, please return to this address.'], inL, f + 5, fromW, regular, 8, 1.35, MUTED);

  // To
  text(page, 'TO:', toX, colTop, bold, HEADING);
  let r = colTop + HEADING + 8;
  r = block(page, [data.to.name], toX, r, toW, bold, 19, 1.25);
  r = block(page, data.to.lines, toX, r + 3, toW, regular, 13.5, 1.35);
  if (data.to.pincode) r = block(page, [`PIN ${data.to.pincode}`], toX, r + 4, toW, bold, 17, 1.25);
  if (data.to.phone) block(page, [`Phone ${data.to.phone}`], toX, r + 4, toW, regular, 13, 1.3);
}

/** All the labels, three to an A4 sheet, in the order given. */
export async function renderShippingLabelsPdf(labels: ShippingLabelData[]): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.setTitle(labels.length === 1 ? `Shipping label ${labels[0].orderId}` : `Shipping labels (${labels.length})`);
  pdf.setAuthor('Wefton Copper');
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  let page: PDFPage | null = null;
  labels.forEach((data, i) => {
    const slot = i % LABELS_PER_SHEET;
    if (slot === 0) page = pdf.addPage([PAGE_W, PAGE_H]);
    drawLabel(page as unknown as PDFPage, data, M + slot * LABEL_H, regular, bold);
  });
  if (!labels.length) pdf.addPage([PAGE_W, PAGE_H]);
  return pdf.save();
}

/** One order's label, in the first slot of an A4 sheet. */
export function renderShippingLabelPdf(data: ShippingLabelData): Promise<Uint8Array> {
  return renderShippingLabelsPdf([data]);
}
