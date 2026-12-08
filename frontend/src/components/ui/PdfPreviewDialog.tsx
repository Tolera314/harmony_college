'use client';

/**
 * Shows the real PDF (what you see is exactly what prints) with Download and
 * Print buttons. Works for any document module: give it `build(data)`.
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { X, FileDown, Printer, Loader2, AlertTriangle, ShieldX } from 'lucide-react';
import type { jsPDF } from 'jspdf';

type Phase = 'loading' | 'building' | 'ready' | 'error' | 'invalid';

export interface PdfPreviewDialogProps<D> {
  open: boolean;
  onClose: () => void;
  title: string;
  /** Data already in hand … */
  data?: D | null;
  /** … or loaded when the dialog opens. */
  loadData?: () => Promise<D>;
  build: (data: D) => Promise<jsPDF>;
  fileName: (data: D) => string;
  /** Return a reason to refuse download/print (e.g. a revoked certificate). */
  invalidReason?: (data: D) => string | null;
  orientation?: 'portrait' | 'landscape';
  /** Width/height ratio of one page when it isn't A4 (e.g. ID card). */
  aspect?: number;
  note?: React.ReactNode;
  /** Extra controls above the preview (e.g. a layout picker); changing `deps` rebuilds. */
  toolbar?: React.ReactNode;
  deps?: unknown[];
  /** Called after each print/download (e.g. to log it on the server). */
  onDone?: (mode: 'print' | 'download', data: D) => void;
}

export function PdfPreviewDialog<D>(p: PdfPreviewDialogProps<D>) {
  const { open, onClose } = p;
  const [phase, setPhase] = useState<Phase>('loading');
  const [message, setMessage] = useState('');
  const [url, setUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState<'print' | 'download' | null>(null);
  const [actionError, setActionError] = useState<{ mode: 'print' | 'download'; text: string } | null>(null);
  const docRef = useRef<jsPDF | null>(null);
  const dataRef = useRef<D | null>(null);
  const urlRef = useRef<string | null>(null);

  const revoke = () => { if (urlRef.current) URL.revokeObjectURL(urlRef.current); urlRef.current = null; setUrl(null); };

  const deps = p.deps ?? [];
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    (async () => {
      revoke(); docRef.current = null; setActionError(null);
      try {
        let data: D | null = p.data ?? null;
        if (!data && p.loadData) { setPhase('loading'); data = (await p.loadData()) as D; }
        if (cancelled) return;
        if (!data) { setPhase('error'); setMessage('There is nothing to show.'); return; }
        dataRef.current = data;
        const bad = p.invalidReason?.(data);
        if (bad) { setPhase('invalid'); setMessage(bad); return; }
        setPhase('building');
        const doc = await p.build(data);
        if (cancelled) return;
        docRef.current = doc;
        const u = URL.createObjectURL(doc.output('blob'));
        urlRef.current = u; setUrl(u); setPhase('ready');
      } catch (e) {
        if (cancelled) return;
        console.error('PDF preview failed', e);
        setPhase('error'); setMessage(e instanceof Error ? e.message : 'The document could not be made.');
      }
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, p.data, ...deps]);

  // Revoke on unmount / close.
  useEffect(() => () => revoke(), []);
  useEffect(() => { if (!open) revoke(); }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const act = useCallback(async (mode: 'print' | 'download') => {
    const doc = docRef.current, data = dataRef.current;
    if (!doc || !data) return;
    setBusy(mode); setActionError(null);
    try {
      const name = p.fileName(data);
      if (mode === 'download') doc.save(name);
      else (await import('@/src/utils/pdfPrint')).printPdf(doc, name.replace(/\.pdf$/i, ''), name);
      p.onDone?.(mode, data);
    } catch (e) {
      setActionError({ mode, text: mode === 'print' ? 'Could not print' : 'Could not download' });
      console.error(e);
    } finally {
      setTimeout(() => setBusy(null), 400);
    }
  }, [p]);

  if (!open || typeof document === 'undefined') return null;

  const ratio = p.aspect ?? (p.orientation === 'landscape' ? 297 / 210 : 210 / 297);
  const landscape = ratio > 1;

  return createPortal(
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-3 sm:p-6" role="dialog" aria-modal="true" aria-label={p.title}>
      <div className="absolute inset-0 bg-black/60 backdrop-blur-xs" onClick={onClose} />
      <div className={`relative w-full ${landscape ? 'max-w-5xl' : 'max-w-3xl'} max-h-full flex flex-col rounded-2xl border shadow-2xl bg-(--bg-modal) border-(--border-default)`}>
        <div className="flex items-center justify-between gap-3 px-5 py-3.5 border-b border-(--border-default)">
          <h2 className="font-serif text-lg font-bold text-(--text-primary) truncate">{p.title}</h2>
          <button onClick={onClose} aria-label="Close preview" className="p-2 rounded-lg hover:bg-(--hover-overlay) text-(--text-muted)"><X className="w-5 h-5" /></button>
        </div>

        {p.toolbar && <div className="px-5 pt-3">{p.toolbar}</div>}

        <div className="flex-1 min-h-0 overflow-auto p-4 sm:p-5">
          <div className="mx-auto w-full rounded-lg overflow-hidden border border-(--border-subtle) bg-[#525659]"
            style={{ aspectRatio: String(ratio), maxHeight: '68vh', maxWidth: `calc(68vh * ${ratio})` }}>
            {phase === 'ready' && url ? (
              <iframe title={`${p.title} preview`} src={`${url}#toolbar=0&navpanes=0&view=Fit`} className="w-full h-full bg-white" />
            ) : (
              <div className="w-full h-full flex flex-col items-center justify-center gap-3 text-center p-6 text-white/85">
                {(phase === 'loading' || phase === 'building') && (
                  <><Loader2 className="w-7 h-7 animate-spin" /><p className="text-sm">{phase === 'loading' ? 'Loading the details…' : 'Preparing the document…'}</p></>
                )}
                {phase === 'error' && (
                  <><AlertTriangle className="w-7 h-7 text-amber-300" /><p className="text-sm font-semibold">The document could not be made.</p><p className="text-xs opacity-80 max-w-sm">{message}</p></>
                )}
                {phase === 'invalid' && (
                  <><ShieldX className="w-8 h-8 text-red-300" /><p className="text-sm font-semibold">This document is not valid</p><p className="text-xs opacity-80 max-w-sm">{message}</p></>
                )}
              </div>
            )}
          </div>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-5 py-3.5 border-t border-(--border-default)">
          <p className="text-[11px] text-(--text-muted) max-w-md">
            {p.note ?? 'This is the exact PDF that will be printed or saved.'}
          </p>
          <div className="flex items-center gap-2 shrink-0">
            {actionError && <span role="alert" className="text-[11px] font-semibold text-(--status-danger)">{actionError.text}</span>}
            <button type="button" onClick={() => act('download')} disabled={phase !== 'ready' || !!busy}
              className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-xl border text-xs font-semibold border-(--border-default) bg-(--hover-overlay) text-(--text-primary) hover:border-(--brand-gold) disabled:opacity-50 disabled:cursor-not-allowed">
              {busy === 'download' ? <Loader2 className="w-4 h-4 animate-spin" /> : <FileDown className="w-4 h-4" />} Download PDF
            </button>
            <button type="button" onClick={() => act('print')} disabled={phase !== 'ready' || !!busy}
              className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-xl text-xs font-bold disabled:opacity-50 disabled:cursor-not-allowed"
              style={{ background: 'linear-gradient(135deg, var(--brand-gold-dark), var(--brand-gold))', color: 'var(--text-inverse)' }}>
              {busy === 'print' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Printer className="w-4 h-4" />} Print
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
