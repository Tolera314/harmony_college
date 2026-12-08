/**
 * Certificate — A4 landscape, mm, all vector (text, frame, ornaments, seal,
 * signature lines). Optional passport photo, faint logo watermark, and a QR
 * code that links to the public verification page.
 */

import type { jsPDF } from 'jspdf';
import {
  BRAND, addImageSafe, blobUrl, clean, drawCorners, drawFrame, drawOrnamentRule, drawSeal, drawSignature, drawText,
  fitHeading, loadImage, loadLogo, longDate, needsCanvas, newDoc, qrDataUrl, rgb, safeName, setMeta, watermark,
} from '../pdfTheme';
import { printPdf } from '../pdfPrint';

export interface CertificateData {
  certificateNumber: string;
  holderName: string;
  program: string;
  department?: string | null;
  programType?: 'TVET' | 'SHORT_PROGRAM' | string | null;
  duration?: string | null;
  issuedAt: string | Date;
  status?: 'ISSUED' | 'REVOKED' | string;
  photoUrl?: string | null;
  registrarName?: string | null;
  deanName?: string | null;
}

export const verifyUrl = (certificateNumber: string, origin = typeof window !== 'undefined' ? window.location.origin : '') =>
  `${origin}/verify/${encodeURIComponent(certificateNumber)}`;

export const certificateFileName = (d: CertificateData) =>
  `Certificate_${safeName(d.certificateNumber)}_${safeName(d.holderName)}.pdf`;

async function drawCertificate(doc: jsPDF, d: CertificateData, logo: string | null) {
  const W = 297, H = 210, cx = W / 2;

  // Paper tint + frame
  doc.setFillColor(...rgb('#FFFDF7'));
  doc.rect(0, 0, W, H, 'F');
  drawFrame(doc, 8, 8, W - 16, H - 16, 2.4);
  drawCorners(doc, 13, 13, W - 26, H - 26, 11);

  await watermark(doc, logo, cx - 55, H / 2 - 52, 110, 110, 0.05);

  // Header
  addImageSafe(doc, logo, cx - 9, 17, 18, 18);
  doc.setFont('times', 'bold'); doc.setFontSize(20); doc.setTextColor(...rgb(BRAND.ink));
  doc.text(clean(BRAND.name).toUpperCase(), cx, 44, { align: 'center', charSpace: 0.6 });
  doc.setFont('helvetica', 'normal'); doc.setFontSize(8.5); doc.setTextColor(...rgb(BRAND.muted));
  doc.text(clean(BRAND.tagline), cx, 50, { align: 'center' });
  drawOrnamentRule(doc, cx, 55, 46);

  const isShort = d.programType === 'SHORT_PROGRAM';
  doc.setFont('times', 'bolditalic'); doc.setFontSize(28); doc.setTextColor(...rgb(BRAND.accentDark));
  doc.text(isShort ? 'Certificate of Completion' : 'Certificate of Graduation', cx, 70, { align: 'center' });

  doc.setFont('helvetica', 'normal'); doc.setFontSize(10.5); doc.setTextColor(...rgb(BRAND.muted));
  doc.text('This is to certify that', cx, 82, { align: 'center' });

  // Holder name — shrink, then wrap onto two balanced lines; never cut.
  const nameMax = d.photoUrl ? 170 : 200;
  let y = 97;
  if (needsCanvas(d.holderName)) {
    drawText(doc, d.holderName, cx, y, { size: 26, bold: true, serif: true, align: 'center' });
  } else {
    const fit = fitHeading(doc, d.holderName, nameMax, 30, 16, ['times', 'bold']);
    doc.setFont('times', 'bold'); doc.setFontSize(fit.size); doc.setTextColor(...rgb(BRAND.ink));
    if (fit.lines.length === 2) y -= fit.size * 0.18;
    fit.lines.forEach((line, i) => doc.text(clean(line), cx, y + i * fit.size * 0.42, { align: 'center' }));
    y += (fit.lines.length - 1) * fit.size * 0.42;
  }
  doc.setDrawColor(...rgb(BRAND.accent)); doc.setLineWidth(0.4);
  doc.line(cx - 70, y + 4, cx + 70, y + 4);

  doc.setFont('helvetica', 'normal'); doc.setFontSize(10.5); doc.setTextColor(...rgb(BRAND.muted));
  doc.text(isShort ? 'has successfully completed the training program' : 'has successfully fulfilled all the requirements of the program', cx, y + 13, { align: 'center' });

  // Program — same fitting rules
  let py = y + 25;
  if (needsCanvas(d.program)) {
    drawText(doc, d.program, cx, py, { size: 17, bold: true, serif: true, align: 'center', color: BRAND.accentDark });
  } else {
    const fit = fitHeading(doc, d.program, 200, 19, 11, ['times', 'bold']);
    doc.setFont('times', 'bold'); doc.setFontSize(fit.size); doc.setTextColor(...rgb(BRAND.accentDark));
    fit.lines.forEach((line, i) => doc.text(clean(line), cx, py + i * fit.size * 0.42, { align: 'center' }));
    py += (fit.lines.length - 1) * fit.size * 0.42;
  }

  const details = [d.department ? `Department of ${d.department}` : null, d.duration ? `Duration: ${d.duration}` : null].filter(Boolean).join('   •   ');
  if (details) {
    doc.setFont('helvetica', 'normal'); doc.setFontSize(9.5); doc.setTextColor(...rgb(BRAND.muted));
    doc.text(clean(details), cx, py + 9, { align: 'center' });
  }
  doc.setFontSize(9.5);
  doc.text(`Awarded on ${clean(longDate(d.issuedAt))}`, cx, py + 16, { align: 'center' });

  // Photo (optional, framed) — left side
  if (d.photoUrl) {
    const photo = await loadImage(d.photoUrl);
    if (photo) {
      const px = 30, pyy = 70, pw = 28, ph = 35;
      doc.setDrawColor(...rgb(BRAND.accentDark)); doc.setLineWidth(0.6);
      doc.rect(px - 1.2, pyy - 1.2, pw + 2.4, ph + 2.4);
      if (!addImageSafe(doc, photo, px, pyy, pw, ph)) {
        doc.setFillColor(...rgb(BRAND.tint)); doc.rect(px, pyy, pw, ph, 'F');
      }
    }
  }

  // Signatures + seal
  const sy = 172;
  drawSignature(doc, 62, sy, 58, 'Registrar', d.registrarName ?? undefined);
  drawSignature(doc, W - 62, sy, 58, 'Dean / Director', d.deanName ?? undefined);
  drawSeal(doc, cx, sy - 6, 13);

  // QR → public verification page
  const qr = await qrDataUrl(verifyUrl(d.certificateNumber));
  const qs = 22, qx = W - 22 - qs, qy = H - 22 - qs - 4;
  if (addImageSafe(doc, qr, qx, qy, qs, qs)) {
    doc.setFont('helvetica', 'normal'); doc.setFontSize(5.8); doc.setTextColor(...rgb(BRAND.muted));
    doc.text('Scan to verify', qx + qs / 2, qy + qs + 3, { align: 'center' });
  }

  // Number + how to verify
  doc.setFont('helvetica', 'bold'); doc.setFontSize(7.5); doc.setTextColor(...rgb(BRAND.ink));
  doc.text(`Certificate No. ${clean(d.certificateNumber)}`, 22, H - 24);
  doc.setFont('helvetica', 'normal'); doc.setFontSize(6.8); doc.setTextColor(...rgb(BRAND.muted));
  doc.text(clean(`Verify this certificate by scanning the QR code or visiting ${verifyUrl(d.certificateNumber)}`), 22, H - 19.5);

  if (d.status === 'REVOKED') {
    doc.saveGraphicsState();
    doc.setFont('helvetica', 'bold'); doc.setFontSize(70); doc.setTextColor(...rgb('#C0392B'));
    doc.text('REVOKED', cx, H / 2 + 20, { align: 'center', angle: 18 });
    doc.restoreGraphicsState();
  }
}

/** One certificate, or several — one per page. */
export async function buildCertificatePdf(data: CertificateData | CertificateData[]): Promise<jsPDF> {
  const list = Array.isArray(data) ? data : [data];
  const [doc, logo] = await Promise.all([newDoc({ orientation: 'landscape', unit: 'mm' }), loadLogo()]);
  setMeta(doc, list.length === 1 ? `Certificate ${list[0].certificateNumber}` : `${list.length} certificates`, 'Academic certificate');
  for (let i = 0; i < list.length; i++) {
    if (i > 0) doc.addPage('a4', 'landscape');
    await drawCertificate(doc, list[i], logo);
  }
  return doc;
}

export async function downloadCertificate(d: CertificateData | CertificateData[]) {
  const list = Array.isArray(d) ? d : [d];
  (await buildCertificatePdf(d)).save(list.length === 1 ? certificateFileName(list[0]) : `Certificates_${list.length}.pdf`);
}

export async function printCertificate(d: CertificateData | CertificateData[]) {
  const list = Array.isArray(d) ? d : [d];
  const name = list.length === 1 ? certificateFileName(list[0]) : `Certificates_${list.length}.pdf`;
  printPdf(await buildCertificatePdf(d), name.replace(/\.pdf$/, ''), name);
}

export async function certificatePreviewUrl(d: CertificateData | CertificateData[]) {
  return blobUrl(await buildCertificatePdf(d));
}
