/**
 * Shared look and helpers for every PDF the app makes (tables, certificates,
 * transcripts, ID cards). All PDFs are built in the browser with jsPDF, which
 * is loaded on demand so it never sits in the main bundle.
 */

import type { jsPDF } from 'jspdf';

// ── Brand ─────────────────────────────────────────────────────────────────────

export const BRAND = {
  name:     process.env.NEXT_PUBLIC_ORG_NAME || 'Harmony College',
  tagline:  process.env.NEXT_PUBLIC_ORG_TAGLINE || 'Excellence in Technical & Vocational Education',
  logoUrl:  process.env.NEXT_PUBLIC_ORG_LOGO || '/logo2.jpg',
  shortCode: process.env.NEXT_PUBLIC_ORG_CODE || 'HC',
  accent:   '#E9C349',
  accentDark: '#B8932A',
  ink:      '#111111',
  muted:    '#5B5B5B',
  faint:    '#9A9A9A',
  tint:     '#FBF6E6',
  line:     '#D9D2BC',
} as const;

export type RGB = [number, number, number];
export const rgb = (hex: string): RGB => {
  const h = hex.replace('#', '');
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
};

// ── Lazy library loading ─────────────────────────────────────────────────────

export async function loadJsPdf() {
  const mod = await import('jspdf');
  return mod;
}

export async function loadAutoTable() {
  return (await import('jspdf-autotable')).default;
}

/** jsPDF with the settings every document shares. */
export async function newDoc(opts: { orientation?: 'portrait' | 'landscape'; unit?: 'pt' | 'mm'; format?: string | [number, number] } = {}) {
  const { jsPDF } = await loadJsPdf();
  return new jsPDF({
    orientation: opts.orientation ?? 'portrait',
    unit: opts.unit ?? 'pt',
    format: opts.format ?? 'a4',
    compress: true,
  });
}

export function setMeta(doc: jsPDF, title: string, subject: string) {
  doc.setProperties({ title, subject, author: BRAND.name, creator: `${BRAND.name} portal` });
}

// ── Text ──────────────────────────────────────────────────────────────────────

/** Characters the built-in fonts (WinAnsi) can draw. */
const WIN_ANSI_EXTRA = '€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ';
export const isDrawable = (ch: string) => {
  const c = ch.codePointAt(0) ?? 0;
  return c === 10 || c === 9 || (c >= 0x20 && c <= 0x7e) || (c >= 0xa0 && c <= 0xff) || WIN_ANSI_EXTRA.includes(ch);
};
export const needsCanvas = (s: string) => [...s].some(ch => !isDrawable(ch));

/** Drops what Helvetica can't draw so the PDF never shows empty boxes. */
export function clean(v: unknown): string {
  if (v === null || v === undefined || v === '') return '—';
  const s = String(v).normalize('NFC');
  const out = [...s].filter(isDrawable).join('').replace(/[ \t]+/g, ' ').trim();
  return out || '—';
}

/** Safe file-name part. */
export const safeName = (s: string) => s.replace(/[^A-Za-z0-9-]+/g, '_').replace(/^_+|_+$/g, '') || 'document';

export const today = () => new Date().toISOString().slice(0, 10);
export const longDate = (d: string | Date | null | undefined) =>
  d ? new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }) : '—';

/**
 * Text in scripts the built-in fonts lack (e.g. Amharic/Ge'ez) is drawn on a
 * high-resolution canvas with the device's fonts and placed as a PNG.
 * Returns the image and its size in document units.
 */
export function textToImage(text: string, sizePt: number, color: string, opts: { bold?: boolean; serif?: boolean; unitPerPt?: number } = {}) {
  if (typeof document === 'undefined') return null;
  const scale = 6; // ~430 dpi for crisp print
  const family = opts.serif
    ? '"Noto Serif Ethiopic", "Abyssinica SIL", "Nyala", Georgia, serif'
    : '"Noto Sans Ethiopic", "Nyala", "Ebrima", Arial, sans-serif';
  const font = `${opts.bold ? '700 ' : ''}${sizePt * scale}px ${family}`;
  const c = document.createElement('canvas');
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  ctx.font = font;
  const w = Math.ceil(ctx.measureText(text).width) + 4 * scale;
  const h = Math.ceil(sizePt * scale * 1.45);
  c.width = w; c.height = h;
  ctx.font = font;
  ctx.fillStyle = color;
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 2 * scale, h / 2);
  const u = opts.unitPerPt ?? 1;
  return { data: c.toDataURL('image/png'), w: (w / scale) * u, h: (h / scale) * u };
}

/**
 * Draws text with the built-in font, or as a canvas image when it has
 * characters the font can't draw. `y` is the baseline.
 */
export function drawText(doc: jsPDF, text: string, x: number, y: number, o: {
  size: number; color?: string; bold?: boolean; serif?: boolean; italic?: boolean; align?: 'left' | 'center' | 'right';
}) {
  const color = o.color ?? BRAND.ink;
  if (needsCanvas(text)) {
    const unitPerPt = doc.internal.scaleFactor ? 1 / doc.internal.scaleFactor : 1;
    const img = textToImage(text, o.size, color, { bold: o.bold, serif: o.serif, unitPerPt });
    if (img) {
      const left = o.align === 'center' ? x - img.w / 2 : o.align === 'right' ? x - img.w : x;
      try { doc.addImage(img.data, 'PNG', left, y - img.h * 0.68, img.w, img.h); return; } catch { /* fall back below */ }
    }
  }
  doc.setFont(o.serif ? 'times' : 'helvetica', o.bold && o.italic ? 'bolditalic' : o.bold ? 'bold' : o.italic ? 'italic' : 'normal');
  doc.setFontSize(o.size);
  doc.setTextColor(...rgb(color));
  doc.text(clean(text), x, y, { align: o.align ?? 'left' });
}

/** Largest font size (≤ start, ≥ min) at which the text fits the width. */
export function fitSize(doc: jsPDF, text: string, maxWidth: number, start: number, min: number) {
  let size = start;
  while (size > min) {
    doc.setFontSize(size);
    if (doc.getTextWidth(text) <= maxWidth) return size;
    size -= 0.5;
  }
  return min;
}

/** Splits into at most two lines of similar length, at a space. */
export function balancedLines(text: string): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  if (words.length < 2) return [text];
  let best = 1, bestDiff = Infinity;
  for (let i = 1; i < words.length; i++) {
    const diff = Math.abs(words.slice(0, i).join(' ').length - words.slice(i).join(' ').length);
    if (diff < bestDiff) { bestDiff = diff; best = i; }
  }
  return [words.slice(0, best).join(' '), words.slice(best).join(' ')];
}

/**
 * Fits a heading into maxWidth: shrinks first, then wraps onto two balanced
 * lines, shrinking again if needed. Never cut off.
 */
export function fitHeading(doc: jsPDF, text: string, maxWidth: number, start: number, min: number, font: [string, string]) {
  doc.setFont(font[0], font[1]);
  const s1 = fitSize(doc, clean(text), maxWidth, start, min);
  doc.setFontSize(s1);
  if (doc.getTextWidth(clean(text)) <= maxWidth) return { lines: [text], size: s1 };
  const lines = balancedLines(text);
  const longest = lines.reduce((a, b) => (a.length > b.length ? a : b));
  const s2 = fitSize(doc, clean(longest), maxWidth, start, min * 0.75);
  return { lines, size: s2 };
}

// ── Images ────────────────────────────────────────────────────────────────────

const imageCache = new Map<string, Promise<string | null>>();

/** Fetches an image as a data URL (cached). Resolves null on any failure. */
export function loadImage(url: string | null | undefined, timeoutMs = 8000): Promise<string | null> {
  if (!url) return Promise.resolve(null);
  if (url.startsWith('data:')) return Promise.resolve(url);
  const hit = imageCache.get(url);
  if (hit) return hit;
  const p = (async () => {
    try {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), timeoutMs);
      const res = await fetch(url, { credentials: 'include', signal: ctrl.signal });
      clearTimeout(t);
      if (!res.ok) return null;
      const blob = await res.blob();
      if (!blob.type.startsWith('image/')) return null;
      return await new Promise<string | null>(resolve => {
        const r = new FileReader();
        r.onload = () => resolve(typeof r.result === 'string' ? r.result : null);
        r.onerror = () => resolve(null);
        r.readAsDataURL(blob);
      });
    } catch { return null; }
  })();
  imageCache.set(url, p);
  p.then(v => { if (!v) imageCache.delete(url); }); // let a failed load retry later
  return p;
}

export const loadLogo = () => loadImage(BRAND.logoUrl);

export const imageFormat = (dataUrl: string) =>
  dataUrl.startsWith('data:image/png') ? 'PNG' : dataUrl.startsWith('data:image/webp') ? 'WEBP' : 'JPEG';

/** addImage that never throws — a broken image must never stop a PDF. */
export function addImageSafe(doc: jsPDF, data: string | null | undefined, x: number, y: number, w: number, h: number) {
  if (!data) return false;
  try { doc.addImage(data, imageFormat(data), x, y, w, h, undefined, 'FAST'); return true; }
  catch { return false; }
}

/** QR code as a PNG data URL, or null. */
export async function qrDataUrl(text: string, darkHex: string = BRAND.ink): Promise<string | null> {
  try {
    const QR = await import('qrcode');
    return await QR.toDataURL(text, { margin: 0, width: 512, errorCorrectionLevel: 'M', color: { dark: darkHex, light: '#FFFFFF' } });
  } catch { return null; }
}

/** Faint watermark image (uses GState opacity). */
export async function watermark(doc: jsPDF, data: string | null, x: number, y: number, w: number, h: number, opacity = 0.06) {
  if (!data) return;
  try {
    const { GState } = await loadJsPdf();
    doc.saveGraphicsState();
    doc.setGState(new GState({ opacity }));
    addImageSafe(doc, data, x, y, w, h);
    doc.restoreGraphicsState();
  } catch { /* skip watermark */ }
}

// ── Vector ornaments ──────────────────────────────────────────────────────────

/** Double border frame with an inner hairline. */
export function drawFrame(doc: jsPDF, x: number, y: number, w: number, h: number, gap = 2.2) {
  doc.setDrawColor(...rgb(BRAND.accentDark));
  doc.setLineWidth(1.2);
  doc.rect(x, y, w, h);
  doc.setDrawColor(...rgb(BRAND.accent));
  doc.setLineWidth(0.35);
  doc.rect(x + gap, y + gap, w - gap * 2, h - gap * 2);
}

/** Small diamond-and-line corner ornaments inside a frame. */
export function drawCorners(doc: jsPDF, x: number, y: number, w: number, h: number, s = 9) {
  doc.setDrawColor(...rgb(BRAND.accentDark));
  doc.setFillColor(...rgb(BRAND.accent));
  doc.setLineWidth(0.5);
  const corner = (cx: number, cy: number, dx: number, dy: number) => {
    doc.line(cx, cy, cx + dx * s, cy);
    doc.line(cx, cy, cx, cy + dy * s);
    const d = 1.6;
    doc.lines([[d, d], [-d, d], [-d, -d], [d, -d]], cx + dx * 2.6 - 0, cy + dy * 2.6 - d, [1, 1], 'F', true);
  };
  corner(x, y, 1, 1); corner(x + w, y, -1, 1); corner(x, y + h, 1, -1); corner(x + w, y + h, -1, -1);
}

/** Centered rule with a diamond in the middle. */
export function drawOrnamentRule(doc: jsPDF, cx: number, y: number, half: number) {
  doc.setDrawColor(...rgb(BRAND.accent));
  doc.setLineWidth(0.4);
  doc.line(cx - half, y, cx - 3, y);
  doc.line(cx + 3, y, cx + half, y);
  doc.setFillColor(...rgb(BRAND.accentDark));
  doc.lines([[1.6, 1.6], [-1.6, 1.6], [-1.6, -1.6], [1.6, -1.6]], cx, y - 1.6, [1, 1], 'F', true);
}

/** Round seal with two rings, ticks and centred text. */
export function drawSeal(doc: jsPDF, cx: number, cy: number, r: number, label = BRAND.shortCode) {
  doc.setDrawColor(...rgb(BRAND.accentDark));
  doc.setFillColor(...rgb(BRAND.tint));
  doc.setLineWidth(0.8);
  doc.circle(cx, cy, r, 'FD');
  doc.setLineWidth(0.3);
  doc.circle(cx, cy, r * 0.8);
  for (let i = 0; i < 36; i++) {
    const a = (i / 36) * Math.PI * 2;
    doc.line(cx + Math.cos(a) * r * 0.84, cy + Math.sin(a) * r * 0.84, cx + Math.cos(a) * r * 0.94, cy + Math.sin(a) * r * 0.94);
  }
  doc.setFont('times', 'bold');
  doc.setTextColor(...rgb(BRAND.accentDark));
  doc.setFontSize(r * 1.25);
  doc.text(clean(label), cx, cy + r * 0.16, { align: 'center' });
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(Math.max(3.2, r * 0.32));
  doc.text('OFFICIAL SEAL', cx, cy + r * 0.55, { align: 'center' });
}

/** Signature line with name/role underneath. */
export function drawSignature(doc: jsPDF, cx: number, y: number, width: number, role: string, name?: string, unitPt = 1) {
  doc.setDrawColor(...rgb(BRAND.ink));
  doc.setLineWidth(0.3);
  doc.line(cx - width / 2, y, cx + width / 2, y);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5 * unitPt);
  doc.setTextColor(...rgb(BRAND.ink));
  if (name) doc.text(clean(name), cx, y + 4.2 * unitPt, { align: 'center' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5 * unitPt);
  doc.setTextColor(...rgb(BRAND.muted));
  doc.text(clean(role), cx, y + (name ? 8 : 4.2) * unitPt, { align: 'center' });
}

// ── Output ────────────────────────────────────────────────────────────────────

export function blobUrl(doc: jsPDF, title?: string) {
  if (title) doc.setProperties({ title });
  return URL.createObjectURL(doc.output('blob'));
}
