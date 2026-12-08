/**
 * Transcript / academic report — A4 portrait, same look as the certificate.
 * The assessments table flows onto more pages with a short header; the
 * signatures and seal always sit on the last page; "Page X of Y" at the end.
 */

import type { jsPDF } from 'jspdf';
import {
  BRAND, addImageSafe, blobUrl, clean, drawFrame, drawSeal, drawSignature, drawText, loadAutoTable, loadImage,
  loadLogo, longDate, needsCanvas, newDoc, qrDataUrl, rgb, safeName, setMeta,
} from '../pdfTheme';
import { printPdf } from '../pdfPrint';

export interface TranscriptCourse {
  code: string; name: string; creditHours?: number | null; ects?: number | null;
  grade?: string | null; gradePoints?: number | null; qualityPoints?: number | null; status?: string | null;
}
export interface TranscriptPeriod { label: string; courses: TranscriptCourse[] }
export interface TranscriptData {
  student: {
    fullName: string; studentId: string; program: string; department?: string | null;
    programType?: string | null; duration?: string | null; yearLevel?: number | null;
    admittedAt?: string | Date | null; status?: string | null;
    gpa?: number | null; totalCredits?: number | null; photoUrl?: string | null;
  };
  periods: TranscriptPeriod[];
  /** "Official Academic Transcript" by default. */
  title?: string;
  reference?: string | null;
  issuedAt?: string | Date;
}

export const transcriptFileName = (d: TranscriptData) =>
  `Transcript_${safeName(d.student.studentId)}_${safeName(d.student.fullName)}.pdf`;

const M = 40;

export async function buildTranscriptPdf(d: TranscriptData): Promise<jsPDF> {
  const [doc, autoTable, logo, photo] = await Promise.all([
    newDoc({ orientation: 'portrait', unit: 'pt' }), loadAutoTable(), loadLogo(), loadImage(d.student.photoUrl),
  ]);
  const title = d.title ?? 'Official Academic Transcript';
  setMeta(doc, `${title} — ${d.student.fullName}`, title);
  const W = doc.internal.pageSize.getWidth();
  const H = doc.internal.pageSize.getHeight();
  const s = d.student;

  // ── Full header (page 1)
  drawFrame(doc, 18, 18, W - 36, H - 36, 3);
  addImageSafe(doc, logo, M, 34, 44, 44);
  doc.setFont('times', 'bold'); doc.setFontSize(18); doc.setTextColor(...rgb(BRAND.ink));
  doc.text(clean(BRAND.name), M + 54, 54);
  doc.setFont('helvetica', 'normal'); doc.setFontSize(8.5); doc.setTextColor(...rgb(BRAND.muted));
  doc.text(clean(BRAND.tagline), M + 54, 67);
  doc.setFont('times', 'bolditalic'); doc.setFontSize(15); doc.setTextColor(...rgb(BRAND.accentDark));
  doc.text(clean(title), W - M, 54, { align: 'right' });
  doc.setFont('helvetica', 'normal'); doc.setFontSize(8); doc.setTextColor(...rgb(BRAND.muted));
  doc.text(`Issued ${clean(longDate(d.issuedAt ?? new Date()))}`, W - M, 67, { align: 'right' });
  if (d.reference) doc.text(`Ref. ${clean(d.reference)}`, W - M, 77, { align: 'right' });
  doc.setDrawColor(...rgb(BRAND.accent)); doc.setLineWidth(1.6);
  doc.line(M, 88, W - M, 88);

  // ── Student block
  const photoW = 62, photoH = 78;
  const hasPhoto = !!photo;
  if (hasPhoto) {
    doc.setDrawColor(...rgb(BRAND.accentDark)); doc.setLineWidth(0.6);
    doc.rect(W - M - photoW - 2, 98, photoW + 4, photoH + 4);
    addImageSafe(doc, photo, W - M - photoW, 100, photoW, photoH);
  }
  const fields: [string, string][] = [
    ['Student name', s.fullName],
    ['Student ID', s.studentId],
    ['Program', s.program],
    ['Department', s.department ?? '—'],
    ['Program type', s.programType === 'SHORT_PROGRAM' ? `Short program${s.duration ? ` (${s.duration})` : ''}` : s.programType === 'TVET' ? 'TVET' : (s.programType ?? '—')],
    ['Admitted', longDate(s.admittedAt)],
    ['Status', s.status ?? '—'],
  ];
  const colW = (W - M * 2 - (hasPhoto ? photoW + 16 : 0)) / 2;
  fields.forEach(([k, v], i) => {
    const x = M + (i % 2) * colW, y = 108 + Math.floor(i / 2) * 22;
    doc.setFont('helvetica', 'normal'); doc.setFontSize(7); doc.setTextColor(...rgb(BRAND.faint));
    doc.text(k.toUpperCase(), x, y);
    if (needsCanvas(v)) drawText(doc, v, x, y + 11, { size: 9.5, bold: true });
    else {
      doc.setFont('helvetica', 'bold'); doc.setFontSize(9.5); doc.setTextColor(...rgb(BRAND.ink));
      doc.text((doc.splitTextToSize(clean(v), colW - 10) as string[])[0], x, y + 11);
    }
  });

  // ── Assessments table (all periods; period rows as group headers)
  const body: unknown[][] = [];
  for (const p of d.periods) {
    body.push([{ content: clean(p.label), colSpan: 6, styles: { fillColor: rgb(BRAND.tint), fontStyle: 'bold', textColor: rgb(BRAND.accentDark) } }]);
    if (p.courses.length === 0) body.push([{ content: 'No courses', colSpan: 6, styles: { halign: 'center', textColor: rgb(BRAND.faint) } }]);
    for (const c of p.courses) {
      body.push([clean(c.code), clean(c.name), clean(c.creditHours), clean(c.ects), clean(c.grade), c.qualityPoints != null ? c.qualityPoints.toFixed(2) : '—']);
    }
  }
  if (body.length === 0) body.push([{ content: 'No academic records yet', colSpan: 6, styles: { halign: 'center', textColor: rgb(BRAND.faint) } }]);

  const shortHeader = () => {
    drawFrame(doc, 18, 18, W - 36, H - 36, 3);
    doc.setFont('times', 'bold'); doc.setFontSize(11); doc.setTextColor(...rgb(BRAND.ink));
    doc.text(`${clean(BRAND.name)} — ${clean(title)}`, M, 44);
    doc.setFont('helvetica', 'normal'); doc.setFontSize(8.5); doc.setTextColor(...rgb(BRAND.muted));
    doc.text(`${clean(s.fullName)} • ${clean(s.studentId)} (continued)`, W - M, 44, { align: 'right' });
    doc.setDrawColor(...rgb(BRAND.accent)); doc.setLineWidth(0.8);
    doc.line(M, 52, W - M, 52);
  };

  autoTable(doc, {
    startY: 108 + Math.ceil(fields.length / 2) * 22 + (hasPhoto ? 6 : 0),
    head: [['Code', 'Course', 'Cr. Hrs', 'ECTS', 'Grade', 'Quality Pts']],
    body: body as never,
    theme: 'grid',
    margin: { left: M, right: M, top: 64, bottom: 54 },
    styles: { font: 'helvetica', fontSize: 8.5, cellPadding: 4, overflow: 'linebreak', lineColor: rgb(BRAND.line), lineWidth: 0.4, textColor: rgb(BRAND.ink) },
    headStyles: { fillColor: rgb(BRAND.accent), textColor: rgb(BRAND.ink), fontStyle: 'bold' },
    columnStyles: { 0: { cellWidth: 62, font: 'courier' }, 2: { halign: 'center', cellWidth: 46 }, 3: { halign: 'center', cellWidth: 40 }, 4: { halign: 'center', cellWidth: 42, fontStyle: 'bold' }, 5: { halign: 'center', cellWidth: 62 } },
    didDrawPage: data => { if (data.pageNumber > 1) shortHeader(); },
  });

  // ── Summary + signatures on the last page (new page if they don't fit)
  const lastY = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 300;
  const blockH = 150;
  let y = lastY + 18;
  if (y + blockH > H - 54) { doc.addPage(); shortHeader(); y = 76; }

  doc.setFillColor(...rgb(BRAND.tint)); doc.setDrawColor(...rgb(BRAND.line)); doc.setLineWidth(0.5);
  doc.roundedRect(M, y, W - M * 2, 36, 4, 4, 'FD');
  const summary: [string, string][] = [
    ['Cumulative GPA', s.gpa != null ? s.gpa.toFixed(2) : '—'],
    ['Total credits', s.totalCredits != null ? String(s.totalCredits) : String(d.periods.flatMap(p => p.courses).reduce((a, c) => a + (c.creditHours ?? 0), 0))],
    ['Courses', String(d.periods.reduce((a, p) => a + p.courses.length, 0))],
    ['Periods', String(d.periods.length)],
  ];
  const sw = (W - M * 2) / summary.length;
  summary.forEach(([k, v], i) => {
    const x = M + sw * i + sw / 2;
    doc.setFont('helvetica', 'normal'); doc.setFontSize(7); doc.setTextColor(...rgb(BRAND.muted));
    doc.text(k.toUpperCase(), x, y + 13, { align: 'center' });
    doc.setFont('helvetica', 'bold'); doc.setFontSize(12); doc.setTextColor(...rgb(BRAND.ink));
    doc.text(clean(v), x, y + 28, { align: 'center' });
  });

  doc.setFont('helvetica', 'normal'); doc.setFontSize(7); doc.setTextColor(...rgb(BRAND.muted));
  doc.text('IP = in progress. This transcript is valid only with the registrar\'s signature and the college seal.', M, y + 50, { maxWidth: W - M * 2 });

  const sigY = y + 110;
  drawSignature(doc, M + 90, sigY, 150, 'Registrar');
  drawSignature(doc, W - M - 90, sigY, 150, 'Date');
  drawSeal(doc, W / 2, sigY - 14, 30);

  // Verification QR (student ID based) — small, bottom-left of the block
  const qr = await qrDataUrl(`${BRAND.shortCode}-TR|${s.studentId}|${new Date(d.issuedAt ?? Date.now()).toISOString().slice(0, 10)}`);
  addImageSafe(doc, qr, M, sigY + 14, 36, 36);

  // ── Page X of Y
  const total = doc.getNumberOfPages();
  for (let i = 1; i <= total; i++) {
    doc.setPage(i);
    doc.setFont('helvetica', 'normal'); doc.setFontSize(7.5); doc.setTextColor(...rgb(BRAND.muted));
    doc.text(`${clean(title)} • ${clean(s.fullName)} • ${clean(BRAND.name)}`, M, H - 30);
    doc.text(`Page ${i} of ${total}`, W - M, H - 30, { align: 'right' });
  }
  return doc;
}

export async function downloadTranscript(d: TranscriptData) {
  (await buildTranscriptPdf(d)).save(transcriptFileName(d));
}
export async function printTranscriptPdf(d: TranscriptData) {
  printPdf(await buildTranscriptPdf(d), transcriptFileName(d).replace(/\.pdf$/, ''), transcriptFileName(d));
}
export async function transcriptPreviewUrl(d: TranscriptData) {
  return blobUrl(await buildTranscriptPdf(d));
}

/** Maps the registrar API's transcript payload. */
export function transcriptFromApi(api: Record<string, any>, photoUrl?: string | null): TranscriptData {
  const st = api.student ?? {};
  return {
    student: {
      fullName: st.fullName ?? '—', studentId: st.studentId ?? '—', program: st.program ?? '—',
      department: st.department, programType: st.programType, duration: st.shortProgramDuration,
      yearLevel: st.yearLevel, admittedAt: st.admittedAt, status: st.status, gpa: st.gpa, totalCredits: st.totalCredits,
      photoUrl: photoUrl ?? st.photoUrl ?? null,
    },
    periods: (api.semesters ?? []).map((p: any) => ({
      label: p.periodType === 'TRAINING_PERIOD' ? `${p.semesterName} — ${p.academicYear}` : `${p.academicYear} — ${p.semesterName}`,
      courses: p.courses ?? [],
    })),
  };
}
