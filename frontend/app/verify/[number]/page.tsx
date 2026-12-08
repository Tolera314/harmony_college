'use client';

/** Public certificate verification — the QR code on every certificate links here. */

import React, { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import { ShieldCheck, ShieldX, Loader2, SearchX } from 'lucide-react';
import { BRAND } from '@/src/utils/pdfTheme';

interface Result {
  valid: boolean; status?: string; certificateNumber?: string; holderName?: string;
  program?: string; department?: string; issuedAt?: string; revokedAt?: string | null; message?: string;
}

const fmt = (d?: string | null) => (d ? new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }) : '—');

export default function VerifyCertificatePage() {
  const params = useParams<{ number: string }>();
  const number = decodeURIComponent(params?.number ?? '');
  const [res, setRes] = useState<Result | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!number) return;
    fetch(`/api/verify-certificate/${encodeURIComponent(number)}`)
      .then(async r => {
        const body = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(body.error ?? 'Verification is not available right now.');
        setRes(body);
      })
      .catch(e => setError(e instanceof Error ? e.message : 'Verification is not available right now.'));
  }, [number]);

  const found = res && res.certificateNumber;
  const revoked = res?.status === 'REVOKED';

  return (
    <main className="min-h-screen flex items-center justify-center p-5" style={{ backgroundColor: 'var(--bg-base)' }}>
      <div className="w-full max-w-lg rounded-2xl border p-6 sm:p-8 space-y-6 shadow-xl" style={{ backgroundColor: 'var(--bg-card-solid)', borderColor: 'var(--border-default)' }}>
        <div className="flex items-center gap-3">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={BRAND.logoUrl} alt="" className="w-11 h-11 rounded-xl object-cover" />
          <div>
            <p className="font-serif text-lg font-bold" style={{ color: 'var(--text-primary)' }}>{BRAND.name}</p>
            <p className="text-xs" style={{ color: 'var(--text-muted)' }}>Certificate verification</p>
          </div>
        </div>

        {!res && !error && (
          <div className="py-10 flex flex-col items-center gap-3" style={{ color: 'var(--text-muted)' }}>
            <Loader2 className="w-7 h-7 animate-spin" /><p className="text-sm">Checking certificate {number}…</p>
          </div>
        )}

        {error && (
          <div className="py-8 text-center space-y-2">
            <SearchX className="w-9 h-9 mx-auto" style={{ color: 'var(--status-warning)' }} />
            <p className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>{error}</p>
          </div>
        )}

        {res && !found && (
          <div className="rounded-xl border p-5 text-center space-y-2" style={{ backgroundColor: 'var(--status-danger-bg)', borderColor: 'var(--status-danger-border)' }}>
            <ShieldX className="w-10 h-10 mx-auto" style={{ color: 'var(--status-danger)' }} />
            <p className="font-bold" style={{ color: 'var(--status-danger)' }}>No certificate found</p>
            <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
              There is no certificate with number <b className="font-mono">{number}</b>. Check the number and try again, or contact the Registrar.
            </p>
          </div>
        )}

        {found && (
          <>
            <div className="rounded-xl border p-5 flex items-center gap-4"
              style={revoked
                ? { backgroundColor: 'var(--status-danger-bg)', borderColor: 'var(--status-danger-border)' }
                : { backgroundColor: 'var(--status-success-bg)', borderColor: 'var(--status-success-border)' }}>
              {revoked
                ? <ShieldX className="w-10 h-10 shrink-0" style={{ color: 'var(--status-danger)' }} />
                : <ShieldCheck className="w-10 h-10 shrink-0" style={{ color: 'var(--status-success)' }} />}
              <div>
                <p className="font-bold" style={{ color: revoked ? 'var(--status-danger)' : 'var(--status-success)' }}>
                  {revoked ? 'This certificate has been revoked' : 'This certificate is genuine and valid'}
                </p>
                <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                  {revoked ? `Revoked on ${fmt(res.revokedAt)}. It must not be accepted.` : `Issued by ${BRAND.name}.`}
                </p>
              </div>
            </div>
            <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
              {([
                ['Holder', res.holderName],
                ['Certificate No.', res.certificateNumber],
                ['Program', res.program],
                ['Department', res.department],
                ['Issued', fmt(res.issuedAt)],
                ['Status', res.status],
              ] as [string, string | undefined][]).map(([k, v]) => (
                <div key={k} className="rounded-xl border p-3" style={{ borderColor: 'var(--border-subtle)' }}>
                  <dt className="font-mono text-[10px] uppercase tracking-wider" style={{ color: 'var(--text-faint)' }}>{k}</dt>
                  <dd className="font-semibold mt-0.5 break-words" style={{ color: 'var(--text-primary)' }}>{v ?? '—'}</dd>
                </div>
              ))}
            </dl>
          </>
        )}

        <p className="text-[11px] text-center" style={{ color: 'var(--text-faint)' }}>
          Compare these details with the printed certificate. If anything differs, contact the Registrar&apos;s Office.
        </p>
      </div>
    </main>
  );
}
