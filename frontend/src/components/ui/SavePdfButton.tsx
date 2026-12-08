'use client';

/**
 * One button → small menu: Print / Download PDF (and optionally CSV).
 * `build` runs at click time, so the PDF holds exactly the rows on screen
 * with the current filters and search.
 */

import React, { useEffect, useId, useRef, useState } from 'react';
import { FileDown, Loader2, Printer, FileSpreadsheet, ChevronDown, AlertTriangle } from 'lucide-react';
import type { PdfExportOptions } from '@/src/utils/exportUtils';

type Mode = 'print' | 'download' | 'csv';

export function SavePdfButton({ build, compact = false, csv = false, label = 'Save PDF', className = '', disabled = false }: {
  build: () => PdfExportOptions | Promise<PdfExportOptions>;
  /** Icon only on phones. */
  compact?: boolean;
  /** Also offer a CSV download. */
  csv?: boolean;
  label?: string;
  className?: string;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<Mode | null>(null);
  const [failed, setFailed] = useState(false);
  const btnRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const itemsRef = useRef<(HTMLButtonElement | null)[]>([]);
  const menuId = useId();

  const items: { mode: Mode; label: string; hint: string; icon: React.ReactNode }[] = [
    { mode: 'print', label: 'Print', hint: 'Open the print dialog', icon: <Printer className="w-4 h-4" /> },
    { mode: 'download', label: 'Download PDF', hint: 'Save the file to this device', icon: <FileDown className="w-4 h-4" /> },
    ...(csv ? [{ mode: 'csv' as Mode, label: 'Download CSV', hint: 'Open in Excel or Sheets', icon: <FileSpreadsheet className="w-4 h-4" /> }] : []),
  ];

  // Focus the first item on open; close on outside click.
  useEffect(() => {
    if (!open) return;
    itemsRef.current[0]?.focus();
    const onDown = (e: MouseEvent) => {
      if (!menuRef.current?.contains(e.target as Node) && !btnRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);

  useEffect(() => {
    if (!failed) return;
    const t = setTimeout(() => setFailed(false), 3000);
    return () => clearTimeout(t);
  }, [failed]);

  const close = (focusButton = true) => { setOpen(false); if (focusButton) btnRef.current?.focus(); };

  const onMenuKey = (e: React.KeyboardEvent) => {
    const list = itemsRef.current.filter(Boolean) as HTMLButtonElement[];
    const i = list.indexOf(document.activeElement as HTMLButtonElement);
    if (e.key === 'ArrowDown') { e.preventDefault(); list[(i + 1) % list.length]?.focus(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); list[(i - 1 + list.length) % list.length]?.focus(); }
    else if (e.key === 'Home') { e.preventDefault(); list[0]?.focus(); }
    else if (e.key === 'End') { e.preventDefault(); list[list.length - 1]?.focus(); }
    else if (e.key === 'Escape' || e.key === 'Tab') { if (e.key === 'Escape') e.preventDefault(); close(e.key === 'Escape'); }
  };

  const run = async (mode: Mode) => {
    close();
    setBusy(mode); setFailed(false);
    try {
      const opts = await build();
      const { exportToPDF, exportToCSV } = await import('@/src/utils/exportUtils');
      if (mode === 'csv') exportToCSV(opts.filename, opts.headers, opts.rows);
      else await exportToPDF(opts, mode);
    } catch (e) {
      console.error('PDF export failed', e);
      setFailed(true);
    } finally {
      setBusy(null);
    }
  };

  const text = failed ? 'Could not make PDF' : busy === 'print' ? 'Preparing…' : busy ? 'Saving…' : label;

  return (
    <div className={`relative inline-block ${className}`}>
      <button
        ref={btnRef}
        type="button"
        disabled={disabled || !!busy}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        title={label}
        onClick={() => setOpen(o => !o)}
        onKeyDown={e => { if (e.key === 'ArrowDown' && !open) { e.preventDefault(); setOpen(true); } }}
        className={`inline-flex items-center gap-1.5 h-9 px-3 rounded-xl border text-xs font-semibold transition-colors disabled:opacity-60 disabled:cursor-not-allowed
          ${failed
            ? 'border-(--status-danger-border) bg-(--status-danger-bg) text-(--status-danger)'
            : 'border-(--border-default) bg-(--hover-overlay) text-(--text-secondary) hover:text-(--text-primary) hover:border-(--brand-gold)'}`}
      >
        {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : failed ? <AlertTriangle className="w-4 h-4" /> : <FileDown className="w-4 h-4" />}
        <span className={compact ? 'hidden sm:inline' : ''} aria-live="polite">{text}</span>
        {!busy && !failed && <ChevronDown className={`w-3.5 h-3.5 ${compact ? 'hidden sm:inline' : ''}`} />}
      </button>

      {open && (
        <div
          ref={menuRef}
          id={menuId}
          role="menu"
          aria-label={label}
          onKeyDown={onMenuKey}
          className="absolute right-0 z-50 mt-1.5 w-56 rounded-xl border p-1 shadow-xl bg-(--bg-modal) border-(--border-default)"
        >
          {items.map((it, i) => (
            <button
              key={it.mode}
              ref={el => { itemsRef.current[i] = el; }}
              role="menuitem"
              type="button"
              tabIndex={-1}
              onClick={() => run(it.mode)}
              className="w-full flex items-start gap-2.5 px-3 py-2 rounded-lg text-left hover:bg-(--hover-overlay) focus:bg-(--hover-overlay) focus:outline-none"
            >
              <span className="mt-0.5 text-(--brand-gold)">{it.icon}</span>
              <span>
                <span className="block text-xs font-semibold text-(--text-primary)">{it.label}</span>
                <span className="block text-[11px] text-(--text-muted)">{it.hint}</span>
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
