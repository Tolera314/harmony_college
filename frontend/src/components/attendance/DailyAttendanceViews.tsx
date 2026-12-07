'use client';

/**
 * Role entry points for daily QR + GPS attendance. Each dashboard's
 * "Attendance" page shows these next to the existing per-class attendance.
 */

import React, { useEffect, useState } from 'react';
import { QrCode, CalendarDays, BookOpen, CalendarOff } from 'lucide-react';
import { dailyAttendanceApi, type ActiveCode } from '@/src/lib/dailyAttendanceApi';
import { QrCodeDisplay } from './QrCodeDisplay';
import { AdminQrPanel } from './AdminQrPanel';
import { ActivityMatrix } from './ActivityMatrix';
import { CheckInCard } from './CheckInCard';
import { ClosedDaysManager } from './ClosedDaysManager';

// ── Tabs ──────────────────────────────────────────────────────────────────────

interface Tab { id: string; label: string; icon: React.ReactNode; content: React.ReactNode }

export function AttendanceTabs({ storageKey, tabs }: { storageKey: string; tabs: Tab[] }) {
  const [active, setActive] = useState(tabs[0].id);
  useEffect(() => {
    const saved = localStorage.getItem(storageKey);
    if (saved && tabs.some(t => t.id === saved)) setActive(saved);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storageKey]);
  const pick = (id: string) => { setActive(id); localStorage.setItem(storageKey, id); };

  return (
    <div className="space-y-5">
      <div role="tablist" className="inline-flex flex-wrap gap-1 p-1 rounded-xl border" style={{ backgroundColor: 'var(--bg-secondary)', borderColor: 'var(--border-default)' }}>
        {tabs.map(t => (
          <button key={t.id} role="tab" aria-selected={t.id === active} onClick={() => pick(t.id)}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors"
            style={t.id === active
              ? { background: 'linear-gradient(135deg, var(--brand-gold-dark), var(--brand-gold))', color: 'var(--text-inverse)' }
              : { color: 'var(--text-muted)' }}>
            {t.icon}{t.label}
          </button>
        ))}
      </div>
      {tabs.find(t => t.id === active)?.content}
    </div>
  );
}

// ── Instructor: display-only QR code ──────────────────────────────────────────

export function InstructorQrCard() {
  const [data, setData] = useState<{ orgName: string; active: ActiveCode | null; hours: string; configured: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const load = () => dailyAttendanceApi.activeCode()
      .then(d => { if (!cancelled) { setData(d); setError(null); } })
      .catch(e => { if (!cancelled) setError(e instanceof Error ? e.message : 'Could not load the QR code.'); });
    load();
    // Pick up a regenerated code without a reload.
    const t = setInterval(() => { if (document.visibilityState === 'visible') load(); }, 30_000);
    return () => { cancelled = true; clearInterval(t); };
  }, []);

  return (
    <section className="rounded-2xl border p-5 space-y-4" style={{ backgroundColor: 'var(--bg-secondary)', borderColor: 'var(--border-default)' }}>
      <h3 className="font-serif text-lg font-bold flex items-center gap-2" style={{ color: 'var(--text-primary)' }}>
        <QrCode className="w-5 h-5" style={{ color: 'var(--brand-gold)' }} /> Check-in QR code
      </h3>
      {error && !data && <p className="text-sm" style={{ color: 'var(--status-danger)' }}>{error}</p>}
      {data && (data.active ? (
        <>
          <QrCodeDisplay token={data.active.token} hours={data.hours} orgName={data.orgName} />
          <p className="text-xs text-center" style={{ color: 'var(--text-muted)' }}>
            Show this to your students. Only an administrator can regenerate or switch off the code.
          </p>
        </>
      ) : (
        <p className="text-sm py-6 text-center" style={{ color: 'var(--text-muted)' }}>
          {data.configured ? 'Check-in is switched off — there is no active QR code. Ask an administrator.' : 'Check-in has not been set up yet. Ask an administrator.'}
        </p>
      ))}
      {!data && !error && <div className="h-64 rounded-xl animate-pulse" style={{ backgroundColor: 'var(--hover-overlay)' }} />}
    </section>
  );
}

// ── Role pages ────────────────────────────────────────────────────────────────

const icon = (I: typeof QrCode) => <I className="w-3.5 h-3.5" />;

export function AdminDailyAttendance({ classSessions }: { classSessions: React.ReactNode }) {
  return (
    <AttendanceTabs storageKey="attendance-tab:admin" tabs={[
      { id: 'qr',       label: 'QR check-in',     icon: icon(QrCode),       content: <AdminQrPanel /> },
      { id: 'matrix',   label: 'Activity matrix', icon: icon(CalendarDays), content: <ActivityMatrix title="Student attendance" /> },
      { id: 'closed',   label: 'Closed days',     icon: icon(CalendarOff),  content: <ClosedDaysManager /> },
      { id: 'sessions', label: 'Class sessions',  icon: icon(BookOpen),     content: classSessions },
    ]} />
  );
}

export function InstructorDailyAttendance({ classSessions }: { classSessions: React.ReactNode }) {
  return (
    <AttendanceTabs storageKey="attendance-tab:instructor" tabs={[
      { id: 'daily', label: 'Daily check-in', icon: icon(QrCode), content: (
        <div className="grid gap-6 xl:grid-cols-[minmax(0,380px)_1fr]">
          <InstructorQrCard />
          <ActivityMatrix title="My students" />
        </div>
      ) },
      { id: 'sessions', label: 'Class sessions', icon: icon(BookOpen), content: classSessions },
    ]} />
  );
}

export function StudentDailyAttendance({ classSessions }: { classSessions: React.ReactNode }) {
  return (
    <AttendanceTabs storageKey="attendance-tab:student" tabs={[
      { id: 'daily', label: 'Daily check-in', icon: icon(QrCode), content: (
        <div className="space-y-6">
          <CheckInCard />
          <ActivityMatrix title="My attendance" />
        </div>
      ) },
      { id: 'sessions', label: 'Class sessions', icon: icon(BookOpen), content: classSessions },
    ]} />
  );
}

/** Head of department: set days with no class + see the department's attendance. */
export function HodDailyAttendance() {
  return (
    <div className="space-y-6">
      <ClosedDaysManager />
      <ActivityMatrix title="Department attendance" />
    </div>
  );
}
