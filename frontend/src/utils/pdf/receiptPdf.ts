/**
 * Payment receipt — A5 portrait, mm, same look as the other documents.
 * QR encodes "<ORG>-RCPT|<receipt no>|<amount>" for quick checks at the desk.
 */

import type { jsPDF } from 'jspdf';
import {
  BRAND, addImageSafe, blobUrl, clean, drawFrame, drawOrnamentRule, drawSeal, drawText, loadLogo, longDate,
  needsCanvas, newDoc, qrDataUrl, rgb, safeName, setMeta, watermark,
} from '../pdfTheme';
import { printPdf } from '../pdfPrint';

export interface ReceiptData {
  receiptNumber: string;
  date: string | Date;
  payerName: string;
  payerId?: string | null;
  department?: string | null;
  program?: string | null;
  items: { description: string; amount: number }[];
  method?: string | null;
  reference?: string | null;
  status?: string | null;
  issuedBy?: string | null;
  note?: string | null;
  currency?: string;
}

const money = (n: number, cur = 'ETB') =>
  `${cur} ${Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export const receiptFileName = (d: ReceiptData) => `Receipt_${safeName(d.receiptNumber)}_${safeName(d.payerName)}.pdf`;

export async function buildReceiptPdf(d: ReceiptData): Promise<jsPDF> {
  const [doc, logo] = await Promise.all([newDoc({ orientation: 'portrait', unit: 'mm', format: 'a5' }), loadLogo()]);
  setMeta(doc, `Receipt ${d.receiptNumber}`, 'Payment receipt');
  const W = 148, H = 210, M = 14, cx = W / 2, cur = d.currency ?? 'ETB';

  drawFrame(doc, 6, 6, W - 12, H - 12, 1.8);
  await watermark(doc, logo, cx - 35, 70, 70, 70, 0.05);

  addImageSafe(doc, logo, M, 13, 15, 15);
  doc.setFont('times', 'bold'); doc.setFontSize(14); doc.setTextColor(...rgb(BRAND.ink));
  doc.text(clean(BRAND.name).toUpperCase(), M + 19, 20);
  doc.setFont('helvetica', 'normal'); doc.setFontSize(6.8); doc.setTextColor(...rgb(BRAND.muted));
  doc.text(clean(BRAND.tagline), M + 19, 25);
  drawOrnamentRule(doc, cx, 33, 56);

  doc.setFont('times', 'bolditalic'); doc.setFontSize(16); doc.setTextColor(...rgb(BRAND.accentDark));
  doc.text('Official Payment Receipt', cx, 43, { align: 'center' });

  // Number / date
  doc.setFont('helvetica', 'normal'); doc.setFontSize(7); doc.setTextColor(...rgb(BRAND.muted));
  doc.text('RECEIPT NO.', M, 53); doc.text('DATE', W - M, 53, { align: 'right' });
  doc.setFont('courier', 'bold'); doc.setFontSize(10); doc.setTextColor(...rgb(BRAND.ink));
  doc.text(clean(d.receiptNumber), M, 58.5);
  doc.setFont('helvetica', 'bold'); doc.setFontSize(9.5);
  doc.text(clean(longDate(d.date)), W - M, 58.5, { align: 'right' });

  // Payer
  doc.setFillColor(...rgb(BRAND.tint)); doc.setDrawColor(...rgb(BRAND.line)); doc.setLineWidth(0.3);
  doc.roundedRect(M, 64, W - M * 2, 24, 2, 2, 'FD');
  doc.setFont('helvetica', 'normal'); doc.setFontSize(6.5); doc.setTextColor(...rgb(BRAND.muted));
  doc.text('RECEIVED FROM', M + 4, 70);
  if (needsCanvas(d.payerName)) drawText(doc, d.payerName, M + 4, 76, { size: 11, bold: true });
  else { doc.setFont('helvetica', 'bold'); doc.setFontSize(11); doc.setTextColor(...rgb(BRAND.ink)); doc.text(clean(d.payerName), M + 4, 76); }
  doc.setFont('helvetica', 'normal'); doc.setFontSize(7.5); doc.setTextColor(...rgb(BRAND.muted));
  const who = [d.payerId && `ID ${d.payerId}`, d.department, d.program].filter(Boolean).join('  •  ');
  if (who) doc.text((doc.splitTextToSize(clean(who), W - M * 2 - 8) as string[])[0], M + 4, 83);

  // Items
  let y = 98;
  doc.setFont('helvetica', 'bold'); doc.setFontSize(7.5); doc.setTextColor(...rgb(BRAND.ink));
  doc.setFillColor(...rgb(BRAND.accent));
  doc.rect(M, y - 4.5, W - M * 2, 6.5, 'F');
  doc.text('DESCRIPTION', M + 3, y); doc.text(`AMOUNT (${cur})`, W - M - 3, y, { align: 'right' });
  y += 7;
  doc.setFont('helvetica', 'normal'); doc.setFontSize(8.5);
  for (const it of d.items) {
    const lines = doc.splitTextToSize(clean(it.description), W - M * 2 - 40) as string[];
    doc.text(lines, M + 3, y);
    doc.text(money(it.amount, '').trim(), W - M - 3, y, { align: 'right' });
    y += lines.length * 4 + 2.5;
    doc.setDrawColor(...rgb(BRAND.line)); doc.line(M, y - 2.2, W - M, y - 2.2);
  }
  const total = d.items.reduce((a, b) => a + Math.abs(b.amount), 0);
  y += 2;
  doc.setFont('helvetica', 'bold'); doc.setFontSize(10.5);
  doc.text('TOTAL PAID', M + 3, y);
  doc.text(money(total, cur), W - M - 3, y, { align: 'right' });
  doc.setDrawColor(...rgb(BRAND.accentDark)); doc.setLineWidth(0.6);
  doc.line(M, y + 2.5, W - M, y + 2.5);

  // Details
  y += 10;
  doc.setFont('helvetica', 'normal'); doc.setFontSize(7.5); doc.setTextColor(...rgb(BRAND.muted));
  for (const [k, v] of [['Payment method', d.method], ['Reference', d.reference], ['Status', d.status], ['Received by', d.issuedBy]] as [string, string | null | undefined][]) {
    if (!v) continue;
    doc.text(`${k}:`, M, y);
    doc.setTextColor(...rgb(BRAND.ink));
    doc.text(clean(v), M + 28, y);
    doc.setTextColor(...rgb(BRAND.muted));
    y += 4.6;
  }
  if (d.note) { doc.text(doc.splitTextToSize(clean(d.note), W - M * 2) as string[], M, y + 1); }

  // Seal + QR + signature
  const by = H - 40;
  drawSeal(doc, M + 16, by + 8, 11);
  const qr = await qrDataUrl(`${BRAND.shortCode}-RCPT|${d.receiptNumber}|${total.toFixed(2)}`);
  addImageSafe(doc, qr, W - M - 22, by - 3, 22, 22);
  doc.setDrawColor(...rgb(BRAND.ink)); doc.setLineWidth(0.25);
  doc.line(cx - 20, by + 14, cx + 14, by + 14);
  doc.setFontSize(6.5); doc.setTextColor(...rgb(BRAND.muted));
  doc.text('Finance Office', cx - 3, by + 18, { align: 'center' });

  doc.setFontSize(6.2);
  doc.text(clean(`This receipt was generated electronically by ${BRAND.name}. Keep it for your records.`), cx, H - 11, { align: 'center' });

  const st = (d.status ?? '').toUpperCase();
  if (st === 'REVERSED' || st === 'REJECTED' || st === 'VOID') {
    doc.setFont('helvetica', 'bold'); doc.setFontSize(44); doc.setTextColor(...rgb('#C0392B'));
    doc.text(st, cx, 130, { align: 'center', angle: 22 });
  }
  return doc;
}

export async function downloadReceipt(d: ReceiptData) { (await buildReceiptPdf(d)).save(receiptFileName(d)); }
export async function printReceipt(d: ReceiptData) { printPdf(await buildReceiptPdf(d), `Receipt ${d.receiptNumber}`, receiptFileName(d)); }
export async function receiptPreviewUrl(d: ReceiptData) { return blobUrl(await buildReceiptPdf(d)); }

/** Admin/finance ledger transaction → receipt. */
export function receiptFromTransaction(t: {
  id: string; receiptId: string | null; referenceId: string | null; description: string; category?: string;
  amount: number; status: string; transactionDate: string;
  student?: { fullName: string; studentId: string; department?: { code: string; name?: string } | null; program?: { name: string } | null } | null;
  party?: { name: string | null; detail: string | null } | null;
}): ReceiptData {
  return {
    receiptNumber: t.receiptId ?? t.id.slice(0, 8).toUpperCase(),
    date: t.transactionDate,
    payerName: t.student?.fullName ?? t.party?.name ?? 'Unknown',
    payerId: t.student?.studentId ?? t.party?.detail ?? null,
    department: t.student?.department?.name ?? t.student?.department?.code ?? null,
    program: t.student?.program?.name ?? null,
    items: [{ description: t.category ? `${t.description} (${t.category})` : t.description, amount: t.amount }],
    reference: t.referenceId,
    status: t.status,
    issuedBy: `${BRAND.name} Finance`,
  };
}
