'use client';

/** Step list for a check-in run: locating → sending → done / failed. */

import React from 'react';
import { CheckCircle2, Circle, Loader2, MapPin, Send, WifiOff, XCircle } from 'lucide-react';
import type { CheckInState } from '@/src/hooks/useCheckIn';

const fmtTime = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '';

export function CheckInProgress({ state, onRetry }: { state: CheckInState; onRetry?: () => void }) {
  const { step } = state;
  if (step === 'idle') return null;

  const order = ['locating', 'sending', 'done'] as const;
  const reached = (s: (typeof order)[number]) =>
    step === 'failed' ? false : order.indexOf(s) < order.indexOf(step as (typeof order)[number]) || step === 'done';

  const row = (key: string, active: boolean, done: boolean, icon: React.ReactNode, title: string, detail?: string | null) => (
    <li key={key} className="flex items-start gap-3">
      <span className="mt-0.5 shrink-0">
        {done ? <CheckCircle2 className="w-5 h-5" style={{ color: 'var(--status-success)' }} />
          : active ? <Loader2 className="w-5 h-5 animate-spin" style={{ color: 'var(--brand-gold)' }} />
          : <Circle className="w-5 h-5" style={{ color: 'var(--text-faint)' }} />}
      </span>
      <div className="min-w-0">
        <p className="text-sm font-semibold font-sans flex items-center gap-1.5" style={{ color: active || done ? 'var(--text-primary)' : 'var(--text-faint)' }}>
          {icon} {title}
        </p>
        {detail && <p className="text-xs font-sans mt-0.5" style={{ color: 'var(--text-muted)' }}>{detail}</p>}
      </div>
    </li>
  );

  const result = state.result?.record;

  return (
    <div className="space-y-4" aria-live="polite">
      <ul className="space-y-3">
        {row('locating', step === 'locating', reached('locating'), <MapPin className="w-3.5 h-3.5" />, 'Finding your location',
          state.accuracy !== null ? `Accuracy ±${state.accuracy} m` : 'Waiting for GPS…')}
        {row('sending', step === 'sending', reached('sending') && step === 'done',
          state.offline ? <WifiOff className="w-3.5 h-3.5" /> : <Send className="w-3.5 h-3.5" />,
          state.offline ? 'Waiting for network…' : 'Sending check-in',
          step === 'sending'
            ? [state.attempt > 1 ? `Attempt ${state.attempt}` : null, state.message].filter(Boolean).join(' · ') || null
            : null)}
      </ul>

      {step === 'done' && (
        <div className="rounded-xl p-3 text-sm font-sans flex items-start gap-2"
          style={{ backgroundColor: 'var(--status-success-bg)', color: 'var(--status-success)' }}>
          <CheckCircle2 className="w-5 h-5 shrink-0" />
          <span>
            {result
              ? <>Checked in — <b>{result.status === 'late' ? 'Late' : 'Present'}</b> at {fmtTime(result.checkedInAt)}
                  {state.result?.distanceM !== undefined && <> ({Math.round(state.result.distanceM)} m from the check-in point)</>}.</>
              : 'You are checked in for today.'}
          </span>
        </div>
      )}

      {step === 'failed' && (
        <div className="rounded-xl p-3 text-sm font-sans space-y-3"
          style={{ backgroundColor: 'var(--status-danger-bg)', color: 'var(--status-danger)' }}>
          <p className="flex items-start gap-2"><XCircle className="w-5 h-5 shrink-0" /> <span>{state.message}</span></p>
          {onRetry && state.reason !== 'already_checked_in' && (
            <button onClick={onRetry}
              className="w-full py-2.5 rounded-lg text-sm font-bold"
              style={{ background: 'linear-gradient(135deg, var(--brand-gold-dark), var(--brand-gold))', color: 'var(--text-inverse)' }}>
              Try again
            </button>
          )}
        </div>
      )}
    </div>
  );
}
