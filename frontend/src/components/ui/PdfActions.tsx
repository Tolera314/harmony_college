'use client';

/** Download PDF + Print buttons for one designed document (receipt, etc.). */

import React, { useState } from 'react';
import { FileDown, Printer, Loader2 } from 'lucide-react';
import type { jsPDF } from 'jspdf';

export function PdfActions({ build, fileName, title, className = '' }: {
  build: () => Promise<jsPDF>;
  fileName: string;
  title: string;
  className?: string;
}) {
  const [busy, setBusy] = useState<'print' | 'download' | null>(null);
  const [error, setError] = useState<string | null>(null);

  const run = async (mode: 'print' | 'download') => {
    setBusy(mode); setError(null);
    try {
      const doc = await build();
      if (mode === 'download') doc.save(fileName);
      else (await import('@/src/utils/pdfPrint')).printPdf(doc, title, fileName);
    } catch (e) {
      console.error(e);
      setError(mode === 'print' ? 'Could not print' : 'Could not make PDF');
      setTimeout(() => setError(null), 3000);
    } finally { setBusy(null); }
  };

  return (
    <div className={`flex items-center gap-2 ${className}`}>
      {error && <span role="alert" className="text-[11px] font-semibold text-(--status-danger)">{error}</span>}
      <button type="button" onClick={() => run('download')} disabled={!!busy}
        className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-xl border text-xs font-semibold border-(--border-default) bg-(--hover-overlay) text-(--text-primary) hover:border-(--brand-gold) disabled:opacity-50">
        {busy === 'download' ? <Loader2 className="w-4 h-4 animate-spin" /> : <FileDown className="w-4 h-4" />}
        {busy === 'download' ? 'Saving…' : 'Download PDF'}
      </button>
      <button type="button" onClick={() => run('print')} disabled={!!busy}
        className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-xl text-xs font-bold disabled:opacity-50"
        style={{ background: 'linear-gradient(135deg, var(--brand-gold-dark), var(--brand-gold))', color: 'var(--text-inverse)' }}>
        {busy === 'print' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Printer className="w-4 h-4" />}
        {busy === 'print' ? 'Preparing…' : 'Print'}
      </button>
    </div>
  );
}
