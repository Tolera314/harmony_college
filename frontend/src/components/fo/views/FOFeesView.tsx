'use client';

/**
 * Finance Office → Student Fees.
 * Program fee plans (monthly tuition + one-off fees), receipt review, and each student's progress.
 */

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { SavePdfButton } from '../../ui/SavePdfButton';
import { ViewToggle } from '../../ui/ViewToggle';
import { Table } from '../../ui/Table';
import { useViewMode } from '@/src/hooks/useViewMode';
import {
  AlertTriangle, CalendarDays, Check, CheckCircle2, Clock, FileText, Plus, Receipt, RefreshCw,
  RotateCcw, Search, Users, Wallet, X, XCircle,
} from 'lucide-react';
import { Button } from '@/src/components/ui/Button';
import { SlidePanel } from '@/src/components/ui/SlidePanel';
import { ConfirmModal } from '@/src/components/ui/ConfirmModal';
import {
  CustomFee, FeePaymentRow, FeePaymentStatus, FeePlan, FeeStudentRow, InstallmentStatus,
  birr, customDueLabel, dateLabel, fetchReceiptBlob, foFeesApi, installmentTone, ordinal,
  previewDueDates, statusText, todayLocal,
} from '@/src/lib/fees';

// ── Small pieces ────────────────────────────────────────────────────────────

const label = 'block text-[10px] font-mono uppercase tracking-widest text-(--text-muted) mb-1.5';
const field = 'w-full h-10 px-3 rounded-lg border border-(--border-default) bg-(--bg-input) text-sm text-(--text-primary) outline-none focus:border-gold';

function Pill({ status }: { status: InstallmentStatus }) {
  return (
    <span className={`inline-flex items-center h-6 px-2 rounded-md border text-[11px] font-semibold whitespace-nowrap ${installmentTone[status]}`}>
      {statusText(status)}
    </span>
  );
}

function Toggle({ on, onChange, label: text }: { on: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button
      type="button" role="switch" aria-checked={on} aria-label={text} onClick={() => onChange(!on)}
      className={`relative inline-flex w-11 h-6 shrink-0 rounded-full border transition-colors cursor-pointer ${on ? 'bg-gold border-gold' : 'bg-(--hover-overlay) border-(--border-strong)'}`}
    >
      <span className={`absolute top-0.5 w-[18px] h-[18px] rounded-full bg-white shadow transition-all ${on ? 'left-[22px]' : 'left-0.5'}`} />
    </button>
  );
}

function Stat({ icon, title, value, tone }: { icon: React.ReactNode; title: string; value: string; tone: 'gold' | 'emerald' | 'amber' | 'red' }) {
  const tones = {
    gold: 'text-(--gold-ink) bg-gold/10', emerald: 'text-(--status-success) bg-emerald-500/10',
    amber: 'text-(--status-warning) bg-amber-500/10', red: 'text-(--status-danger) bg-(--status-danger-bg)',
  } as const;
  return (
    <div className="ds-card rounded-2xl border p-4 flex items-start justify-between gap-3">
      <div className="min-w-0">
        <p className="text-[10px] font-mono uppercase tracking-widest text-(--text-muted)">{title}</p>
        <p className={`mt-1.5 font-mono text-base sm:text-xl font-bold whitespace-nowrap ${tones[tone].split(' ')[0]}`}>{value}</p>
      </div>
      <span className={`w-9 h-9 rounded-lg inline-flex items-center justify-center shrink-0 ${tones[tone]}`}>{icon}</span>
    </div>
  );
}

const QUICK_FEES = ['Registration fee', 'Kit & materials', 'Uniform', 'Exam fee', 'Certificate fee'];

type DraftFee = { id?: string; name: string; amount: string; due: 'registration' | 'days' | 'date'; dueDays: string; dueDate: string };
type Draft = { monthlyOn: boolean; monthlyFee: string; dueDay: number; months: number; fees: DraftFee[] };

const toDraft = (p: FeePlan): Draft => ({
  monthlyOn: !!p.monthlyFee,
  monthlyFee: p.monthlyFee ? String(p.monthlyFee) : '',
  dueDay: p.dueDay || 5,
  months: p.months || 3,
  fees: p.customFees.map(f => ({
    id: f.id, name: f.name, amount: String(f.amount),
    due: f.dueType === 'date' ? 'date' : (f.dueDays ?? 0) === 0 ? 'registration' : 'days',
    dueDays: String(f.dueDays ?? 0), dueDate: f.dueDate ?? '',
  })),
});

/** Checks the draft and returns the API body, or an error message. */
function draftToBody(d: Draft): { body: { monthlyFee: number | null; months: number; dueDay: number; customFees: CustomFee[] } } | { error: string } {
  let monthlyFee: number | null = null;
  if (d.monthlyOn) {
    const n = Number(d.monthlyFee);
    if (!d.monthlyFee || !Number.isInteger(n) || n < 1) return { error: 'Enter the monthly amount in whole ETB (at least 1).' };
    monthlyFee = n;
  }
  if (d.fees.length > 20) return { error: 'A program can have at most 20 custom payments.' };
  const seen = new Set<string>();
  const customFees: CustomFee[] = [];
  for (const f of d.fees) {
    const name = f.name.trim();
    if (!name) return { error: 'Give every custom payment a name.' };
    if (seen.has(name.toLowerCase())) return { error: `"${name}" is listed twice. Use a different name.` };
    seen.add(name.toLowerCase());
    const amount = Number(f.amount);
    if (!f.amount || !Number.isInteger(amount) || amount < 1) return { error: `Enter a whole-ETB amount for "${name}".` };
    if (f.due === 'days') {
      const days = Number(f.dueDays);
      if (f.dueDays === '' || !Number.isInteger(days) || days < 0) return { error: `Enter how many days after registration "${name}" is due.` };
      customFees.push({ id: f.id, name, amount, dueType: 'days', dueDays: days, dueDate: null });
    } else if (f.due === 'date') {
      if (!f.dueDate) return { error: `Pick the date "${name}" is due.` };
      customFees.push({ id: f.id, name, amount, dueType: 'date', dueDays: null, dueDate: f.dueDate });
    } else {
      customFees.push({ id: f.id, name, amount, dueType: 'days', dueDays: 0, dueDate: null });
    }
  }
  return { body: { monthlyFee, months: d.months, dueDay: d.dueDay, customFees } };
}

// ── Main view ───────────────────────────────────────────────────────────────

export function FOFeesView() {
  const [plans, setPlans] = useState<FeePlan[]>([]);
  const [payments, setPayments] = useState<FeePaymentRow[]>([]);
  const [students, setStudents] = useState<FeeStudentRow[]>([]);
  const [programId, setProgramId] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [tab, setTab] = useState<FeePaymentStatus>('Pending Verification');

  const [editing, setEditing] = useState<FeePlan | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [draftError, setDraftError] = useState('');
  const [saving, setSaving] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);

  const [reviewing, setReviewing] = useState<FeePaymentRow | null>(null);
  const [viewStudent, setViewStudent] = useState<FeeStudentRow | null>(null);
  const [studentQuery, setStudentQuery] = useState('');
  const [studentStatus, setStudentStatus] = useState<'' | FeeStudentRow['feeStatus']>('');

  const load = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const [p, pay, st] = await Promise.all([
        foFeesApi.plans(), foFeesApi.payments({ programId: programId || undefined }), foFeesApi.students(programId || undefined),
      ]);
      setPlans(p); setPayments(pay); setStudents(st);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load fees.');
    } finally { setLoading(false); }
  }, [programId]);
  useEffect(() => { void load(); }, [load]);

  useEffect(() => { if (!notice) return; const t = setTimeout(() => setNotice(''), 4000); return () => clearTimeout(t); }, [notice]);

  const [showAll, setShowAll] = useState(false);
  const [plansView, setPlansView] = useViewMode('fo-fee-plans');
  // Programs with a plan or students first; the rest stay folded until asked for.
  const sortedPlans = useMemo(() => [...plans].sort((a, b) =>
    Number(b.hasPlan) - Number(a.hasPlan) || b.students - a.students || a.name.localeCompare(b.name)), [plans]);
  const FOLD = 6;
  const shownPlans = programId ? plans.filter(p => p.programId === programId) : showAll ? sortedPlans : sortedPlans.slice(0, FOLD);
  const hiddenCount = programId ? 0 : sortedPlans.length - shownPlans.length;
  const counts = useMemo(() => ({
    'Pending Verification': payments.filter(p => p.status === 'Pending Verification').length,
    'Confirmed': payments.filter(p => p.status === 'Confirmed').length,
    'Rejected': payments.filter(p => p.status === 'Rejected').length,
  }), [payments]);
  const collected = payments.filter(p => p.status === 'Confirmed').reduce((s, p) => s + p.amount, 0);
  const outstanding = students.reduce((s, x) => s + x.summary.outstanding, 0);
  const overdueStudents = students.filter(s => s.summary.overdueCount > 0).length;
  const shownStudents = useMemo(() => {
    const q = studentQuery.trim().toLowerCase();
    return students.filter(s =>
      (!studentStatus || s.feeStatus === studentStatus) &&
      (!q || s.name.toLowerCase().includes(q) || s.studentId.toLowerCase().includes(q) || (s.phone ?? '').includes(q)));
  }, [students, studentQuery, studentStatus]);

  // ── Plan editor ──────────────────────────────────────────────────────────
  const openEditor = (p: FeePlan) => { setEditing(p); setDraft(toDraft(p)); setDraftError(''); };
  const closeEditor = () => { if (!saving) { setEditing(null); setDraft(null); } };
  const patch = (d: Partial<Draft>) => setDraft(x => (x ? { ...x, ...d } : x));
  const patchFee = (i: number, d: Partial<DraftFee>) => setDraft(x => (x ? { ...x, fees: x.fees.map((f, j) => (j === i ? { ...f, ...d } : f)) } : x));
  const addFee = (name = '') => setDraft(x => (x ? { ...x, fees: [...x.fees, { name, amount: '', due: 'registration', dueDays: '30', dueDate: '' }] } : x));

  const save = async (override?: Draft) => {
    if (!editing) return;
    const d = override ?? draft;
    if (!d) return;
    const r = draftToBody(d);
    if ('error' in r) { setDraftError(r.error); return; }
    setSaving(true); setDraftError('');
    try {
      const res = await foFeesApi.savePlan(editing.programId, r.body);
      setNotice(`Saved. ${res.studentsUpdated} student${res.studentsUpdated === 1 ? '' : 's'} of ${editing.name} now have the new schedule.`);
      setEditing(null); setDraft(null);
      await load();
    } catch (e) {
      setDraftError(e instanceof Error ? e.message : 'Could not save the plan.');
    } finally { setSaving(false); }
  };

  const preview = draft && draft.monthlyOn ? previewDueDates(draft.dueDay, draft.months, todayLocal()) : [];
  const monthlyTotal = draft?.monthlyOn ? (Number(draft.monthlyFee) || 0) * draft.months : 0;
  const customTotal = draft ? draft.fees.reduce((s, f) => s + (Number(f.amount) || 0), 0) : 0;

  // ── Review ──────────────────────────────────────────────────────────────
  const afterReview = async (p: FeePaymentRow, message: string) => {
    setReviewing(null);
    setNotice(message);
    await load();
    void p;
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-serif text-2xl sm:text-3xl font-bold text-(--text-primary)">Student Fees</h1>
          <p className="text-sm text-(--text-muted) mt-1">Set each program&apos;s payment plan, check receipts, and follow every student&apos;s payments.</p>
        </div>
        <button type="button" onClick={load} aria-label="Refresh" title="Refresh"
          className="self-start sm:self-auto inline-flex items-center justify-center w-10 h-10 rounded-lg border border-(--border-default) text-(--text-muted) hover:text-(--text-primary) hover:bg-(--hover-overlay) cursor-pointer">
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
        </button>
      </div>

      {/* Program filter */}
      <div className="flex gap-2 overflow-x-auto pb-1 -mx-1 px-1 [scrollbar-width:thin]" role="tablist" aria-label="Program">
        {[{ programId: '', name: 'All programs', hasPlan: true }, ...plans].map(p => {
          const active = programId === p.programId;
          return (
            <button key={p.programId || 'all'} type="button" role="tab" aria-selected={active} onClick={() => setProgramId(p.programId)}
              className={`shrink-0 inline-flex items-center gap-2 h-9 px-3.5 rounded-full border text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                active ? 'bg-gold border-gold text-black' : 'border-(--border-default) bg-(--hover-overlay) text-(--text-secondary) hover:text-(--text-primary)'
              }`}>
              {p.programId && <span className={`w-2 h-2 rounded-full ${p.hasPlan ? 'bg-emerald-500' : 'bg-(--text-faint)'}`} aria-label={p.hasPlan ? 'Has a plan' : 'No plan'} />}
              {p.name}
            </button>
          );
        })}
      </div>

      {notice && (
        <div role="status" className="flex items-center gap-2 p-3 rounded-lg text-sm border bg-emerald-500/10 text-(--status-success) border-emerald-500/30">
          <CheckCircle2 className="w-4 h-4 shrink-0" /> {notice}
        </div>
      )}
      {error && <div className="p-3 rounded-lg text-sm border bg-(--status-danger-bg) text-(--status-danger) border-(--status-danger-border)">{error}</div>}

      {/* Stats */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Stat icon={<Receipt className="w-4 h-4" />} title="Receipts to check" value={String(counts['Pending Verification'])} tone="gold" />
        <Stat icon={<Wallet className="w-4 h-4" />} title="Collected" value={birr(collected)} tone="emerald" />
        <Stat icon={<Clock className="w-4 h-4" />} title="Outstanding" value={birr(outstanding)} tone="amber" />
        <button type="button" onClick={() => { setStudentStatus('Overdue'); document.getElementById('fee-students')?.scrollIntoView({ behavior: 'smooth' }); }}
          className="text-left rounded-2xl cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold/60" aria-label={`Show ${overdueStudents} overdue students`}>
          <Stat icon={<AlertTriangle className="w-4 h-4" />} title="Students overdue" value={String(overdueStudents)} tone="red" />
        </button>
      </div>

      {/* Plans */}
      <section className="space-y-3">
        <div className="flex items-center justify-between gap-3">
          <h2 className="font-serif text-lg font-bold text-(--text-primary)">Payment plans</h2>
          <ViewToggle value={plansView} onChange={setPlansView} />
        </div>
        {plansView === 'rows' && shownPlans.length > 0 ? (
          <Table
            ariaLabel="Payment plans"
            data={shownPlans}
            keyExtractor={p => p.programId}
            columns={[
              { header: 'Program', cell: p => <p className="font-semibold text-(--text-primary)">{p.name}</p> },
              { header: 'Students', align: 'center', cell: p => <span className="font-mono">{p.students}</span> },
              { header: 'Monthly', cell: p => p.monthlyFee
                ? <span className="font-mono font-bold text-(--gold-ink)">{birr(p.monthlyFee)}</span>
                : <span className="text-xs text-(--text-faint)">—</span> },
              { header: 'Schedule', cell: p => p.monthlyFee
                ? <span className="text-xs text-(--text-muted)">Due the {ordinal(p.dueDay)} · {p.months} month{p.months === 1 ? '' : 's'}</span>
                : <span className="text-xs text-(--text-faint)">No monthly payment</span> },
              { header: 'Other fees', cell: p => p.customFees.length === 0 ? <span className="text-xs text-(--text-faint)">—</span> : (
                <ul className="space-y-0.5">
                  {p.customFees.map(f => (
                    <li key={f.id} className="text-xs text-(--text-secondary) whitespace-nowrap">
                      {f.name} <span className="font-mono font-semibold text-(--text-primary)">{birr(f.amount)}</span> <span className="text-(--text-faint)">· {customDueLabel(f)}</span>
                    </li>
                  ))}
                </ul>
              ) },
              { header: 'Status', cell: p => (
                <span className={`inline-flex items-center h-6 px-2 rounded-md border text-[11px] font-semibold ${
                  p.hasPlan ? 'bg-emerald-500/10 text-(--status-success) border-emerald-500/30' : 'bg-(--hover-overlay) text-(--text-muted) border-(--border-default)'
                }`}>{p.hasPlan ? 'Active' : 'Not set up'}</span>
              ) },
              { header: 'Actions', align: 'right', cell: p => (
                <Button size="sm" variant={p.hasPlan ? 'secondary' : 'primary'} onClick={() => openEditor(p)}>
                  {p.hasPlan ? 'Edit payments' : 'Set up payments'}
                </Button>
              ) },
            ]}
          />
        ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {shownPlans.map(p => (
            <div key={p.programId} className={`rounded-2xl border p-4 flex flex-col gap-3 ${p.hasPlan ? 'ds-card' : 'border-dashed border-(--border-strong)'}`}>
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-semibold text-(--text-primary) leading-tight">{p.name}</p>
                  <p className="text-xs text-(--text-muted) mt-0.5 inline-flex items-center gap-1"><Users className="w-3.5 h-3.5" /> {p.students} student{p.students === 1 ? '' : 's'}</p>
                </div>
                <span className={`shrink-0 inline-flex items-center h-6 px-2 rounded-md border text-[11px] font-semibold ${
                  p.hasPlan ? 'bg-emerald-500/10 text-(--status-success) border-emerald-500/30' : 'bg-(--hover-overlay) text-(--text-muted) border-(--border-default)'
                }`}>{p.hasPlan ? 'Active' : 'Not set up'}</span>
              </div>
              {p.monthlyFee ? (
                <div className="rounded-xl border border-gold/30 bg-gold/5 px-3 py-2.5">
                  <p className="font-mono font-bold text-(--gold-ink)">{birr(p.monthlyFee)} <span className="text-xs font-sans font-medium text-(--text-muted)">/ month</span></p>
                  <p className="text-xs text-(--text-muted) mt-0.5">Due on the {ordinal(p.dueDay)} of every month · {p.months} month{p.months === 1 ? '' : 's'}</p>
                </div>
              ) : (
                <p className="text-xs text-(--text-faint)">No monthly payment.</p>
              )}
              {p.customFees.length > 0 && (
                <ul className="space-y-1">
                  {p.customFees.map(f => (
                    <li key={f.id} className="flex items-center justify-between gap-2 text-xs">
                      <span className="text-(--text-secondary) truncate">{f.name} <span className="text-(--text-faint)">· {customDueLabel(f)}</span></span>
                      <span className="font-mono font-semibold text-(--text-primary) shrink-0">{birr(f.amount)}</span>
                    </li>
                  ))}
                </ul>
              )}
              <div className="mt-auto pt-1">
                <Button size="sm" variant={p.hasPlan ? 'secondary' : 'primary'} onClick={() => openEditor(p)} className="w-full">
                  {p.hasPlan ? 'Edit payments' : 'Set up payments'}
                </Button>
              </div>
            </div>
          ))}
          {!loading && shownPlans.length === 0 && <p className="text-sm text-(--text-muted)">No active programs.</p>}
        </div>
        )}
        {!programId && sortedPlans.length > FOLD && (
          <button type="button" onClick={() => setShowAll(v => !v)}
            className="w-full h-10 rounded-xl border border-(--border-default) text-sm font-semibold text-(--text-muted) hover:text-(--text-primary) hover:bg-(--hover-overlay) cursor-pointer">
            {showAll ? 'Show fewer programs' : `Show all programs (${hiddenCount} more)`}
          </button>
        )}
      </section>

      {/* Submitted payments */}
      <section className="space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <h2 className="font-serif text-lg font-bold text-(--text-primary)">Submitted payments</h2>
            <SavePdfButton compact csv build={() => ({
              filename: `Fee_Payments_${tab.replace(/\s+/g, '_')}`, title: `Submitted Fee Payments — ${tab}`,
              headers: ['ID', 'Student', 'Student ID', 'Program', 'For', 'Due', 'Amount (ETB)', 'Submitted', 'Late'],
              rows: payments.filter(p => p.status === tab).map(p => [p.id, p.student?.name, p.student?.studentId, p.program?.name, p.label, dateLabel(p.dueDate), p.amount, dateLabel(p.submittedAt), p.late ? 'Yes' : '']),
            })} />
          </div>
          <div role="tablist" aria-label="Payment status" className="inline-flex p-1 rounded-lg border border-(--border-default) bg-(--hover-overlay) self-start">
            {(['Pending Verification', 'Confirmed', 'Rejected'] as FeePaymentStatus[]).map(s => (
              <button key={s} type="button" role="tab" aria-selected={tab === s} onClick={() => setTab(s)}
                className={`inline-flex items-center gap-1.5 h-8 px-3 rounded-md text-xs font-semibold cursor-pointer transition-colors ${
                  tab === s ? 'bg-gold text-black' : 'text-(--text-muted) hover:text-(--text-primary)'
                }`}>
                {s === 'Pending Verification' ? 'Pending' : s}
                <span className={`min-w-5 h-5 px-1 rounded inline-flex items-center justify-center text-[10px] ${tab === s ? 'bg-black/15' : 'bg-(--hover-overlay)'}`}>{counts[s]}</span>
              </button>
            ))}
          </div>
        </div>
        <div className="ds-card rounded-2xl border overflow-x-auto">
          <table className="w-full min-w-[760px] text-sm">
            <thead>
              <tr className="text-left text-[10px] font-mono uppercase tracking-widest text-(--text-muted) border-b border-(--border-default)">
                <th className="px-4 py-3 font-semibold">ID</th><th className="px-4 py-3 font-semibold">Student</th>
                <th className="px-4 py-3 font-semibold">Program</th><th className="px-4 py-3 font-semibold">For</th>
                <th className="px-4 py-3 font-semibold text-right">Amount</th><th className="px-4 py-3 font-semibold">Submitted</th>
              </tr>
            </thead>
            <tbody>
              {payments.filter(p => p.status === tab).map(p => (
                <tr key={p.id} onClick={() => setReviewing(p)} tabIndex={0}
                  onKeyDown={e => { if (e.key === 'Enter') setReviewing(p); }}
                  className="border-b last:border-0 border-(--border-subtle) hover:bg-(--hover-overlay) cursor-pointer">
                  <td className="px-4 py-3 font-mono text-xs text-(--text-muted)">{p.id}</td>
                  <td className="px-4 py-3"><p className="font-semibold text-(--text-primary)">{p.student?.name}</p><p className="text-xs text-(--text-muted)">{p.student?.studentId}</p></td>
                  <td className="px-4 py-3 text-(--text-secondary)">{p.program?.name ?? '—'}</td>
                  <td className="px-4 py-3"><p className="text-(--text-primary)">{p.label}</p><p className="text-xs text-(--text-muted)">Due {dateLabel(p.dueDate)}</p></td>
                  <td className="px-4 py-3 text-right font-mono font-bold text-(--text-primary)">{birr(p.amount)}</td>
                  <td className="px-4 py-3">
                    <span className="text-(--text-secondary)">{dateLabel(p.submittedAt)}</span>
                    {p.late && <span className="ml-2 inline-flex items-center h-5 px-1.5 rounded border text-[10px] font-bold bg-(--status-danger-bg) text-(--status-danger) border-(--status-danger-border)">Late</span>}
                  </td>
                </tr>
              ))}
              {payments.filter(p => p.status === tab).length === 0 && (
                <tr><td colSpan={6} className="px-4 py-10 text-left sm:text-center text-sm text-(--text-muted)">
                  {tab === 'Pending Verification' ? 'No receipts waiting to be checked.' : `No ${tab.toLowerCase()} payments.`}
                </td></tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Students */}
      <section id="fee-students" className="space-y-3 scroll-mt-20">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <h2 className="font-serif text-lg font-bold text-(--text-primary)">Students&apos; payments</h2>
            <SavePdfButton compact csv build={() => ({
              filename: 'Student_Fee_Status', title: "Students' Fee Payments",
              subtitle: [studentStatus && `Status: ${studentStatus}`, studentQuery && `Search: ${studentQuery}`].filter(Boolean).join(' · '),
              headers: ['Student', 'Student ID', 'Program', 'Installments Paid', 'Paid (ETB)', 'Outstanding (ETB)', 'Status'],
              rows: shownStudents.map(s => [s.name, s.studentId, s.program.name, s.summary.items ? `${s.summary.itemsPaid}/${s.summary.items}` : 'No plan', s.summary.paid, s.summary.outstanding, s.feeStatus]),
            })} />
          </div>
          <div className="flex flex-col sm:flex-row gap-2 md:w-auto">
            <div className="relative sm:w-64">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-(--text-faint) pointer-events-none" />
              <input type="search" value={studentQuery} onChange={e => setStudentQuery(e.target.value)}
                placeholder="Search name, ID or phone" aria-label="Search students" className={`${field} pl-9`} />
            </div>
            <select value={studentStatus} onChange={e => setStudentStatus(e.target.value as typeof studentStatus)}
              aria-label="Filter by status" className={`${field} sm:w-40`}>
              <option value="">All statuses</option>
              <option value="Overdue">Overdue</option>
              <option value="Partial">Partial</option>
              <option value="Pending">Pending</option>
              <option value="Paid">Paid</option>
            </select>
          </div>
        </div>
        <div className="ds-card rounded-2xl border overflow-x-auto">
          <table className="w-full min-w-[720px] text-sm">
            <thead>
              <tr className="text-left text-[10px] font-mono uppercase tracking-widest text-(--text-muted) border-b border-(--border-default)">
                <th className="px-4 py-3 font-semibold">Student</th><th className="px-4 py-3 font-semibold">Program</th>
                <th className="px-4 py-3 font-semibold">Progress</th><th className="px-4 py-3 font-semibold text-right">Paid</th>
                <th className="px-4 py-3 font-semibold text-right">Outstanding</th><th className="px-4 py-3 font-semibold">Status</th>
              </tr>
            </thead>
            <tbody>
              {shownStudents.map(s => {
                const pct = s.summary.items ? Math.round((s.summary.itemsPaid / s.summary.items) * 100) : 0;
                const tone: InstallmentStatus = s.feeStatus === 'Paid' ? 'Confirmed' : s.feeStatus === 'Overdue' ? 'Overdue' : s.feeStatus === 'Partial' ? 'Due' : 'Upcoming';
                return (
                  <tr key={s.id} onClick={() => setViewStudent(s)} tabIndex={0} onKeyDown={e => { if (e.key === 'Enter') setViewStudent(s); }}
                    className="border-b last:border-0 border-(--border-subtle) hover:bg-(--hover-overlay) cursor-pointer">
                    <td className="px-4 py-3"><p className="font-semibold text-(--text-primary)">{s.name}</p><p className="text-xs text-(--text-muted)">{s.studentId}</p></td>
                    <td className="px-4 py-3 text-(--text-secondary)">{s.program.name}</td>
                    <td className="px-4 py-3">
                      {s.summary.items ? (
                        <div className="flex items-center gap-2 min-w-[140px]">
                          <div className="flex-1 h-1.5 rounded-full bg-(--hover-overlay) overflow-hidden"><div className="h-full bg-gold" style={{ width: `${pct}%` }} /></div>
                          <span className="text-xs font-mono text-(--text-muted)">{s.summary.itemsPaid}/{s.summary.items}</span>
                        </div>
                      ) : <span className="text-xs text-(--text-faint)">No plan</span>}
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-(--status-success)">{birr(s.summary.paid)}</td>
                    <td className="px-4 py-3 text-right font-mono font-bold text-(--text-primary)">{birr(s.summary.outstanding)}</td>
                    <td className="px-4 py-3"><span className={`inline-flex items-center h-6 px-2 rounded-md border text-[11px] font-semibold ${installmentTone[tone]}`}>{s.feeStatus}</span></td>
                  </tr>
                );
              })}
              {shownStudents.length === 0 && <tr><td colSpan={6} className="px-4 py-10 text-left sm:text-center text-sm text-(--text-muted)">
                {students.length === 0 ? 'No students in this program.' : 'No students match this search.'}
              </td></tr>}
            </tbody>
          </table>
        </div>
      </section>

      {/* ── Plan editor ─────────────────────────────────────────────────── */}
      <SlidePanel isOpen={!!editing && !!draft} onClose={closeEditor} title={editing ? `Payments · ${editing.name}` : ''}
        subtitle="Every student of this program gets this schedule" width="max-w-2xl" bodyClassName="pb-0!">
        {draft && editing && (
          <div className="space-y-6">
            {/* Monthly */}
            <section className="rounded-2xl border border-(--border-default) p-4 space-y-4">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="font-semibold text-(--text-primary)">Monthly payment</p>
                  <p className="text-xs text-(--text-muted)">Tuition paid every month after registration.</p>
                </div>
                <Toggle on={draft.monthlyOn} onChange={v => patch({ monthlyOn: v })} label="Monthly payment" />
              </div>
              {draft.monthlyOn && (
                <>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className={label} htmlFor="mf-amount">Amount (ETB)</label>
                      <input id="mf-amount" className={`${field} font-mono`} inputMode="numeric" value={draft.monthlyFee} placeholder="2500"
                        onChange={e => patch({ monthlyFee: e.target.value.replace(/\D/g, '') })} />
                    </div>
                    <div>
                      <label className={label} htmlFor="mf-day">Due every month on the</label>
                      <select id="mf-day" className={field} value={draft.dueDay} onChange={e => patch({ dueDay: Number(e.target.value) })}>
                        {Array.from({ length: 28 }, (_, i) => i + 1).map(d => <option key={d} value={d}>{ordinal(d)}</option>)}
                      </select>
                    </div>
                    <div>
                      <label className={label} htmlFor="mf-months">Number of months</label>
                      <select id="mf-months" className={field} value={draft.months} onChange={e => patch({ months: Number(e.target.value) })}>
                        {Array.from({ length: 36 }, (_, i) => i + 1).map(m => <option key={m} value={m}>{m}</option>)}
                      </select>
                    </div>
                  </div>
                  <div className="rounded-xl bg-(--hover-overlay) p-3">
                    <p className="text-[10px] font-mono uppercase tracking-widest text-(--text-muted) mb-2 inline-flex items-center gap-1.5">
                      <CalendarDays className="w-3.5 h-3.5" /> A student registering today pays on
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {preview.map((d, i) => (
                        <span key={d} className="inline-flex items-center h-6 px-2 rounded-md border border-(--border-default) bg-(--bg-input) text-[11px] font-mono text-(--text-secondary)">
                          {i + 1}. {dateLabel(d)}
                        </span>
                      ))}
                    </div>
                  </div>
                </>
              )}
            </section>

            {/* Custom */}
            <section className="rounded-2xl border border-(--border-default) p-4 space-y-3">
              <div>
                <p className="font-semibold text-(--text-primary)">Custom payments</p>
                <p className="text-xs text-(--text-muted)">One-off fees such as registration, kit or exam fees.</p>
              </div>
              {draft.fees.map((f, i) => (
                <div key={f.id ?? `new-${i}`} className="rounded-xl border border-(--border-subtle) bg-(--hover-overlay) p-3 space-y-2">
                  <div className="flex items-start gap-2">
                    <div className="grid grid-cols-1 sm:grid-cols-[1fr_8rem] gap-2 flex-1">
                      <input aria-label="Payment name" className={field} value={f.name} maxLength={80} placeholder="Payment name"
                        onChange={e => patchFee(i, { name: e.target.value })} />
                      <input aria-label="Amount (ETB)" className={`${field} font-mono`} inputMode="numeric" value={f.amount} placeholder="ETB"
                        onChange={e => patchFee(i, { amount: e.target.value.replace(/\D/g, '') })} />
                    </div>
                    <button type="button" onClick={() => setDraft(x => (x ? { ...x, fees: x.fees.filter((_, j) => j !== i) } : x))}
                      aria-label={`Remove ${f.name || 'payment'}`} title="Remove"
                      className="inline-flex items-center justify-center w-10 h-10 shrink-0 rounded-lg text-(--text-muted) hover:text-(--status-danger) hover:bg-(--status-danger-bg) cursor-pointer">
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <select aria-label="When is it due" className={`${field} w-auto`} value={f.due}
                      onChange={e => patchFee(i, { due: e.target.value as DraftFee['due'] })}>
                      <option value="registration">At registration</option>
                      <option value="days">Days after registration</option>
                      <option value="date">On a set date</option>
                    </select>
                    {f.due === 'days' && (
                      <input aria-label="Days after registration" className={`${field} w-24 font-mono`} inputMode="numeric" value={f.dueDays}
                        onChange={e => patchFee(i, { dueDays: e.target.value.replace(/\D/g, '') })} />
                    )}
                    {f.due === 'date' && (
                      <input aria-label="Due date" type="date" className={`${field} w-auto`} value={f.dueDate}
                        onChange={e => patchFee(i, { dueDate: e.target.value })} />
                    )}
                  </div>
                </div>
              ))}
              <button type="button" onClick={() => addFee()} disabled={draft.fees.length >= 20}
                className="w-full h-10 rounded-xl border-2 border-dashed border-(--border-strong) text-sm font-semibold text-(--text-muted) hover:text-(--text-primary) hover:border-gold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-40">
                <Plus className="w-4 h-4" /> Add custom payment
              </button>
              {QUICK_FEES.some(q => !draft.fees.some(f => f.name.trim().toLowerCase() === q.toLowerCase())) && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[10px] font-mono uppercase tracking-widest text-(--text-muted) mr-1">Quick add</span>
                  {QUICK_FEES.filter(q => !draft.fees.some(f => f.name.trim().toLowerCase() === q.toLowerCase())).map(q => (
                    <button key={q} type="button" onClick={() => addFee(q)}
                      className="inline-flex items-center gap-1 h-7 px-2.5 rounded-full border border-(--border-default) text-xs text-(--text-secondary) hover:border-gold hover:text-(--text-primary) cursor-pointer">
                      <Plus className="w-3 h-3" /> {q}
                    </button>
                  ))}
                </div>
              )}
            </section>

            {/* Totals */}
            <section className="rounded-2xl border border-gold/30 bg-gold/5 p-4 space-y-1.5 text-sm">
              <div className="flex justify-between gap-3"><span className="text-(--text-secondary)">Monthly ({draft.monthlyOn ? `${draft.months} × ${birr(Number(draft.monthlyFee) || 0)}` : 'off'})</span><span className="font-mono">{birr(monthlyTotal)}</span></div>
              <div className="flex justify-between gap-3"><span className="text-(--text-secondary)">Custom ({draft.fees.length})</span><span className="font-mono">{birr(customTotal)}</span></div>
              <div className="flex justify-between gap-3 pt-1.5 border-t border-gold/20 font-semibold"><span className="text-(--text-primary)">Total per student</span><span className="font-mono text-(--gold-ink)">{birr(monthlyTotal + customTotal)}</span></div>
            </section>

            {draftError && <div role="alert" className="p-3 rounded-lg text-sm border bg-(--status-danger-bg) text-(--status-danger) border-(--status-danger-border)">{draftError}</div>}

            <div className="sticky bottom-0 -mx-6 px-6 py-4 flex flex-wrap justify-between gap-2 border-t border-(--border-default) bg-(--bg-modal)">
              <Button type="button" variant="danger" onClick={() => setConfirmRemove(true)} disabled={saving || !editing.hasPlan}>Remove all</Button>
              <div className="flex gap-2">
                <Button type="button" variant="secondary" onClick={closeEditor} disabled={saving}>Cancel</Button>
                <Button type="button" variant="primary" onClick={() => save()} disabled={saving}>{saving ? 'Saving…' : 'Save'}</Button>
              </div>
            </div>
          </div>
        )}
      </SlidePanel>

      <ConfirmModal
        isOpen={confirmRemove}
        onClose={() => setConfirmRemove(false)}
        onConfirm={() => { setConfirmRemove(false); if (draft) void save({ ...draft, monthlyOn: false, monthlyFee: '', fees: [] }); }}
        title="Remove all payments?"
        message={editing ? `${editing.name} will have no monthly or custom payments. Receipts already sent are kept.` : ''}
        variant="danger"
        confirmLabel="Remove all"
      />

      <ReviewPanel payment={reviewing} onClose={() => setReviewing(null)} onDone={afterReview} />
      <StudentPanel student={viewStudent} onClose={() => setViewStudent(null)} />
    </div>
  );
}

// ── Review panel ────────────────────────────────────────────────────────────

function ReceiptPreview({ url, name }: { url: string; name?: string | null }) {
  const [blob, setBlob] = useState<{ url: string; type: string } | null>(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    let alive = true; let made: string | null = null;
    setBlob(null); setErr('');
    fetchReceiptBlob(url)
      .then(b => { made = b.url; if (alive) setBlob(b); else URL.revokeObjectURL(b.url); })
      .catch(e => alive && setErr(e instanceof Error ? e.message : 'Could not load the receipt.'));
    return () => { alive = false; if (made) URL.revokeObjectURL(made); };
  }, [url]);

  if (err) return <p className="text-sm text-(--status-danger)">{err}</p>;
  if (!blob) return <div className="h-48 rounded-xl bg-(--hover-overlay) animate-pulse" />;
  if (blob.type === 'application/pdf') {
    return (
      <a href={blob.url} target="_blank" rel="noopener noreferrer"
        className="flex items-center gap-3 p-4 rounded-xl border border-(--border-default) hover:border-gold text-(--text-primary)">
        <FileText className="w-6 h-6 text-(--status-danger)" />
        <span className="text-sm font-semibold">Open PDF receipt{name ? ` · ${name}` : ''}</span>
      </a>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={blob.url} alt="Payment receipt" className="w-full max-h-[420px] object-contain rounded-xl border border-(--border-default) bg-(--hover-overlay)" />
  );
}

function ReviewPanel({ payment, onClose, onDone }: {
  payment: FeePaymentRow | null; onClose: () => void; onDone: (p: FeePaymentRow, message: string) => void;
}) {
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  useEffect(() => { setRejecting(false); setReason(''); setErr(''); }, [payment?.id]);

  const act = async (action: 'approve' | 'reject' | 'restore') => {
    if (!payment) return;
    setBusy(true); setErr('');
    try {
      const p = await foFeesApi.review(payment.id, action, reason.trim() || undefined);
      onDone(p, action === 'approve' ? `Payment ${p.id} confirmed.` : action === 'reject' ? `Payment ${p.id} rejected. The student can send it again.` : `Payment ${p.id} is back in Pending.`);
    } catch (e) { setErr(e instanceof Error ? e.message : 'Could not update the payment.'); }
    finally { setBusy(false); }
  };

  const rows: [string, React.ReactNode][] = payment ? [
    ['Student', <>{payment.student?.name} <span className="text-(--text-muted)">· {payment.student?.studentId}</span></>],
    ['Phone', payment.student?.phone ?? '—'],
    ['Program', payment.program?.name ?? '—'],
    ['For', payment.label],
    ['Due', dateLabel(payment.dueDate)],
    ['Submitted', <>{dateLabel(payment.submittedAt)}{payment.late && <span className="ml-2 text-(--status-danger) font-semibold">Late</span>}</>],
    ['Paid via', payment.paymentMethod ?? '—'],
    ['Reference', payment.reference ? <span className="font-mono">{payment.reference}</span> : '—'],
    ['Note', payment.note ?? '—'],
    ...(payment.status !== 'Pending Verification' ? [['Reviewed', `${payment.reviewedBy ?? '—'}${payment.reviewedAt ? ` · ${dateLabel(payment.reviewedAt)}` : ''}`] as [string, React.ReactNode]] : []),
    ...(payment.rejectionReason ? [['Reason', payment.rejectionReason] as [string, React.ReactNode]] : []),
  ] : [];

  return (
    <SlidePanel isOpen={!!payment} onClose={() => !busy && onClose()} title={payment ? `Payment ${payment.id}` : ''}
      subtitle={payment ? statusText(payment.status) : ''} width="max-w-xl" bodyClassName="pb-0!">
      {payment && (
        <div className="space-y-5">
          <div className="rounded-2xl border border-gold/30 bg-gold/5 p-4">
            <p className="text-[10px] font-mono uppercase tracking-widest text-(--text-muted)">Amount</p>
            <p className="font-mono text-3xl font-bold text-(--gold-ink)">{birr(payment.amount)}</p>
            <div className="mt-2"><Pill status={payment.status} /></div>
          </div>
          <dl className="grid grid-cols-[7rem_1fr] gap-x-3 gap-y-2 text-sm">
            {rows.map(([k, v]) => (
              <React.Fragment key={k}><dt className="text-(--text-muted)">{k}</dt><dd className="text-(--text-primary) break-words">{v}</dd></React.Fragment>
            ))}
          </dl>
          <div>
            <p className={label}>Receipt</p>
            <ReceiptPreview url={foFeesApi.receiptUrl(payment.id)} name={payment.receiptName} />
          </div>
          {rejecting && (
            <div>
              <label className={label} htmlFor="rej-reason">Reason (the student will see this)</label>
              <textarea id="rej-reason" rows={3} maxLength={500} value={reason} onChange={e => setReason(e.target.value)}
                placeholder="e.g. The amount on the receipt does not match."
                className="w-full px-3 py-2 rounded-lg border border-(--border-default) bg-(--bg-input) text-sm text-(--text-primary) outline-none focus:border-gold" />
            </div>
          )}
          {err && <div role="alert" className="p-3 rounded-lg text-sm border bg-(--status-danger-bg) text-(--status-danger) border-(--status-danger-border)">{err}</div>}
          <div className="sticky bottom-0 -mx-6 px-6 py-4 flex flex-wrap justify-end gap-2 border-t border-(--border-default) bg-(--bg-modal)">
            {payment.status === 'Pending Verification' ? (
              rejecting ? (
                <>
                  <Button variant="secondary" onClick={() => setRejecting(false)} disabled={busy}>Back</Button>
                  <Button variant="danger" icon={<XCircle className="w-4 h-4" />} onClick={() => act('reject')} disabled={busy}>Reject receipt</Button>
                </>
              ) : (
                <>
                  <Button variant="danger" icon={<X className="w-4 h-4" />} onClick={() => setRejecting(true)} disabled={busy}>Reject</Button>
                  <button type="button" onClick={() => act('approve')} disabled={busy}
                    className="inline-flex items-center justify-center gap-2 h-10 px-4 rounded-lg text-sm font-semibold bg-emerald-600 text-white hover:bg-emerald-700 cursor-pointer disabled:opacity-50">
                    <Check className="w-4 h-4" /> Confirm payment
                  </button>
                </>
              )
            ) : (
              <button type="button" onClick={() => act('restore')} disabled={busy}
                className="inline-flex items-center justify-center gap-2 h-10 px-4 rounded-lg text-sm font-semibold border border-amber-500/40 bg-amber-500/10 text-(--status-warning) hover:bg-amber-500/20 cursor-pointer disabled:opacity-50">
                <RotateCcw className="w-4 h-4" /> Restore to Pending
              </button>
            )}
          </div>
        </div>
      )}
    </SlidePanel>
  );
}

// ── Student detail ──────────────────────────────────────────────────────────

function StudentPanel({ student, onClose }: { student: FeeStudentRow | null; onClose: () => void }) {
  return (
    <SlidePanel isOpen={!!student} onClose={onClose} title={student?.name ?? ''}
      subtitle={student ? `${student.studentId} · ${student.program.name} · registered ${dateLabel(student.registered)}` : ''} width="max-w-xl">
      {student && (
        <div className="space-y-5">
          <div className="grid grid-cols-3 gap-2">
            {[
              ['Paid', birr(student.summary.paid), 'text-(--status-success)'],
              ['Outstanding', birr(student.summary.outstanding), 'text-(--text-primary)'],
              ['Payments', `${student.summary.itemsPaid} of ${student.summary.items}`, 'text-(--gold-ink)'],
            ].map(([k, v, c]) => (
              <div key={k} className="rounded-xl border border-(--border-default) p-3">
                <p className="text-[10px] font-mono uppercase tracking-widest text-(--text-muted)">{k}</p>
                <p className={`mt-1 font-mono font-bold text-sm sm:text-base ${c}`}>{v}</p>
              </div>
            ))}
          </div>
          {student.installments.length === 0 ? (
            <p className="text-sm text-(--text-muted)">This program has no payment plan yet.</p>
          ) : (
            <ul className="space-y-2">
              {student.installments.map(i => (
                <li key={i.key} className="flex items-center justify-between gap-3 p-3 rounded-xl border border-(--border-subtle)">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-(--text-primary) truncate">{i.name}</p>
                    <p className="text-xs text-(--text-muted)">Due {dateLabel(i.dueDate)} · <span className="font-mono">{birr(i.amount)}</span></p>
                  </div>
                  <Pill status={i.status} />
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </SlidePanel>
  );
}
