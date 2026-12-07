'use client';

/**
 * Closed days — days with no class (holidays, closures). Heads of department
 * set them for their department; admins for any department or the whole
 * college. On the matrix these days are grey and never counted as absent.
 */

import React, { useCallback, useEffect, useState } from 'react';
import { CalendarOff, ChevronLeft, ChevronRight, Plus, Trash2 } from 'lucide-react';
import { CLOSED_DAYS_CHANGED_EVENT, dailyAttendanceApi, type ClosedDaysResponse } from '@/src/lib/dailyAttendanceApi';
import { Button } from '../ui/Button';
import { ToastContainer, useToast } from '../ui/States';

const inputCls = 'w-full px-3 py-2.5 rounded-xl border text-sm font-sans focus:outline-none focus:border-(--brand-gold)';
const inputStyle: React.CSSProperties = { backgroundColor: 'var(--bg-input)', borderColor: 'var(--border-default)', color: 'var(--text-primary)' };
const longDate = (s: string) => new Date(`${s}T00:00:00Z`).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

export function ClosedDaysManager() {
  const [year, setYear]   = useState(new Date().getFullYear());
  const [data, setData]   = useState<ClosedDaysResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [from, setFrom]   = useState('');
  const [to, setTo]       = useState('');
  const [reason, setReason] = useState('');
  const [departmentId, setDepartmentId] = useState('');
  const [busy, setBusy]   = useState(false);
  const { toast, show, hide } = useToast();

  const load = useCallback(async () => {
    try { setData(await dailyAttendanceApi.closedDays(year)); setError(null); }
    catch (e) { setError(e instanceof Error ? e.message : 'Could not load closed days.'); }
  }, [year]);
  useEffect(() => { load(); }, [load]);

  const changed = () => window.dispatchEvent(new CustomEvent(CLOSED_DAYS_CHANGED_EVENT));

  const add = async () => {
    if (!from) { show('Choose the first day with no class.', 'error'); return; }
    setBusy(true);
    try {
      const r = await dailyAttendanceApi.addClosedDays({
        from, to: to || from, reason: reason.trim() || undefined,
        departmentId: data?.canChooseDepartment ? (departmentId || null) : undefined,
      });
      show(r.created ? `${r.created} day${r.created === 1 ? '' : 's'} marked as no class.${r.skipped ? ` ${r.skipped} already closed.` : ''}` : 'Those days were already closed.', 'success');
      setFrom(''); setTo(''); setReason('');
      if (Number(from.slice(0, 4)) !== year) setYear(Number(from.slice(0, 4))); else await load();
      changed();
    } catch (e) { show(e instanceof Error ? e.message : 'Could not save.', 'error'); }
    finally { setBusy(false); }
  };

  const remove = async (id: string) => {
    setBusy(true);
    try { await dailyAttendanceApi.removeClosedDay(id); await load(); changed(); show('Day reopened — it counts as a class day again.', 'success'); }
    catch (e) { show(e instanceof Error ? e.message : 'Could not remove.', 'error'); }
    finally { setBusy(false); }
  };

  return (
    <section className="rounded-2xl border p-5 space-y-4" style={{ backgroundColor: 'var(--bg-secondary)', borderColor: 'var(--border-default)' }}>
      <ToastContainer variant={toast.variant} message={toast.message} visible={toast.visible} onDismiss={hide} />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-serif text-lg font-bold flex items-center gap-2" style={{ color: 'var(--text-primary)' }}>
          <CalendarOff className="w-5 h-5" style={{ color: 'var(--brand-gold)' }} /> Days with no class
        </h3>
        <div className="flex items-center gap-2">
          <button onClick={() => setYear(y => y - 1)} aria-label="Previous year" className="p-1.5 rounded-lg hover:bg-(--hover-overlay)"><ChevronLeft className="w-4 h-4" /></button>
          <span className="font-mono text-sm font-bold" style={{ color: 'var(--text-primary)' }}>{year}</span>
          <button onClick={() => setYear(y => y + 1)} aria-label="Next year" className="p-1.5 rounded-lg hover:bg-(--hover-overlay)"><ChevronRight className="w-4 h-4" /></button>
        </div>
      </div>

      <p className="text-xs font-sans" style={{ color: 'var(--text-muted)' }}>
        Holidays and closures. Students are not marked absent on these days and they don&apos;t count toward attendance, so 100% stays possible.
        {data?.ownDepartment && <> Applies to <b>{data.ownDepartment.name}</b> and its sub-departments.</>}
      </p>

      {/* Add */}
      <div className="grid gap-3 sm:grid-cols-[1fr_1fr_2fr_auto] items-end">
        <label className="space-y-1.5">
          <span className="block text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>From</span>
          <input type="date" className={inputCls} style={inputStyle} value={from} onChange={e => setFrom(e.target.value)} />
        </label>
        <label className="space-y-1.5">
          <span className="block text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>To (optional)</span>
          <input type="date" className={inputCls} style={inputStyle} value={to} min={from || undefined} onChange={e => setTo(e.target.value)} />
        </label>
        <label className="space-y-1.5">
          <span className="block text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>Reason</span>
          <input className={inputCls} style={inputStyle} value={reason} maxLength={200} placeholder="e.g. Public holiday" onChange={e => setReason(e.target.value)} />
        </label>
        <Button variant="gold" size="sm" icon={<Plus className="w-4 h-4" />} onClick={add} disabled={busy}>Add</Button>
      </div>
      {data?.canChooseDepartment && (
        <label className="block space-y-1.5 max-w-sm">
          <span className="block text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>Applies to</span>
          <select className={inputCls} style={inputStyle} value={departmentId} onChange={e => setDepartmentId(e.target.value)}>
            <option value="">Whole college</option>
            {data.departments.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
          </select>
        </label>
      )}

      {/* List */}
      {error && !data && <p className="text-sm" style={{ color: 'var(--status-danger)' }}>{error}</p>}
      {data && (data.closedDays.length === 0 ? (
        <p className="text-sm py-4 text-center" style={{ color: 'var(--text-faint)' }}>No closed days in {year}.</p>
      ) : (
        <ul className="divide-y rounded-xl border" style={{ borderColor: 'var(--border-subtle)' }}>
          {data.closedDays.map(c => (
            <li key={c.id} className="flex flex-wrap items-center gap-3 px-3 py-2.5 text-xs">
              <span className="w-3 h-3 rounded-[3px] shrink-0" style={{ backgroundColor: 'rgba(148,163,184,0.55)' }} />
              <span className="font-semibold min-w-[150px]" style={{ color: 'var(--text-primary)' }}>{longDate(c.date)}</span>
              <span className="flex-1 min-w-[120px]" style={{ color: 'var(--text-secondary)' }}>{c.reason ?? 'No class'}</span>
              <span className="font-mono text-[10px]" style={{ color: 'var(--text-faint)' }}>
                {c.departmentName ?? 'Whole college'} · {c.createdBy}
              </span>
              {c.canDelete && (
                <button onClick={() => remove(c.id)} disabled={busy} aria-label={`Reopen ${c.date}`}
                  className="p-1.5 rounded-lg hover:bg-(--status-danger-bg) disabled:opacity-40" style={{ color: 'var(--status-danger)' }}>
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </li>
          ))}
        </ul>
      ))}
    </section>
  );
}
