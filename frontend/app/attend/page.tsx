'use client';

/**
 * /attend?code=… — the page a phone's camera opens from the check-in QR code.
 * Signed-in students are checked in automatically; anyone else is offered
 * "Sign in to check in", which comes straight back here afterwards.
 */

import React, { Suspense, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { CalendarCheck, LogIn, QrCode } from 'lucide-react';
import {
  attendanceFetch, dailyAttendanceApi, looksLikeOurCode, ORG_NAME, type TodayStatus,
} from '@/src/lib/dailyAttendanceApi';
import { useCheckIn } from '@/src/hooks/useCheckIn';
import { CheckInProgress } from '@/src/components/attendance/CheckInProgress';

type Who = { state: 'loading' } | { state: 'signed-out' } | { state: 'signed-in'; role: string; name: string };

function AttendInner() {
  const code = useSearchParams().get('code') ?? '';
  const validCode = looksLikeOurCode(code);
  const [who, setWho] = useState<Who>({ state: 'loading' });
  const [today, setToday] = useState<TodayStatus | null>(null);
  const checkIn = useCheckIn({ maxAccuracyM: today?.maxAccuracyM ?? 50, maxLocationAgeS: today?.maxLocationAgeS ?? 60 });
  const started = useRef(false);

  useEffect(() => {
    attendanceFetch<{ user: { role: string; fullName: string } }>('/api/auth/me')
      .then(d => setWho({ state: 'signed-in', role: d.user.role, name: d.user.fullName }))
      .catch(() => setWho({ state: 'signed-out' }));
  }, []);

  useEffect(() => {
    if (who.state !== 'signed-in' || who.role !== 'STUDENT') return;
    dailyAttendanceApi.today().then(setToday).catch(() => setToday(null));
  }, [who]);

  // Auto check-in once we know the student hasn't checked in yet.
  useEffect(() => {
    if (started.current || !validCode || !today || today.record || !today.linked) return;
    started.current = true;
    checkIn.submit(code);
  }, [today, validCode, code, checkIn]);

  const signInHref = `/signin?redirect=${encodeURIComponent(`/attend?code=${code}`)}`;

  let body: React.ReactNode;
  if (!validCode) {
    body = <p className="text-sm text-center" style={{ color: 'var(--text-secondary)' }}>
      This link does not contain a valid check-in code. Scan the QR code displayed on campus again.
    </p>;
  } else if (who.state === 'loading') {
    body = <div className="h-24 rounded-xl animate-pulse" style={{ backgroundColor: 'var(--hover-overlay)' }} />;
  } else if (who.state === 'signed-out') {
    body = (
      <div className="space-y-4 text-center">
        <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>Sign in with your student account to check in. You will come straight back here.</p>
        <Link href={signInHref}
          className="w-full flex items-center justify-center gap-2 py-3 rounded-xl text-sm font-bold"
          style={{ background: 'linear-gradient(135deg, var(--brand-gold-dark), var(--brand-gold))', color: 'var(--text-inverse)' }}>
          <LogIn className="w-4 h-4" /> Sign in to check in
        </Link>
      </div>
    );
  } else if (who.role !== 'STUDENT') {
    body = <p className="text-sm text-center" style={{ color: 'var(--text-secondary)' }}>
      You are signed in as staff ({who.name}). Only students check in with this code.
    </p>;
  } else if (!today) {
    body = <div className="h-24 rounded-xl animate-pulse" style={{ backgroundColor: 'var(--hover-overlay)' }} />;
  } else if (!today.linked) {
    body = <p className="text-sm text-center" style={{ color: 'var(--text-secondary)' }}>
      Your account is not linked to a student record yet. Please contact the Registrar.
    </p>;
  } else if (today.record && checkIn.state.step === 'idle') {
    body = (
      <p className="text-sm text-center flex items-center justify-center gap-2" style={{ color: 'var(--status-success)' }}>
        <CalendarCheck className="w-5 h-5" /> You are already checked in for today ({today.record.status}).
      </p>
    );
  } else {
    body = <CheckInProgress state={checkIn.state} onRetry={() => checkIn.submit(code)} />;
  }

  return (
    <main className="min-h-screen flex items-center justify-center p-4" style={{ backgroundColor: 'var(--bg-base)' }}>
      <div className="w-full max-w-sm rounded-3xl border p-6 sm:p-8 space-y-6 shadow-2xl"
        style={{ backgroundColor: 'var(--bg-secondary)', borderColor: 'var(--accent-gold-border)' }}>
        <div className="text-center space-y-2">
          <div className="w-14 h-14 mx-auto rounded-2xl flex items-center justify-center"
            style={{ backgroundColor: 'var(--accent-gold-subtle)', border: '1px solid var(--accent-gold-border)' }}>
            <QrCode className="w-7 h-7" style={{ color: 'var(--brand-gold)' }} />
          </div>
          <p className="text-[10px] font-mono uppercase tracking-widest" style={{ color: 'var(--brand-gold)' }}>{today?.orgName ?? ORG_NAME}</p>
          <h1 className="font-serif text-2xl font-bold" style={{ color: 'var(--text-primary)' }}>Attendance check-in</h1>
        </div>
        {body}
        {who.state === 'signed-in' && (
          <Link href={who.role === 'STUDENT' ? '/dashboard/student' : '/'} className="block text-center text-xs" style={{ color: 'var(--text-muted)' }}>
            Go to my dashboard
          </Link>
        )}
      </div>
    </main>
  );
}

export default function AttendPage() {
  return (
    <Suspense fallback={null}>
      <AttendInner />
    </Suspense>
  );
}
