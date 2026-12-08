'use client';

/**
 * Activity matrix — GitHub-style year heatmap of daily attendance.
 * Same rules as the server totals:
 *  • a day with a record shows that record;
 *  • a past class day with no record is absent (lighter red), only on/after
 *    both trackingFrom and the student's registration date;
 *  • today with no record stays open; future and non-class days are blank.
 * Staff can pick a student, mark/correct/clear a day, and mark today's list.
 * Live: refreshes every 15 s while visible, on focus and on check-in.
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { SavePdfButton } from '../ui/SavePdfButton';
import { ChevronLeft, ChevronRight, Download, Search, CalendarDays, QrCode, Users } from 'lucide-react';
import {
  AttendanceApiError, CHECKED_IN_EVENT, CLOSED_DAYS_CHANGED_EVENT, dailyAttendanceApi,
  type DayRecord, type DayStatus, type MatrixResponse, type MatrixStudent,
} from '@/src/lib/dailyAttendanceApi';

// ── date helpers (calendar dates as "YYYY-MM-DD", computed in UTC) ───────────
const toDate = (s: string) => new Date(`${s}T00:00:00Z`);
const key = (d: Date) => d.toISOString().slice(0, 10);
const addDays = (s: string, n: number) => { const d = toDate(s); d.setUTCDate(d.getUTCDate() + n); return key(d); };
const isoWeekday = (s: string) => toDate(s).getUTCDay() || 7;
const longDate = (s: string) => toDate(s).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const hhmm = (iso: string | null) => (iso ? new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '');
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const ROW_LABELS = ['Mon', '', 'Wed', '', 'Fri', '', 'Sun'];

type CellKind = DayStatus | 'implied' | 'open' | 'closed' | 'blank';

const CELL_COLOR: Record<CellKind, string> = {
  present: '#16a34a',
  late:    '#f59e0b',
  absent:  '#dc2626',
  implied: 'rgba(220,38,38,0.35)',
  open:    'var(--hover-overlay)',
  closed:  'rgba(148,163,184,0.55)',
  blank:   'var(--hover-overlay)',
};

function cellKind(date: string, s: MatrixStudent, m: MatrixResponse, classDays: Set<number>): CellKind {
  const rec = s.records[date];
  if (rec) return rec.status;
  if (date in (s.closedDays ?? {})) return 'closed'; // no class (holiday / closure): never absent
  if (!classDays.has(isoWeekday(date))) return 'blank';
  if (date === m.today) return 'open';
  if (date < m.today && m.trackingFrom && date >= m.trackingFrom && date >= s.regDate) return 'implied';
  return 'blank';
}

function describe(date: string, kind: CellKind, rec?: DayRecord, closedReason?: string | null): string {
  const head = longDate(date);
  if (rec) {
    const label = rec.status[0].toUpperCase() + rec.status.slice(1);
    const how = rec.method === 'qr' && rec.checkedInAt
      ? `QR check-in at ${hhmm(rec.checkedInAt)}`
      : `Marked by ${rec.markedBy ?? 'staff'}${rec.checkedInAt ? ` (QR at ${hhmm(rec.checkedInAt)})` : ''}`;
    return `${head} — ${label} · ${how}`;
  }
  if (kind === 'closed') return `${head} — No class${closedReason ? ` (${closedReason})` : ''} · not counted`;
  return `${head} — ${{ implied: 'Absent (no check-in)', open: 'Today — not checked in yet', blank: 'No class / not counted' }[kind as 'implied' | 'open' | 'blank'] ?? ''}`;
}

export function ActivityMatrix({ title = 'Attendance activity' }: { title?: string }) {
  const [year, setYear]       = useState<number | null>(null);
  const [data, setData]       = useState<MatrixResponse | null>(null);
  const [error, setError]     = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [search, setSearch]   = useState('');
  const [editDate, setEditDate] = useState<string | null>(null);
  const [saving, setSaving]   = useState<string | null>(null);
  const [notice, setNotice]   = useState<string | null>(null);
  const yearRef = useRef<number | null>(null);
  yearRef.current = year;

  const load = useCallback(async (background = false) => {
    try {
      const y = yearRef.current ?? new Date().getFullYear();
      const m = await dailyAttendanceApi.matrix(y);
      setData(m); setError(null);
      if (yearRef.current === null) setYear(m.year);
      setSelectedId(cur => (cur && m.students.some(s => s.id === cur) ? cur : m.students[0]?.id ?? null));
    } catch (e) {
      if (!background) setError(e instanceof Error ? e.message : 'Could not load attendance.');
      // background refresh failed: keep what is shown
    }
  }, []);

  useEffect(() => { load(); }, [load, year]);
  useEffect(() => {
    const t = setInterval(() => { if (document.visibilityState === 'visible') load(true); }, 15_000);
    const refresh = () => load(true);
    window.addEventListener('focus', refresh);
    window.addEventListener(CHECKED_IN_EVENT, refresh);
    window.addEventListener(CLOSED_DAYS_CHANGED_EVENT, refresh);
    return () => {
      clearInterval(t);
      window.removeEventListener('focus', refresh);
      window.removeEventListener(CHECKED_IN_EVENT, refresh);
      window.removeEventListener(CLOSED_DAYS_CHANGED_EVENT, refresh);
    };
  }, [load]);

  const classDays = useMemo(() => new Set(data?.classDays ?? []), [data]);
  const student = data?.students.find(s => s.id === selectedId) ?? null;

  // Weeks: columns from the Monday on/before Jan 1 to the Sunday on/after Dec 31.
  const weeks = useMemo(() => {
    if (!data) return [];
    const first = `${data.year}-01-01`, last = `${data.year}-12-31`;
    let d = addDays(first, 1 - isoWeekday(first));
    const out: string[][] = [];
    while (d <= last) {
      out.push(Array.from({ length: 7 }, (_, i) => addDays(d, i)));
      d = addDays(d, 7);
    }
    return out;
  }, [data]);

  const applyMark = (studentId: string, date: string, record: DayRecord | null, totals: MatrixStudent['totals']) => {
    setData(m => m && {
      ...m,
      trackingFrom: record && (!m.trackingFrom || date < m.trackingFrom) ? date : m.trackingFrom,
      students: m.students.map(s => {
        if (s.id !== studentId) return s;
        const records = { ...s.records };
        if (record) records[date] = record; else delete records[date];
        return { ...s, records, totals };
      }),
    });
  };

  const mark = async (studentId: string, date: string, status: DayStatus | 'clear') => {
    setSaving(`${studentId}:${date}`); setNotice(null);
    try {
      const r = await dailyAttendanceApi.mark(studentId, date, status);
      applyMark(studentId, date, r.record, r.totals);
      setEditDate(null);
    } catch (e) {
      setNotice(e instanceof AttendanceApiError ? e.message : 'Could not save. Try again.');
    } finally { setSaving(null); }
  };

  const exportCsv = () => {
    if (!data) return;
    const rows = [['Student', 'Student ID', 'Date', 'Status', 'Method', 'Checked in at', 'Marked by']];
    for (const s of data.students) {
      for (let d = `${data.year}-01-01`; d <= `${data.year}-12-31` && d <= data.today; d = addDays(d, 1)) {
        const kind = cellKind(d, s, data, classDays);
        const rec = s.records[d];
        if (rec) rows.push([s.name, s.studentNumber, d, rec.status, rec.method, rec.checkedInAt ?? '', rec.markedBy ?? '']);
        else if (kind === 'implied') rows.push([s.name, s.studentNumber, d, 'absent', 'no record', '', '']);
      }
    }
    const csv = rows.map(r => r.map(v => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\r\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([`﻿${csv}`], { type: 'text/csv;charset=utf-8' }));
    a.download = `attendance-${data.year}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  if (error && !data) return <Panel title={title}><p className="text-sm" style={{ color: 'var(--status-danger)' }}>{error}</p></Panel>;
  if (!data) return <Panel title={title}><div className="h-40 rounded-xl animate-pulse" style={{ backgroundColor: 'var(--hover-overlay)' }} /></Panel>;
  if (!data.linked) {
    return <Panel title={title}><p className="text-sm" style={{ color: 'var(--text-muted)' }}>Your account is not linked to a student record yet.</p></Panel>;
  }

  const filtered = data.students.filter(s =>
    !search || s.name.toLowerCase().includes(search.toLowerCase()) || s.studentNumber.toLowerCase().includes(search.toLowerCase()));
  const t = student?.totals;

  return (
    <Panel
      title={title}
      actions={
        <div className="flex items-center gap-2">
          <button onClick={() => setYear(y => (y ?? data.year) - 1)} aria-label="Previous year" className="p-1.5 rounded-lg hover:bg-(--hover-overlay)"><ChevronLeft className="w-4 h-4" /></button>
          <span className="font-mono text-sm font-bold" style={{ color: 'var(--text-primary)' }}>{data.year}</span>
          <button onClick={() => setYear(y => (y ?? data.year) + 1)} aria-label="Next year" className="p-1.5 rounded-lg hover:bg-(--hover-overlay)"><ChevronRight className="w-4 h-4" /></button>
          <SavePdfButton compact build={() => ({
            filename: `Attendance_Summary_${data.year}`, title: `Attendance Summary ${data.year}`,
            subtitle: [`Up to ${data.today}`, search && `Search: ${search}`].filter(Boolean).join(' · '),
            headers: ['Student', 'Student ID', 'Status', 'Class Days', 'Present', 'Late', 'Absent', 'Rate'],
            rows: filtered.map(s => [s.name, s.studentNumber, s.status, s.totals.classDays, s.totals.present, s.totals.late, s.totals.absent, s.totals.rate == null ? '' : `${s.totals.rate}%`]),
          })} />
          <button onClick={exportCsv} className="ml-1 flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-semibold hover:bg-(--hover-overlay)"
            style={{ borderColor: 'var(--border-default)', color: 'var(--text-secondary)' }}>
            <Download className="w-3.5 h-3.5" /> CSV
          </button>
        </div>
      }
    >
      {/* Student picker (staff) */}
      {data.canMark && (
        <div className="space-y-2">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4" style={{ color: 'var(--text-faint)' }} />
            <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search students…"
              className="w-full pl-9 pr-3 py-2 rounded-xl border text-sm focus:outline-none"
              style={{ backgroundColor: 'var(--bg-input)', borderColor: 'var(--border-default)', color: 'var(--text-primary)' }} />
          </div>
          <div className="flex gap-2 overflow-x-auto pb-1">
            {filtered.map(s => (
              <button key={s.id} onClick={() => { setSelectedId(s.id); setEditDate(null); }}
                className="shrink-0 px-3 py-2 rounded-xl border text-left text-xs transition-colors"
                style={s.id === selectedId
                  ? { borderColor: 'var(--brand-gold)', backgroundColor: 'var(--accent-gold-subtle)', color: 'var(--text-primary)' }
                  : { borderColor: 'var(--border-default)', color: 'var(--text-secondary)' }}>
                <span className="block font-semibold">{s.name}</span>
                <span className="font-mono text-[10px]" style={{ color: 'var(--text-faint)' }}>
                  {s.studentNumber} · {s.totals.rate === null ? '—' : `${s.totals.rate}%`}
                </span>
              </button>
            ))}
            {filtered.length === 0 && <p className="text-xs py-2" style={{ color: 'var(--text-faint)' }}>{data.students.length ? 'No match.' : 'No students yet.'}</p>}
          </div>
        </div>
      )}

      {student && (
        <>
          {/* Totals */}
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
            {[
              ['Class days', t!.classDays, 'var(--text-primary)'],
              ['Present', t!.present, '#16a34a'],
              ['Late', t!.late, '#f59e0b'],
              ['Absent', t!.absent, '#dc2626'],
              ['Rate', t!.rate === null ? '—' : `${t!.rate}%`, 'var(--brand-gold)'],
            ].map(([label, value, color]) => (
              <div key={label as string} className="rounded-xl border p-3" style={{ borderColor: 'var(--border-subtle)' }}>
                <p className="text-[10px] font-mono uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>{label}</p>
                <p className="text-xl font-mono font-bold" style={{ color: color as string }}>{value}</p>
              </div>
            ))}
          </div>

          {/* Heatmap */}
          <div className="overflow-x-auto">
            <div className="inline-flex gap-1.5">
              <div className="flex flex-col gap-[3px] pt-4 pr-1">
                {ROW_LABELS.map((l, i) => <span key={i} className="h-3 text-[9px] leading-3 font-mono" style={{ color: 'var(--text-faint)' }}>{l}</span>)}
              </div>
              {weeks.map((week, wi) => {
                const firstOfMonth = week.find(d => d.endsWith('-01') && d.startsWith(String(data.year)));
                return (
                  <div key={wi} className="flex flex-col gap-[3px]">
                    <span className="h-3 text-[9px] leading-3 font-mono whitespace-nowrap" style={{ color: 'var(--text-faint)' }}>
                      {firstOfMonth ? MONTHS[Number(firstOfMonth.slice(5, 7)) - 1] : ''}
                    </span>
                    {week.map(d => {
                      if (!d.startsWith(String(data.year))) return <span key={d} className="w-3 h-3" />;
                      const kind = cellKind(d, student, data, classDays);
                      const editable = data.canMark && d <= data.today;
                      return (
                        <button key={d} type="button" disabled={!editable}
                          title={describe(d, kind, student.records[d], student.closedDays?.[d])}
                          aria-label={describe(d, kind, student.records[d], student.closedDays?.[d])}
                          onClick={() => setEditDate(d)}
                          className={`w-3 h-3 rounded-[3px] ${editable ? 'cursor-pointer hover:ring-1 hover:ring-(--brand-gold)' : 'cursor-default'} ${d === editDate ? 'ring-2 ring-(--brand-gold)' : ''} ${kind === 'open' ? 'ring-1 ring-(--brand-gold)/60' : ''}`}
                          style={{ backgroundColor: CELL_COLOR[kind] }} />
                      );
                    })}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Legend */}
          <div className="flex flex-wrap gap-3 text-[10px] font-mono" style={{ color: 'var(--text-muted)' }}>
            {([['present', 'Present'], ['late', 'Late'], ['absent', 'Absent'], ['implied', 'Absent (no check-in)'], ['closed', 'Closed (no class)'], ['blank', 'Not a class day / not yet']] as const).map(([k, l]) => (
              <span key={k} className="flex items-center gap-1"><span className="w-3 h-3 rounded-[3px]" style={{ backgroundColor: CELL_COLOR[k] }} />{l}</span>
            ))}
          </div>

          {/* Edit one day (staff) */}
          {data.canMark && editDate && (
            <div className="rounded-xl border p-3 flex flex-wrap items-center gap-2" style={{ borderColor: 'var(--accent-gold-border)' }}>
              <span className="text-xs font-semibold mr-2" style={{ color: 'var(--text-primary)' }}>
                <CalendarDays className="inline w-3.5 h-3.5 mr-1" />{student.name} · {longDate(editDate)}
              </span>
              {(['present', 'late', 'absent', 'clear'] as const).map(s => (
                <MarkButton key={s} status={s} active={student.records[editDate]?.status === s}
                  disabled={saving !== null || (s === 'clear' && !student.records[editDate])}
                  onClick={() => mark(student.id, editDate, s)} />
              ))}
              <button onClick={() => setEditDate(null)} className="ml-auto text-xs" style={{ color: 'var(--text-muted)' }}>Close</button>
            </div>
          )}
        </>
      )}

      {notice && <p className="text-xs" style={{ color: 'var(--status-danger)' }}>{notice}</p>}

      {/* Today list (staff) */}
      {data.canMark && data.students.length > 0 && data.year === Number(data.today.slice(0, 4)) && (
        <div className="space-y-2">
          <h4 className="text-sm font-bold flex items-center gap-2" style={{ color: 'var(--text-primary)' }}>
            <Users className="w-4 h-4" style={{ color: 'var(--brand-gold)' }} /> Today · {longDate(data.today)}
          </h4>
          <ul className="divide-y rounded-xl border" style={{ borderColor: 'var(--border-subtle)' }}>
            {filtered.map(s => {
              const rec = s.records[data.today];
              return (
                <li key={s.id} className="flex flex-wrap items-center gap-2 px-3 py-2">
                  <span className="flex-1 min-w-[140px] text-xs" style={{ color: 'var(--text-secondary)' }}>
                    <span className="font-semibold" style={{ color: 'var(--text-primary)' }}>{s.name}</span>
                    {rec?.method === 'qr' && (
                      <span className="ml-2 inline-flex items-center gap-1 text-[10px] font-mono" style={{ color: '#16a34a' }}>
                        <QrCode className="w-3 h-3" /> scanned QR {hhmm(rec.checkedInAt)}
                      </span>
                    )}
                  </span>
                  {(['present', 'late', 'absent'] as const).map(st => (
                    <MarkButton key={st} status={st} compact active={rec?.status === st}
                      disabled={saving === `${s.id}:${data.today}`} onClick={() => mark(s.id, data.today, st)} />
                  ))}
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </Panel>
  );
}

function MarkButton({ status, active, disabled, compact, onClick }: {
  status: DayStatus | 'clear'; active?: boolean; disabled?: boolean; compact?: boolean; onClick: () => void;
}) {
  const color = { present: '#16a34a', late: '#f59e0b', absent: '#dc2626', clear: 'var(--text-muted)' }[status];
  const label = { present: 'Present', late: 'Late', absent: 'Absent', clear: 'Clear' }[status];
  return (
    <button type="button" onClick={onClick} disabled={disabled} aria-pressed={active}
      className={`${compact ? 'px-2 py-1 text-[10px]' : 'px-3 py-1.5 text-xs'} rounded-lg border font-semibold transition-colors disabled:opacity-40`}
      style={active ? { backgroundColor: color, borderColor: color, color: '#fff' } : { borderColor: color, color }}>
      {label}
    </button>
  );
}

function Panel({ title, actions, children }: { title: string; actions?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="rounded-2xl border p-5 space-y-4" style={{ backgroundColor: 'var(--bg-secondary)', borderColor: 'var(--border-default)' }}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-serif text-lg font-bold flex items-center gap-2" style={{ color: 'var(--text-primary)' }}>
          <CalendarDays className="w-5 h-5" style={{ color: 'var(--brand-gold)' }} /> {title}
        </h3>
        {actions}
      </div>
      {children}
    </section>
  );
}
