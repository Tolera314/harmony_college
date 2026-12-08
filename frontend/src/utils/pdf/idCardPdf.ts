/**
 * Student ID cards at real CR80 size (85.6 × 53.98 mm), front + back.
 * Layouts:
 *   'a4'        — 4 cards per sheet, front and back side by side, cut guides
 *   'a4-duplex' — 8 fronts per sheet, then a sheet of backs mirrored left↔right
 *                 so double-sided printing lines them up
 *   'card'      — one card per page (front page, back page) for card printers
 */

import type { jsPDF } from 'jspdf';
import {
  BRAND, addImageSafe, blobUrl, clean, drawText, loadImage, loadLogo, longDate, needsCanvas, newDoc,
  qrDataUrl, rgb, safeName, setMeta,
} from '../pdfTheme';
import { printPdf } from '../pdfPrint';

export const CARD_W = 85.6;
export const CARD_H = 53.98;

export type IdCardLayout = 'a4' | 'a4-duplex' | 'card';

export interface IdCardData {
  studentId: string;
  cardNo?: string | null;
  fullName: string;
  program?: string | null;
  department?: string | null;
  programType?: string | null;
  photoUrl?: string | null;
  issuedAt?: string | Date | null;
  validUntil?: string | Date | null;
  phone?: string | null;
}

export const cardNumber = (d: IdCardData) => d.cardNo || `${BRAND.shortCode}-${d.studentId}`;

export const idCardFileName = (d: IdCardData | IdCardData[], layout: IdCardLayout = 'a4') => {
  const list = Array.isArray(d) ? d : [d];
  return list.length === 1
    ? `IDCard_${safeName(list[0].studentId)}_${safeName(list[0].fullName)}_${layout}.pdf`
    : `IDCards_${list.length}_${layout}.pdf`;
};

interface Assets { logo: string | null; photos: (string | null)[]; qrs: (string | null)[] }

function front(doc: jsPDF, d: IdCardData, x: number, y: number, a: { logo: string | null; photo: string | null }) {
  const W = CARD_W, H = CARD_H;
  // Base + rounded border
  doc.setFillColor(255, 255, 255);
  doc.roundedRect(x, y, W, H, 3, 3, 'F');
  // Brand band
  doc.setFillColor(...rgb(BRAND.ink));
  doc.roundedRect(x, y, W, 13, 3, 3, 'F');
  doc.rect(x, y + 8, W, 5, 'F');
  doc.setFillColor(...rgb(BRAND.accent));
  doc.rect(x, y + 13, W, 1.1, 'F');
  addImageSafe(doc, a.logo, x + 3, y + 2, 9, 9);
  doc.setFont('times', 'bold'); doc.setFontSize(9.5); doc.setTextColor(255, 255, 255);
  doc.text(clean(BRAND.name).toUpperCase(), x + 14, y + 6.4);
  doc.setFont('helvetica', 'normal'); doc.setFontSize(5); doc.setTextColor(...rgb(BRAND.accent));
  doc.text('STUDENT IDENTITY CARD', x + 14, y + 10.2);

  // Photo
  const px = x + 4, py = y + 17.5, pw = 21, ph = 26.5;
  doc.setDrawColor(...rgb(BRAND.accentDark)); doc.setLineWidth(0.35);
  doc.rect(px - 0.6, py - 0.6, pw + 1.2, ph + 1.2);
  if (!addImageSafe(doc, a.photo, px, py, pw, ph)) {
    doc.setFillColor(...rgb(BRAND.tint)); doc.rect(px, py, pw, ph, 'F');
    doc.setFont('times', 'bold'); doc.setFontSize(18); doc.setTextColor(...rgb(BRAND.accentDark));
    doc.text(clean(d.fullName.trim().charAt(0) || '?').toUpperCase(), px + pw / 2, py + ph / 2 + 3, { align: 'center' });
  }

  // Details
  const tx = x + 29, maxW = W - 29 - 4;
  let ty = y + 20.5;
  if (needsCanvas(d.fullName)) drawText(doc, d.fullName, tx, ty, { size: 8.5, bold: true });
  else {
    doc.setFont('helvetica', 'bold'); doc.setTextColor(...rgb(BRAND.ink));
    let size = 9;
    doc.setFontSize(size);
    while (size > 6 && doc.getTextWidth(clean(d.fullName)) > maxW) { size -= 0.25; doc.setFontSize(size); }
    const lines = doc.getTextWidth(clean(d.fullName)) > maxW ? (doc.splitTextToSize(clean(d.fullName), maxW) as string[]).slice(0, 2) : [clean(d.fullName)];
    doc.text(lines, tx, ty);
    ty += (lines.length - 1) * size * 0.4;
  }
  const row = (label: string, value: string, yy: number, mono = false) => {
    doc.setFont('helvetica', 'normal'); doc.setFontSize(4.6); doc.setTextColor(...rgb(BRAND.faint));
    doc.text(label.toUpperCase(), tx, yy);
    if (needsCanvas(value)) { drawText(doc, value, tx, yy + 3.2, { size: 6.4, bold: true }); return; }
    doc.setFont(mono ? 'courier' : 'helvetica', 'bold'); doc.setFontSize(6.4); doc.setTextColor(...rgb(BRAND.ink));
    doc.text((doc.splitTextToSize(clean(value), maxW) as string[])[0], tx, yy + 3.2);
  };
  row('Student ID', d.studentId, ty + 4.5, true);
  row('Program', d.program ?? '—', ty + 11);
  row('Department', d.department ?? '—', ty + 17.5);
  row(d.validUntil ? 'Valid until' : 'Issued', longDate(d.validUntil ?? d.issuedAt ?? new Date()), ty + 24);

  // Footer strip
  doc.setFillColor(...rgb(BRAND.accent));
  doc.rect(x, y + H - 3.2, W, 3.2, 'F');
  doc.setFont('helvetica', 'bold'); doc.setFontSize(4.4); doc.setTextColor(...rgb(BRAND.ink));
  doc.text(clean(d.programType === 'SHORT_PROGRAM' ? 'SHORT PROGRAM' : d.programType ?? 'STUDENT'), x + 4, y + H - 1.1);
  doc.text(clean(cardNumber(d)), x + W - 4, y + H - 1.1, { align: 'right' });
}

function back(doc: jsPDF, d: IdCardData, x: number, y: number, a: { logo: string | null; qr: string | null }) {
  const W = CARD_W, H = CARD_H;
  doc.setFillColor(255, 255, 255);
  doc.roundedRect(x, y, W, H, 3, 3, 'F');
  doc.setFillColor(...rgb(BRAND.ink));
  doc.rect(x, y + 4, W, 1, 'F');

  // QR
  const qs = 26, qx = x + W - qs - 5, qy = y + 9;
  if (!addImageSafe(doc, a.qr, qx, qy, qs, qs)) {
    doc.setDrawColor(...rgb(BRAND.line)); doc.rect(qx, qy, qs, qs);
  }
  doc.setFont('courier', 'bold'); doc.setFontSize(5); doc.setTextColor(...rgb(BRAND.ink));
  doc.text(clean(cardNumber(d)), qx + qs / 2, qy + qs + 3, { align: 'center' });

  // Terms
  doc.setFont('helvetica', 'bold'); doc.setFontSize(6.2); doc.setTextColor(...rgb(BRAND.ink));
  doc.text('Terms of use', x + 5, y + 11);
  doc.setFont('helvetica', 'normal'); doc.setFontSize(4.8); doc.setTextColor(...rgb(BRAND.muted));
  const terms = [
    'This card is the property of ' + BRAND.name + ' and must be shown on request.',
    'It is not transferable. Report a lost card to the Registrar at once.',
    'If found, please return it to the Registrar\'s Office.',
  ];
  doc.text(terms.map(t => clean(t)).flatMap(t => doc.splitTextToSize(t, W - qs - 15) as string[]), x + 5, y + 15, { lineHeightFactor: 1.35 });

  // Signature
  doc.setDrawColor(...rgb(BRAND.ink)); doc.setLineWidth(0.25);
  doc.line(x + 5, y + H - 11, x + 33, y + H - 11);
  doc.setFont('helvetica', 'normal'); doc.setFontSize(4.6); doc.setTextColor(...rgb(BRAND.muted));
  doc.text('Registrar', x + 5, y + H - 8.3);
  if (d.phone) doc.text(`Emergency: ${clean(d.phone)}`, x + 5, y + H - 5.2);

  addImageSafe(doc, a.logo, x + 37, y + H - 16, 9, 9);
  doc.setFillColor(...rgb(BRAND.accent));
  doc.rect(x, y + H - 3.2, W, 3.2, 'F');
  doc.setFont('helvetica', 'bold'); doc.setFontSize(4.4); doc.setTextColor(...rgb(BRAND.ink));
  doc.text(clean(BRAND.name), x + W / 2, y + H - 1.1, { align: 'center' });
}

/** Thin grey cut guides at each card corner, outside the card. */
function cutGuides(doc: jsPDF, x: number, y: number) {
  doc.setDrawColor(170, 170, 170); doc.setLineWidth(0.15);
  const L = 3, G = 1;
  for (const [cx, cy] of [[x, y], [x + CARD_W, y], [x, y + CARD_H], [x + CARD_W, y + CARD_H]] as [number, number][]) {
    const sx = cx === x ? -1 : 1, sy = cy === y ? -1 : 1;
    doc.line(cx + sx * G, cy, cx + sx * (G + L), cy);
    doc.line(cx, cy + sy * G, cx, cy + sy * (G + L));
  }
  // Outline so cards can also be cut with scissors
  doc.setDrawColor(205, 205, 205); doc.setLineWidth(0.1);
  doc.roundedRect(x, y, CARD_W, CARD_H, 3, 3, 'S');
}

function sheetNote(doc: jsPDF, text: string) {
  const W = doc.internal.pageSize.getWidth(), H = doc.internal.pageSize.getHeight();
  doc.setFont('helvetica', 'normal'); doc.setFontSize(7.5); doc.setTextColor(120, 120, 120);
  doc.text(clean(text), W / 2, H - 7, { align: 'center' });
  doc.setFontSize(6.5);
  doc.text(clean(`${BRAND.name} • Student ID cards • ${new Date().toLocaleDateString('en-GB')}`), W / 2, 8, { align: 'center' });
}

async function loadAssets(list: IdCardData[]): Promise<Assets> {
  const [logo, photos, qrs] = await Promise.all([
    loadLogo(),
    Promise.all(list.map(d => loadImage(d.photoUrl))),
    Promise.all(list.map(d => qrDataUrl(`${BRAND.shortCode}-ID|${cardNumber(d)}|${d.studentId}`))),
  ]);
  return { logo, photos, qrs };
}

export async function buildIdCardPdf(data: IdCardData | IdCardData[], layout: IdCardLayout = 'a4'): Promise<jsPDF> {
  const list = Array.isArray(data) ? data : [data];
  const assets = await loadAssets(list);
  const doc = layout === 'card'
    ? await newDoc({ orientation: 'landscape', unit: 'mm', format: [CARD_W, CARD_H] })
    : await newDoc({ orientation: 'portrait', unit: 'mm' });
  setMeta(doc, list.length === 1 ? `ID card — ${list[0].fullName}` : `${list.length} student ID cards`, 'Student ID cards');
  // Print at actual size.
  try { doc.viewerPreferences({ PrintScaling: 'None' }); } catch { /* older viewers */ }

  const A = (i: number) => ({ logo: assets.logo, photo: assets.photos[i], qr: assets.qrs[i] });

  if (layout === 'card') {
    list.forEach((d, i) => {
      if (i > 0) doc.addPage([CARD_W, CARD_H], 'landscape');
      front(doc, d, 0, 0, A(i));
      doc.addPage([CARD_W, CARD_H], 'landscape');
      back(doc, d, 0, 0, A(i));
    });
    return doc;
  }

  const PW = 210, gapX = 8, gapY = 10;
  if (layout === 'a4') {
    // 4 rows per sheet: [front][back]
    const left = (PW - (CARD_W * 2 + gapX)) / 2, top = 18;
    list.forEach((d, i) => {
      const slot = i % 4;
      if (i > 0 && slot === 0) doc.addPage('a4', 'portrait');
      if (slot === 0) sheetNote(doc, 'Print at 100% (actual size, no scaling). Cut along the grey lines, then fold or laminate front to back.');
      const y = top + slot * (CARD_H + gapY);
      front(doc, d, left, y, A(i)); cutGuides(doc, left, y);
      back(doc, d, left + CARD_W + gapX, y, A(i)); cutGuides(doc, left + CARD_W + gapX, y);
    });
    return doc;
  }

  // a4-duplex: sheets of 8 fronts, then 8 backs mirrored left↔right.
  const left = (PW - (CARD_W * 2 + gapX)) / 2, top = 18;
  const pos = (slot: number, mirrored: boolean) => {
    const col = slot % 2, row = Math.floor(slot / 2);
    const c = mirrored ? 1 - col : col;
    return { x: left + c * (CARD_W + gapX), y: top + row * (CARD_H + gapY) };
  };
  for (let start = 0; start < list.length; start += 8) {
    if (start > 0) doc.addPage('a4', 'portrait');
    sheetNote(doc, 'FRONTS — Print double-sided (flip on long edge) at 100%. Cut along the grey lines.');
    list.slice(start, start + 8).forEach((d, k) => { const p = pos(k, false); front(doc, d, p.x, p.y, A(start + k)); cutGuides(doc, p.x, p.y); });
    doc.addPage('a4', 'portrait');
    sheetNote(doc, 'BACKS — this side is mirrored so it lines up with the fronts when printed double-sided.');
    list.slice(start, start + 8).forEach((d, k) => { const p = pos(k, true); back(doc, d, p.x, p.y, A(start + k)); cutGuides(doc, p.x, p.y); });
  }
  return doc;
}

export async function downloadIdCards(d: IdCardData | IdCardData[], layout: IdCardLayout = 'a4') {
  (await buildIdCardPdf(d, layout)).save(idCardFileName(d, layout));
}
export async function printIdCards(d: IdCardData | IdCardData[], layout: IdCardLayout = 'a4') {
  const name = idCardFileName(d, layout);
  printPdf(await buildIdCardPdf(d, layout), name.replace(/\.pdf$/, ''), name);
}
export async function idCardPreviewUrl(d: IdCardData | IdCardData[], layout: IdCardLayout = 'a4') {
  return blobUrl(await buildIdCardPdf(d, layout));
}
