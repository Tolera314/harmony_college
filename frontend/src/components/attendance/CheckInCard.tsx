'use client';

/** Student "today" card: shows today's attendance or the Scan-to-check-in flow. */

import React, { useCallback, useEffect, useState } from 'react';
import { CalendarCheck, QrCode, Clock, Info } from 'lucide-react';
import {
  CHECKED_IN_EVENT, CLOSED_REASON_TEXT, dailyAttendanceApi, type TodayStatus,
} from '@/src/lib/dailyAttendanceApi';
import { useCheckIn } from '@/src/hooks/useCheckIn';
import { QrScanner } from './QrScanner';
import { CheckInProgress } from './CheckInProgress';

const fmtTime = (iso: string | null) => (iso ? new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '');
const STATUS_STYLE = {
  present: { label: 'Present', color: 'var(--status-success)', bg: 'var(--status-success-bg)' },
  late:    { label: 'Late',    color: 'var(--status-warning)', bg: 'var(--status-warning-bg)' },
  absent:  { label: 'Absent',  color: 'var(--status-danger)',  bg: 'var(--status-danger-bg)' },
} as const;

export function CheckInCard() {
  const [today, setToday]     = useState<TodayStatus | null>(null);
  const [error, setError]     = useState<string | null>(null);
  const [scanning, setScanning] = useState(false);
  const [lastCode, setLastCode] = useState<string | null>(null);
  const checkIn = useCheckIn({ maxAccuracyM: today?.maxAccuracyM ?? 50, maxLocationAgeS: today?.maxLocationAgeS ?? 60 });

  const load = useCallback(async () => {
    try { setToday(await dailyAttendanceApi.today()); setError(null); }
    catch (e) { setError(e instanceof Error ? e.message : 'Could not load today’s attendance.'); }
  }, []);

  useEffect(() => {
    load();
    const onFocus = () => load();
    window.addEventListener('focus', onFocus);
    window.addEventListener(CHECKED_IN_EVENT, onFocus);
    return () => { window.removeEventListener('focus', onFocus); window.removeEventListener(CHECKED_IN_EVENT, onFocus); };
  }, [load]);

  const openScanner = () => {
    checkIn.reset();
    checkIn.startTracking();   // GPS warms up while the camera finds the code
    setScanning(true);
  };

  const onScanned = (text: string) => {
    setScanning(false);
    setLastCode(text);
    checkIn.submit(text);
  };

  if (error && !today) {
    return <Shell><p className="text-sm" style={{ color: 'var(--status-danger)' }}>{error}</p></Shell>;
  }
  if (!today) return <Shell><div className="h-16 rounded-xl animate-pulse" style={{ backgroundColor: 'var(--hover-overlay)' }} /></Shell>;

  if (!today.linked) {
    return (
      <Shell>
        <p className="text-sm font-sans flex items-start gap-2" style={{ color: 'var(--text-secondary)' }}>
          <Info className="w-4 h-4 mt-0.5 shrink-0" /> Your account is not linked to a student record yet, so you cannot check in. Please contact the Registrar.
        </p>
      </Shell>
    );
  }

  const rec = today.record;
  const running = checkIn.state.step !== 'idle';

  return (
    <Shell>
      {rec ? (
        <div className="flex items-center gap-3 rounded-xl p-3" style={{ backgroundColor: STATUS_STYLE[rec.status].bg }}>
          <CalendarCheck className="w-6 h-6 shrink-0" style={{ color: STATUS_STYLE[rec.status].color }} />
          <div>
            <p className="text-sm font-bold font-sans" style={{ color: STATUS_STYLE[rec.status].color }}>{STATUS_STYLE[rec.status].label} today</p>
            <p className="text-xs font-sans" style={{ color: 'var(--text-secondary)' }}>
              {rec.method === 'qr' && rec.checkedInAt
                ? `QR check-in at ${fmtTime(rec.checkedInAt)}`
                : `Marked by ${rec.markedBy ?? 'staff'}${rec.checkedInAt ? ` (checked in at ${fmtTime(rec.checkedInAt)})` : ''}`}
            </p>
          </div>
        </div>
      ) : running ? (
        <CheckInProgress state={checkIn.state} onRetry={() => (lastCode ? checkIn.submit(lastCode) : openScanner())} />
      ) : (
        <div className="space-y-2">
          <button
            onClick={openScanner}
            disabled={!today.open}
            className="w-full flex items-center justify-center gap-2 py-3.5 rounded-xl text-sm font-bold transition-all hover:opacity-90 active:scale-[0.98] disabled:opacity-40 disabled:cursor-not-allowed"
            style={{ background: 'linear-gradient(135deg, var(--brand-gold-dark), var(--brand-gold))', color: 'var(--text-inverse)' }}
          >
            <QrCode className="w-5 h-5" /> Scan QR code to check in
          </button>
          {!today.open && today.closedReason && (
            <p className="text-xs font-sans text-center" style={{ color: 'var(--text-muted)' }}>
              {CLOSED_REASON_TEXT[today.closedReason]}
              {today.closedReason === 'outside_hours' && <> Open {today.hours}.</>}
              {today.closedReason === 'class_closed' && today.closedNote && <> Reason: {today.closedNote}.</>}
            </p>
          )}
        </div>
      )}

      <p className="text-[11px] font-mono flex items-center gap-1.5" style={{ color: 'var(--text-faint)' }}>
        <Clock className="w-3 h-3" /> Check-in hours: {today.hours}
      </p>

      {scanning && <QrScanner onResult={onScanned} onClose={() => { setScanning(false); checkIn.reset(); }} />}
    </Shell>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="rounded-2xl border p-5 space-y-4" style={{ backgroundColor: 'var(--bg-secondary)', borderColor: 'var(--border-default)' }}>
      <h3 className="font-serif text-lg font-bold flex items-center gap-2" style={{ color: 'var(--text-primary)' }}>
        <CalendarCheck className="w-5 h-5" style={{ color: 'var(--brand-gold)' }} /> Today’s attendance
      </h3>
      {children}
    </div>
  );
}
