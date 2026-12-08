/**
 * Prints the generated PDF itself (not a re-rendered web page):
 * hidden iframe → print(); falls back to a new tab, then to a download.
 */

import type { jsPDF } from 'jspdf';

export function printPdf(doc: jsPDF, title: string, fileName: string): void {
  doc.setProperties({ title });
  const url = URL.createObjectURL(doc.output('blob'));

  const frame = document.createElement('iframe');
  frame.setAttribute('aria-hidden', 'true');
  frame.title = title;
  Object.assign(frame.style, {
    position: 'fixed', right: '0', bottom: '0', width: '0', height: '0', border: '0', visibility: 'hidden',
  });

  const cleanup = () => {
    frame.remove();
    URL.revokeObjectURL(url);
  };

  const fallback = () => {
    // (no 'noopener' here: with it, window.open always returns null)
    const tab = window.open(url, '_blank');
    if (!tab) doc.save(fileName);
  };

  frame.onload = () => {
    window.setTimeout(() => {
      try {
        const w = frame.contentWindow;
        if (!w) throw new Error('no frame window');
        w.focus();
        w.print();
      } catch {
        fallback();
      }
    }, 300);
  };

  frame.src = url;
  document.body.appendChild(frame);
  window.setTimeout(cleanup, 60_000);
}
