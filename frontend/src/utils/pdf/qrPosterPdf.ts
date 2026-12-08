/**
 * Attendance check-in poster — A4 portrait, mm. The QR is drawn from the
 * same data URL the screen shows, at 120 mm so phones read it from a distance.
 */

import type { jsPDF } from 'jspdf';
import {
  BRAND, addImageSafe, clean, drawFrame, drawOrnamentRule, drawText, loadLogo, needsCanvas, newDoc, rgb, safeName, setMeta,
} from '../pdfTheme';
import { printPdf } from '../pdfPrint';

export interface QrPosterData {
  qrDataUrl: string;
  orgName?: string;
  hours?: string | null;
}

export const qrPosterFileName = (d: QrPosterData) => `${safeName(d.orgName ?? BRAND.name)}_Check-in_QR.pdf`;

export async function buildQrPosterPdf(d: QrPosterData): Promise<jsPDF> {
  const [doc, logo] = await Promise.all([newDoc({ orientation: 'portrait', unit: 'mm', format: 'a4' }), loadLogo()]);
  const org = d.orgName ?? BRAND.name;
  setMeta(doc, `${org} — Attendance check-in`, 'Attendance check-in QR poster');
  const W = 210, cx = W / 2;

  drawFrame(doc, 8, 8, W - 16, 297 - 16, 2.2);
  addImageSafe(doc, logo, cx - 11, 20, 22, 22);

  if (needsCanvas(org)) drawText(doc, org, cx, 56, { size: 26, bold: true, align: 'center' });
  else {
    doc.setFont('times', 'bold'); doc.setFontSize(28); doc.setTextColor(...rgb(BRAND.ink));
    doc.text(clean(org), cx, 56, { align: 'center' });
  }
  drawOrnamentRule(doc, cx, 63, 50);
  doc.setFont('helvetica', 'bold'); doc.setFontSize(19); doc.setTextColor(...rgb(BRAND.accentDark));
  doc.text('Scan to check in', cx, 75, { align: 'center' });

  // QR with a thin accent border
  const size = 120, qx = cx - size / 2, qy = 84;
  doc.setDrawColor(...rgb(BRAND.accent)); doc.setLineWidth(0.8);
  doc.roundedRect(qx - 4, qy - 4, size + 8, size + 8, 3, 3, 'S');
  addImageSafe(doc, d.qrDataUrl, qx, qy, size, size);

  // Steps
  doc.setFont('helvetica', 'normal'); doc.setFontSize(12.5); doc.setTextColor(...rgb(BRAND.ink));
  const steps = [
    'Open your phone camera (or the student portal) and scan this code.',
    'Allow location access - you must be on campus.',
    'Wait for "Checked in".',
  ];
  let y = qy + size + 18;
  steps.forEach((s, i) => {
    doc.setFont('helvetica', 'bold'); doc.text(`${i + 1}.`, 38, y);
    doc.setFont('helvetica', 'normal');
    const lines = doc.splitTextToSize(s, W - 38 - 46) as string[];
    doc.text(lines, 46, y);
    y += lines.length * 6 + 3;
  });

  if (d.hours) {
    doc.setFontSize(12); doc.setTextColor(...rgb(BRAND.muted));
    doc.text(clean(`Check-in hours: ${d.hours}`), cx, y + 6, { align: 'center' });
  }

  doc.setFontSize(8); doc.setTextColor(...rgb(BRAND.faint));
  doc.text(clean(`${org} - daily attendance`), cx, 297 - 14, { align: 'center' });
  return doc;
}

export async function printQrPoster(d: QrPosterData) {
  printPdf(await buildQrPosterPdf(d), `${d.orgName ?? BRAND.name} — Attendance check-in`, qrPosterFileName(d));
}
export async function downloadQrPoster(d: QrPosterData) { (await buildQrPosterPdf(d)).save(qrPosterFileName(d)); }
