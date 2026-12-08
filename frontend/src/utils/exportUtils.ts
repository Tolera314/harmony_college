/**
 * Table export: branded PDF (download or print) and CSV.
 * jsPDF / autotable are imported only when an export is requested.
 */

import type { jsPDF } from 'jspdf';
import { BRAND, clean, loadAutoTable, loadLogo, newDoc, rgb, addImageSafe, setMeta, today } from './pdfTheme';
import { printPdf } from './pdfPrint';

export type Cell = string | number | null | undefined;

export interface PdfExportOptions {
  filename: string;
  title: string;
  subtitle?: string;
  headers: string[];
  rows: Cell[][];
  orientation?: 'portrait' | 'landscape';
}

const fileStamp = (base: string) => `${base.replace(/[^A-Za-z0-9-_]+/g, '_')}_${today()}`;

export async function buildTablePdf(opts: PdfExportOptions): Promise<jsPDF> {
  const orientation = opts.orientation ?? (opts.headers.length > 5 ? 'landscape' : 'portrait');
  const [doc, autoTable, logo] = await Promise.all([newDoc({ orientation, unit: 'pt' }), loadAutoTable(), loadLogo()]);
  setMeta(doc, opts.title, opts.subtitle ?? opts.title);

  const W = doc.internal.pageSize.getWidth();
  const M = 36;
  const generated = new Date().toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });

  // ── Letterhead
  const hasLogo = addImageSafe(doc, logo, M, 26, 34, 34);
  const tx = hasLogo ? M + 44 : M;
  doc.setFont('times', 'bold'); doc.setFontSize(15); doc.setTextColor(...rgb(BRAND.ink));
  doc.text(clean(BRAND.name), tx, 41);
  doc.setFont('helvetica', 'normal'); doc.setFontSize(8); doc.setTextColor(...rgb(BRAND.muted));
  doc.text(clean(BRAND.tagline), tx, 54);
  doc.text(`Generated ${generated}`, W - M, 41, { align: 'right' });
  doc.setDrawColor(...rgb(BRAND.accent)); doc.setLineWidth(1.6);
  doc.line(M, 68, W - M, 68);

  // ── Title
  doc.setFont('helvetica', 'bold'); doc.setFontSize(13); doc.setTextColor(...rgb(BRAND.ink));
  doc.text(clean(opts.title), M, 90);
  let startY = 100;
  if (opts.subtitle) {
    doc.setFont('helvetica', 'normal'); doc.setFontSize(9); doc.setTextColor(...rgb(BRAND.muted));
    const sub = doc.splitTextToSize(clean(opts.subtitle), W - M * 2) as string[];
    doc.text(sub, M, 104);
    startY = 104 + sub.length * 11;
  }

  const head = [opts.headers.map(h => clean(h))];
  const body: (string | { content: string; colSpan: number; styles: Record<string, unknown> })[][] = opts.rows.length
    ? opts.rows.map(r => opts.headers.map((_, i) => clean(r[i])))
    : [[{ content: 'No records', colSpan: Math.max(1, opts.headers.length), styles: { halign: 'center', textColor: rgb(BRAND.faint), fontStyle: 'italic' } }]];

  autoTable(doc, {
    head,
    body: body as never,
    startY,
    theme: 'grid',
    margin: { left: M, right: M, top: 50, bottom: 40 },
    styles: { font: 'helvetica', fontSize: 8, cellPadding: 4, overflow: 'linebreak', textColor: rgb(BRAND.ink), lineColor: rgb(BRAND.line), lineWidth: 0.4, valign: 'middle' },
    headStyles: { fillColor: rgb(BRAND.accent), textColor: rgb(BRAND.ink), fontStyle: 'bold', fontSize: 8 },
    alternateRowStyles: { fillColor: rgb(BRAND.tint) },
    didDrawPage: () => {
      const H = doc.internal.pageSize.getHeight();
      const page = doc.getCurrentPageInfo().pageNumber;
      doc.setDrawColor(...rgb(BRAND.line)); doc.setLineWidth(0.5);
      doc.line(M, H - 28, W - M, H - 28);
      doc.setFont('helvetica', 'normal'); doc.setFontSize(7.5); doc.setTextColor(...rgb(BRAND.muted));
      doc.text(`${clean(opts.title)} • ${clean(BRAND.name)}`, M, H - 16);
      doc.text(`Page ${page}`, W - M, H - 16, { align: 'right' });
    },
  });

  return doc;
}

export async function exportToPDF(opts: PdfExportOptions, mode: 'download' | 'print' = 'download'): Promise<void> {
  const doc = await buildTablePdf(opts);
  const file = `${fileStamp(opts.filename)}.pdf`;
  if (mode === 'print') printPdf(doc, opts.title, file);
  else doc.save(file);
}

/** CSV with every cell quoted and a UTF-8 BOM so Excel shows non-Latin text. */
export function exportToCSV(filename: string, headers: string[], rows: Cell[][]): void {
  const q = (v: Cell) => `"${(v === null || v === undefined ? '' : String(v)).replace(/"/g, '""')}"`;
  const csv = [headers.map(q).join(','), ...rows.map(r => headers.map((_, i) => q(r[i])).join(','))].join('\r\n');
  const url = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url; a.download = `${fileStamp(filename)}.csv`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
