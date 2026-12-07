'use client';

/**
 * WheelDatePicker — a date field that opens three scrollable wheels
 * (Day / Month / Year). Scroll each column up or down, the row in the
 * highlighted band is selected, then press "Done".
 *
 * • Value in/out is an ISO date string "YYYY-MM-DD" (same as <input type="date">),
 *   so it drops in wherever a native date input was used.
 * • Mouse wheel, touch drag, tapping a row and ArrowUp/ArrowDown all work.
 * • Desktop: popover under the field. Mobile: bottom sheet.
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Calendar, ChevronDown } from 'lucide-react';

const ITEM_H  = 40;            // px height of one row
const VISIBLE = 5;             // rows visible in a wheel (odd → one centered)
const PAD     = ITEM_H * Math.floor(VISIBLE / 2);

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December'];

const daysIn = (year: number, monthIdx: number) => new Date(year, monthIdx + 1, 0).getDate();
const pad2   = (n: number) => String(n).padStart(2, '0');

function parseIso(v: string | undefined | null): { y: number; m: number; d: number } | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v ?? '');
  if (!match) return null;
  return { y: +match[1], m: +match[2] - 1, d: +match[3] };
}

// ── One scrollable column ────────────────────────────────────────────────────
function Wheel({ items, index, onChange, label }: {
  items: string[]; index: number; onChange: (i: number) => void; label: string;
}) {
  const ref   = useRef<HTMLDivElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Keep the scroll position in step with the selected index.
  useEffect(() => {
    const el = ref.current;
    if (el && Math.round(el.scrollTop / ITEM_H) !== index) el.scrollTop = index * ITEM_H;
  }, [index, items.length]);

  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

  const onScroll = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      const el = ref.current;
      if (!el) return;
      const i = Math.max(0, Math.min(items.length - 1, Math.round(el.scrollTop / ITEM_H)));
      if (i !== index) onChange(i);
    }, 90);
  };

  const scrollToIdx = (i: number) => {
    const clamped = Math.max(0, Math.min(items.length - 1, i));
    ref.current?.scrollTo({ top: clamped * ITEM_H, behavior: 'smooth' });
    onChange(clamped);
  };

  return (
    <div className="relative flex-1 min-w-0">
      <div
        ref={ref}
        role="listbox"
        aria-label={label}
        aria-activedescendant={`${label}-${index}`}
        tabIndex={0}
        onScroll={onScroll}
        onKeyDown={e => {
          if (e.key === 'ArrowDown') { e.preventDefault(); scrollToIdx(index + 1); }
          if (e.key === 'ArrowUp')   { e.preventDefault(); scrollToIdx(index - 1); }
        }}
        className="overflow-y-scroll snap-y snap-mandatory focus:outline-none [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        style={{
          height: ITEM_H * VISIBLE,
          paddingBlock: PAD,
          maskImage: 'linear-gradient(to bottom, transparent, black 30%, black 70%, transparent)',
          WebkitMaskImage: 'linear-gradient(to bottom, transparent, black 30%, black 70%, transparent)',
        }}
      >
        {items.map((item, i) => (
          <div
            key={item + i}
            id={`${label}-${i}`}
            role="option"
            aria-selected={i === index}
            onClick={() => scrollToIdx(i)}
            className="snap-center flex items-center justify-center text-sm font-sans cursor-pointer select-none transition-all"
            style={{
              height: ITEM_H,
              color:      i === index ? 'var(--text-primary)' : 'var(--text-faint)',
              fontWeight: i === index ? 700 : 400,
              transform:  i === index ? 'scale(1.06)' : 'scale(0.94)',
            }}
          >
            {item}
          </div>
        ))}
      </div>
    </div>
  );
}

// ── Field + picker ───────────────────────────────────────────────────────────
export interface WheelDatePickerProps {
  id?:          string;
  value:        string;                 // "YYYY-MM-DD" or ''
  onChange:     (value: string) => void;
  minYear?:     number;
  maxYear?:     number;
  /** Year shown first when the field is still empty. */
  defaultYear?: number;
  placeholder?: string;
  error?:       boolean;
  required?:    boolean;
  /** Show the calendar icon inside the field (left). */
  withIcon?:    boolean;
  className?:   string;
  style?:       React.CSSProperties;
}

export function WheelDatePicker({
  id, value, onChange, minYear, maxYear, defaultYear, placeholder = 'Select date',
  error, required, withIcon = true, className, style,
}: WheelDatePickerProps) {
  const thisYear = new Date().getFullYear();
  const lo = minYear ?? thisYear - 100;
  const hi = maxYear ?? thisYear;

  const years = useMemo(() => {
    const list: number[] = [];
    for (let y = hi; y >= lo; y--) list.push(y);   // newest first
    return list;
  }, [lo, hi]);

  const [open, setOpen]   = useState(false);
  const [draft, setDraft] = useState({ y: hi, m: 0, d: 1 });
  const wrapRef = useRef<HTMLDivElement>(null);

  const openPicker = () => {
    const cur = parseIso(value);
    const startYear = Math.min(hi, Math.max(lo, defaultYear ?? thisYear - 20));
    setDraft(cur
      ? { y: Math.min(hi, Math.max(lo, cur.y)), m: cur.m, d: cur.d }
      : { y: startYear, m: 0, d: 1 });
    setOpen(true);
  };

  const close = useCallback(() => setOpen(false), []);

  // Close on outside click / Escape
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => { if (!wrapRef.current?.contains(e.target as Node)) close(); };
    const onKey  = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey); };
  }, [open, close]);

  const maxDay = daysIn(draft.y, draft.m);
  const day    = Math.min(draft.d, maxDay);
  const days   = useMemo(() => Array.from({ length: maxDay }, (_, i) => pad2(i + 1)), [maxDay]);

  const commit = () => {
    onChange(`${draft.y}-${pad2(draft.m + 1)}-${pad2(day)}`);
    close();
  };

  const parsed  = parseIso(value);
  const display = parsed ? `${parsed.d} ${MONTHS[parsed.m]} ${parsed.y}` : '';

  return (
    <div ref={wrapRef} className="relative">
      {withIcon && (
        <Calendar className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 pointer-events-none" style={{ color: 'var(--text-faint)' }} />
      )}
      <button
        id={id}
        type="button"
        onClick={() => (open ? close() : openPicker())}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-invalid={error || undefined}
        aria-required={required || undefined}
        className={className ?? `w-full py-3 rounded-xl border text-sm font-sans text-left transition-colors focus:outline-none flex items-center justify-between ${withIcon ? 'pl-10 pr-3' : 'px-4'}`}
        style={style ?? {
          backgroundColor: 'var(--bg-input)',
          borderColor: error ? 'var(--status-danger)' : open ? 'var(--brand-gold)' : 'var(--border-default)',
          color: display ? 'var(--text-primary)' : 'var(--text-faint)',
        }}
      >
        <span>{display || placeholder}</span>
        <ChevronDown className={`w-4 h-4 shrink-0 transition-transform ${open ? 'rotate-180' : ''}`} style={{ color: 'var(--text-faint)' }} />
      </button>

      {open && (
        <>
          {/* Mobile backdrop */}
          <div className="fixed inset-0 z-[60] bg-black/50 sm:hidden" onClick={close} />
          <div
            role="dialog"
            aria-label="Choose date"
            className="fixed inset-x-0 bottom-0 z-[61] rounded-t-2xl sm:absolute sm:inset-x-auto sm:bottom-auto sm:left-0 sm:top-full sm:mt-2 sm:w-[320px] sm:rounded-2xl border shadow-2xl p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] sm:pb-4"
            style={{ backgroundColor: 'var(--bg-base)', borderColor: 'var(--border-default)' }}
          >
            <div className="flex justify-between text-[10px] font-mono uppercase tracking-widest mb-2 px-1" style={{ color: 'var(--text-faint)' }}>
              <span className="flex-1 text-center">Day</span>
              <span className="flex-[1.6] text-center">Month</span>
              <span className="flex-1 text-center">Year</span>
            </div>

            <div className="relative flex gap-1">
              {/* Selection band */}
              <div
                className="absolute inset-x-0 pointer-events-none rounded-xl border"
                style={{ top: PAD, height: ITEM_H, backgroundColor: 'var(--accent-gold-subtle)', borderColor: 'var(--accent-gold-border)' }}
              />
              <Wheel label="Day" items={days} index={day - 1}
                onChange={i => setDraft(s => ({ ...s, d: i + 1 }))} />
              <div className="flex-[1.6] min-w-0 flex">
                <Wheel label="Month" items={MONTHS} index={draft.m}
                  onChange={i => setDraft(s => ({ ...s, m: i }))} />
              </div>
              <Wheel label="Year" items={years.map(String)} index={Math.max(0, years.indexOf(draft.y))}
                onChange={i => setDraft(s => ({ ...s, y: years[i] }))} />
            </div>

            <div className="flex items-center justify-between gap-2 mt-4">
              <p className="text-xs font-sans" style={{ color: 'var(--text-secondary)' }}>
                {day} {MONTHS[draft.m]} {draft.y}
              </p>
              <div className="flex gap-2">
                <button type="button" onClick={close}
                  className="px-3 py-2 rounded-lg text-xs font-semibold transition-colors hover:bg-(--hover-overlay)"
                  style={{ color: 'var(--text-muted)' }}>
                  Cancel
                </button>
                <button type="button" onClick={commit}
                  className="px-4 py-2 rounded-lg text-xs font-bold transition-all hover:opacity-90 active:scale-95"
                  style={{ background: 'linear-gradient(135deg, var(--brand-gold-dark), var(--brand-gold))', color: 'var(--text-inverse)' }}>
                  Done
                </button>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
